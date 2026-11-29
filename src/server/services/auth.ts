import "server-only";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../audit";
import {
  burnPasswordCheck,
  hashPassword,
  validatePasswordStrength,
  verifyPassword,
} from "../auth/password";
import { hashToken, randomToken, safeEqual } from "../crypto";
import { db, t, type Executor } from "../db";
import type { AdminRole } from "../db/schema";
import { env } from "../env";
import { AppError, conflict, invalid } from "../errors";
import { parse } from "../validation";
import { uuidv7 } from "../ids";
import { requireAdmin, requireOwner, system, type Actor } from "../policy";
import { LIMITS, rateLimit } from "../rate-limit";
import { getSettings } from "../settings";

export const SESSION_ABSOLUTE_MS = 30 * 24 * 3600 * 1000;
export const SESSION_IDLE_MS = 7 * 24 * 3600 * 1000;
const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;

export type RequestContext = { ip: string | null; userAgent: string | null };
export type NewSession = { token: string; expiresAt: Date };

const email = z
  .email("Enter a valid email address.")
  .max(320)
  .transform((v) => v.trim().toLowerCase());
const name = z.string().trim().min(1, "Enter a name.").max(120);

function passwordOrThrow(password: string) {
  const problem = validatePasswordStrength(password);
  if (problem) throw invalid(problem, { password: problem });
}

/* First-run setup (ADR-0007) -------------------------------------------------------------- */

export async function ownerExists(): Promise<boolean> {
  const rows = await db()
    .select({ id: t.adminUsers.id })
    .from(t.adminUsers)
    .where(eq(t.adminUsers.role, "owner"))
    .limit(1);
  return rows.length > 0;
}

/** True when /setup should be reachable at all. */
export async function setupAvailable(): Promise<boolean> {
  return Boolean(env().GALLERYKIT_BOOTSTRAP_SECRET) && !(await ownerExists());
}

export const setupInput = z.object({
  secret: z.string().min(1, "Enter the setup secret."),
  studioName: z.string().trim().min(1, "Enter your studio name.").max(120),
  name,
  email,
  password: z.string(),
});

export async function setupOwner(
  raw: z.input<typeof setupInput>,
  ctx: RequestContext,
): Promise<NewSession> {
  const input = parse(setupInput, raw);
  await rateLimit(`setup:${ctx.ip ?? "unknown"}`, LIMITS.setup);
  const expected = env().GALLERYKIT_BOOTSTRAP_SECRET;
  if (!expected || (await ownerExists())) throw new AppError("not_found", "Setup is closed.");
  if (!safeEqual(input.secret, expected)) {
    throw invalid("That setup secret isn't right. Check GALLERYKIT_BOOTSTRAP_SECRET.", {
      secret: "Incorrect secret",
    });
  }
  passwordOrThrow(input.password);
  const passwordHash = await hashPassword(input.password);
  const userId = uuidv7();
  await getSettings();
  try {
    await db().transaction(async (tx) => {
      // The unique partial index on role='owner' makes concurrent setups create exactly one owner.
      await tx
        .insert(t.adminUsers)
        .values({ id: userId, email: input.email, name: input.name, passwordHash, role: "owner" });
      await tx
        .update(t.settings)
        .set({
          studioName: input.studioName,
          contactEmail: input.email,
          setupCompletedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(t.settings.id, 1));
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("not_found", "Setup is closed.");
    throw err;
  }
  await audit(
    { kind: "admin", userId, role: "owner", sessionId: "", name: input.name },
    "setup.completed",
  );
  return createSession(userId, ctx);
}

/* Sessions -------------------------------------------------------------------------------- */

export async function createSession(userId: string, ctx: RequestContext): Promise<NewSession> {
  const token = randomToken();
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_ABSOLUTE_MS);
  await db()
    .insert(t.adminSessions)
    .values({
      id: uuidv7(),
      tokenHash: hashToken(token),
      userId,
      expiresAt,
      idleExpiresAt: new Date(now + SESSION_IDLE_MS),
      ip: truncateIp(ctx.ip),
      userAgent: ctx.userAgent?.slice(0, 300) ?? null,
    });
  return { token, expiresAt };
}

/** Resolves an admin session cookie to an Actor, sliding the idle timeout. */
export async function adminFromSessionToken(
  token: string | undefined,
): Promise<Extract<Actor, { kind: "admin" }> | null> {
  if (!token || token.length > 100) return null;
  const now = new Date();
  const rows = await db()
    .select({ session: t.adminSessions, user: t.adminUsers })
    .from(t.adminSessions)
    .innerJoin(t.adminUsers, eq(t.adminUsers.id, t.adminSessions.userId))
    .where(
      and(
        eq(t.adminSessions.tokenHash, hashToken(token)),
        isNull(t.adminSessions.revokedAt),
        gt(t.adminSessions.expiresAt, now),
        gt(t.adminSessions.idleExpiresAt, now),
        isNull(t.adminUsers.disabledAt),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  // Only write when the last refresh is older than a minute, to keep reads cheap.
  if (now.getTime() - row.session.lastSeenAt.getTime() > 60_000) {
    await db()
      .update(t.adminSessions)
      .set({ lastSeenAt: now, idleExpiresAt: new Date(now.getTime() + SESSION_IDLE_MS) })
      .where(eq(t.adminSessions.id, row.session.id));
  }
  return {
    kind: "admin",
    userId: row.user.id,
    role: row.user.role,
    sessionId: row.session.id,
    name: row.user.name,
  };
}

export const loginInput = z.object({
  email,
  password: z.string().min(1, "Enter your password.").max(200),
});

/** Either signed in, or the password was right and an authenticator code is still needed. */
export type LoginResult =
  | (NewSession & { secondStep?: undefined })
  | { secondStep: { token: string; expiresAt: Date }; token?: undefined };

export async function login(
  raw: z.input<typeof loginInput>,
  ctx: RequestContext,
): Promise<LoginResult> {
  const input = parse(loginInput, raw);
  await rateLimit(`login:ip:${ctx.ip ?? "unknown"}`, LIMITS.login);
  await rateLimit(`login:email:${input.email}`, LIMITS.loginEmail);
  const [user] = await db()
    .select()
    .from(t.adminUsers)
    .where(sql`lower(${t.adminUsers.email}) = ${input.email}`)
    .limit(1);
  const fail = () => invalid("That email and password don't match. Try again.");
  if (!user || user.disabledAt) {
    await burnPasswordCheck(input.password);
    await audit(system, "login.failed", undefined, { email: input.email });
    throw fail();
  }
  if (!(await verifyPassword(user.passwordHash, input.password))) {
    await audit(system, "login.failed", { kind: "admin_user", id: user.id });
    throw fail();
  }
  if (user.totpEnabledAt) {
    return { secondStep: await createLoginChallenge(user.id) };
  }
  await db()
    .update(t.adminUsers)
    .set({ lastLoginAt: new Date() })
    .where(eq(t.adminUsers.id, user.id));
  const session = await createSession(user.id, ctx);
  await audit(
    { kind: "admin", userId: user.id, role: user.role, sessionId: "", name: user.name },
    "login.succeeded",
  );
  return session;
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

async function createLoginChallenge(userId: string) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
  await db()
    .insert(t.adminLoginChallenges)
    .values({ id: uuidv7(), tokenHash: hashToken(token), userId, expiresAt });
  return { token, expiresAt };
}

export async function logout(token: string | undefined) {
  if (!token) return;
  await db()
    .update(t.adminSessions)
    .set({ revokedAt: new Date() })
    .where(eq(t.adminSessions.tokenHash, hashToken(token)));
}

export async function revokeAllSessions(userId: string, tx: Executor = db()) {
  await tx
    .update(t.adminSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(t.adminSessions.userId, userId), isNull(t.adminSessions.revokedAt)));
}

/* Admin management (owner only) ----------------------------------------------------------- */

export async function listAdmins(actor: Actor) {
  requireAdmin(actor);
  const users = await db()
    .select({
      id: t.adminUsers.id,
      email: t.adminUsers.email,
      name: t.adminUsers.name,
      role: t.adminUsers.role,
      disabledAt: t.adminUsers.disabledAt,
      lastLoginAt: t.adminUsers.lastLoginAt,
    })
    .from(t.adminUsers)
    .orderBy(t.adminUsers.createdAt);
  const invites = await db()
    .select({
      id: t.adminInvites.id,
      email: t.adminInvites.email,
      role: t.adminInvites.role,
      expiresAt: t.adminInvites.expiresAt,
    })
    .from(t.adminInvites)
    .where(
      and(
        isNull(t.adminInvites.acceptedAt),
        isNull(t.adminInvites.revokedAt),
        gt(t.adminInvites.expiresAt, new Date()),
      ),
    );
  return { users, invites };
}

export const inviteInput = z.object({ email, role: z.enum(["admin"]).default("admin") });

/** Returns the one-time invite token; only its hash is stored. */
export async function inviteAdmin(
  actor: Actor,
  raw: z.input<typeof inviteInput>,
): Promise<{ token: string }> {
  requireOwner(actor);
  const input = parse(inviteInput, raw);
  const existing = await db()
    .select({ id: t.adminUsers.id })
    .from(t.adminUsers)
    .where(sql`lower(${t.adminUsers.email}) = ${input.email}`);
  if (existing.length) throw conflict("Someone with that email already has access.");
  const token = randomToken();
  const id = uuidv7();
  await db()
    .insert(t.adminInvites)
    .values({
      id,
      email: input.email,
      role: input.role as AdminRole,
      tokenHash: hashToken(token),
      invitedBy: actor.userId,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    });
  await audit(actor, "admin.invited", { kind: "admin_invite", id }, { email: input.email });
  return { token };
}

export async function revokeInvite(actor: Actor, inviteId: string) {
  requireOwner(actor);
  await db()
    .update(t.adminInvites)
    .set({ revokedAt: new Date() })
    .where(eq(t.adminInvites.id, inviteId));
  await audit(actor, "admin.invite_revoked", { kind: "admin_invite", id: inviteId });
}

export async function findInvite(token: string) {
  const [invite] = await db()
    .select()
    .from(t.adminInvites)
    .where(
      and(
        eq(t.adminInvites.tokenHash, hashToken(token)),
        isNull(t.adminInvites.acceptedAt),
        isNull(t.adminInvites.revokedAt),
        gt(t.adminInvites.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return invite ?? null;
}

export const acceptInviteInput = z.object({
  token: z.string().min(10),
  name,
  password: z.string(),
});

export async function acceptInvite(
  raw: z.input<typeof acceptInviteInput>,
  ctx: RequestContext,
): Promise<NewSession> {
  const input = parse(acceptInviteInput, raw);
  await rateLimit(`invite:${ctx.ip ?? "unknown"}`, LIMITS.login);
  const invite = await findInvite(input.token);
  if (!invite)
    throw new AppError(
      "not_found",
      "This invitation has expired or was already used. Ask the owner for a new one.",
    );
  passwordOrThrow(input.password);
  const passwordHash = await hashPassword(input.password);
  const userId = uuidv7();
  await db().transaction(async (tx) => {
    const updated = await tx
      .update(t.adminInvites)
      .set({ acceptedAt: new Date() })
      .where(and(eq(t.adminInvites.id, invite.id), isNull(t.adminInvites.acceptedAt)))
      .returning({ id: t.adminInvites.id });
    if (!updated.length) throw new AppError("conflict", "This invitation was already used.");
    await tx.insert(t.adminUsers).values({
      id: userId,
      email: invite.email,
      name: input.name,
      passwordHash,
      role: invite.role,
    });
  });
  await audit(
    { kind: "admin", userId, role: invite.role, sessionId: "", name: input.name },
    "admin.invite_accepted",
  );
  return createSession(userId, ctx);
}

export async function setAdminDisabled(actor: Actor, userId: string, disabled: boolean) {
  requireOwner(actor);
  if (userId === actor.userId) throw invalid("You can't disable your own account.");
  await db().transaction(async (tx) => {
    const [user] = await tx
      .update(t.adminUsers)
      .set({ disabledAt: disabled ? new Date() : null, updatedAt: new Date() })
      .where(and(eq(t.adminUsers.id, userId), eq(t.adminUsers.role, "admin")))
      .returning({ id: t.adminUsers.id });
    if (!user) throw new AppError("not_found", "That admin doesn't exist.");
    if (disabled) await revokeAllSessions(userId, tx);
  });
  await audit(actor, disabled ? "admin.disabled" : "admin.enabled", {
    kind: "admin_user",
    id: userId,
  });
}

export const changePasswordInput = z.object({
  current: z.string().min(1, "Enter your current password."),
  next: z.string(),
});

export async function changePassword(
  actor: Actor,
  raw: z.input<typeof changePasswordInput>,
  ctx: RequestContext,
): Promise<NewSession> {
  requireAdmin(actor);
  const input = parse(changePasswordInput, raw);
  const [user] = await db().select().from(t.adminUsers).where(eq(t.adminUsers.id, actor.userId));
  if (!user || !(await verifyPassword(user.passwordHash, input.current))) {
    throw invalid("Your current password isn't right.", { current: "Incorrect password" });
  }
  passwordOrThrow(input.next);
  const passwordHash = await hashPassword(input.next);
  await db().transaction(async (tx) => {
    await tx
      .update(t.adminUsers)
      .set({ passwordHash, updatedAt: new Date() })
      .where(eq(t.adminUsers.id, user.id));
    await revokeAllSessions(user.id, tx);
  });
  await audit(actor, "admin.password_changed", { kind: "admin_user", id: user.id });
  // Rotate: all sessions were revoked; issue a fresh one for the current device.
  return createSession(user.id, ctx);
}

/** CLI recovery (`pnpm gk:reset-password`) for when no one can sign in. */
export async function resetPasswordFromCli(emailAddress: string, newPassword: string) {
  passwordOrThrow(newPassword);
  const normalized = emailAddress.trim().toLowerCase();
  const passwordHash = await hashPassword(newPassword);
  const [user] = await db()
    .update(t.adminUsers)
    .set({
      passwordHash,
      disabledAt: null,
      totpSecretSealed: null,
      totpPendingSealed: null,
      totpEnabledAt: null,
      totpLastCounter: null,
      updatedAt: new Date(),
    })
    .where(sql`lower(${t.adminUsers.email}) = ${normalized}`)
    .returning({ id: t.adminUsers.id });
  if (!user) throw new AppError("not_found", `No admin with email ${normalized}.`);
  await revokeAllSessions(user.id);
  await audit(system, "admin.password_reset_cli", { kind: "admin_user", id: user.id });
}

/* Helpers --------------------------------------------------------------------------------- */

export function isUniqueViolation(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 4 && e; i++) {
    if (typeof e === "object" && e && "code" in e && (e as { code: unknown }).code === "23505")
      return true;
    e = typeof e === "object" && e && "cause" in e ? (e as { cause: unknown }).cause : undefined;
  }
  return false;
}

/** Store only a network prefix for privacy (IPv4 /24, IPv6 /48). */
export function truncateIp(ip: string | null): string | null {
  if (!ip) return null;
  if (ip.includes(".")) return ip.split(".").slice(0, 3).join(".") + ".0";
  return ip.split(":").slice(0, 3).join(":") + "::";
}
