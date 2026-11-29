import "server-only";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { audit } from "../audit";
import { verifyPassword } from "../auth/password";
import { open, seal } from "../auth/secretbox";
import { newTotpSecret, otpauthUri, verifyTotp } from "../auth/totp";
import { hashToken } from "../crypto";
import { db, t, type Executor } from "../db";
import { AppError, invalid } from "../errors";
import { uuidv7 } from "../ids";
import { requireAdmin, type Actor } from "../policy";
import { LIMITS, rateLimit } from "../rate-limit";
import { getSettings } from "../settings";
import { createSession, revokeAllSessions, type NewSession, type RequestContext } from "./auth";

const RECOVERY_CODES = 10;
const MAX_CHALLENGE_ATTEMPTS = 5;

/** Recovery codes look like `k7mq-x2fp`; compared case- and dash-insensitively. */
const normalizeRecovery = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, "");

function newRecoveryCode(): string {
  const raw = randomBytes(5)
    .toString("base64url")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "x")
    .slice(0, 8)
    .padEnd(8, "x");
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

async function replaceRecoveryCodes(userId: string, tx: Executor): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
  await tx.delete(t.adminRecoveryCodes).where(eq(t.adminRecoveryCodes.userId, userId));
  await tx
    .insert(t.adminRecoveryCodes)
    .values(
      codes.map((c) => ({ id: uuidv7(), userId, codeHash: hashToken(normalizeRecovery(c)) })),
    );
  return codes;
}

async function loadUser(userId: string) {
  const [user] = await db().select().from(t.adminUsers).where(eq(t.adminUsers.id, userId));
  if (!user) throw new AppError("not_found", "That account doesn't exist.");
  return user;
}

export async function twoFactorStatus(actor: Actor) {
  requireAdmin(actor);
  const user = await loadUser(actor.userId);
  const [left] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(t.adminRecoveryCodes)
    .where(and(eq(t.adminRecoveryCodes.userId, user.id), isNull(t.adminRecoveryCodes.usedAt)));
  return {
    enabled: Boolean(user.totpEnabledAt),
    enabledAt: user.totpEnabledAt,
    recoveryCodesLeft: left?.n ?? 0,
  };
}

/** Step 1 of set-up: a new secret to scan. Not active until a code confirms it. */
export async function beginTwoFactor(actor: Actor) {
  requireAdmin(actor);
  const user = await loadUser(actor.userId);
  if (user.totpEnabledAt) throw new AppError("conflict", "Two-step sign-in is already on.");
  const secret = newTotpSecret();
  await db()
    .update(t.adminUsers)
    .set({ totpPendingSealed: seal(secret) })
    .where(eq(t.adminUsers.id, user.id));
  const uri = otpauthUri(secret, user.email, (await getSettings()).studioName);
  const qrSvg = await QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return { secret: secret.replace(/(.{4})/g, "$1 ").trim(), qrSvg };
}

/** Step 2: the first code proves the app is set up. Returns recovery codes, shown once. */
export async function confirmTwoFactor(
  actor: Actor,
  code: string,
): Promise<{ recoveryCodes: string[] }> {
  requireAdmin(actor);
  await rateLimit(`2fa:confirm:${actor.userId}`, LIMITS.loginEmail);
  const user = await loadUser(actor.userId);
  const secret = user.totpPendingSealed ? open(user.totpPendingSealed) : null;
  if (!secret) throw new AppError("conflict", "Start set-up again: the code to scan has expired.");
  const counter = verifyTotp(secret, code, null);
  if (counter === null)
    throw invalid("That code isn't right. Check the time on your phone and try the newest code.", {
      code: "Incorrect code",
    });
  const recoveryCodes = await db().transaction(async (tx) => {
    await tx
      .update(t.adminUsers)
      .set({
        totpSecretSealed: seal(secret),
        totpPendingSealed: null,
        totpEnabledAt: new Date(),
        totpLastCounter: counter,
        updatedAt: new Date(),
      })
      .where(eq(t.adminUsers.id, user.id));
    return replaceRecoveryCodes(user.id, tx);
  });
  await audit(actor, "2fa.enabled", { kind: "admin_user", id: user.id });
  return { recoveryCodes };
}

/** Checks an authenticator code or an unused recovery code; consumes it on success. */
async function checkSecondFactor(
  user: typeof t.adminUsers.$inferSelect,
  code: string,
  tx: Executor,
): Promise<boolean> {
  const secret = user.totpSecretSealed ? open(user.totpSecretSealed) : null;
  if (secret) {
    const counter = verifyTotp(secret, code, user.totpLastCounter);
    if (counter !== null) {
      await tx
        .update(t.adminUsers)
        .set({ totpLastCounter: counter })
        .where(eq(t.adminUsers.id, user.id));
      return true;
    }
  }
  const normalized = normalizeRecovery(code);
  if (normalized.length !== 8) return false;
  const used = await tx
    .update(t.adminRecoveryCodes)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(t.adminRecoveryCodes.userId, user.id),
        eq(t.adminRecoveryCodes.codeHash, hashToken(normalized)),
        isNull(t.adminRecoveryCodes.usedAt),
      ),
    )
    .returning({ id: t.adminRecoveryCodes.id });
  return used.length > 0;
}

export async function disableTwoFactor(actor: Actor, input: { password: string; code: string }) {
  requireAdmin(actor);
  await rateLimit(`2fa:disable:${actor.userId}`, LIMITS.loginEmail);
  const user = await loadUser(actor.userId);
  if (!user.totpEnabledAt) return;
  if (!(await verifyPassword(user.passwordHash, input.password)))
    throw invalid("Your password isn't right.", { password: "Incorrect password" });
  await db().transaction(async (tx) => {
    if (!(await checkSecondFactor(user, input.code, tx)))
      throw invalid("That code isn't right.", { code: "Incorrect code" });
    await tx
      .update(t.adminUsers)
      .set({
        totpSecretSealed: null,
        totpPendingSealed: null,
        totpEnabledAt: null,
        totpLastCounter: null,
        updatedAt: new Date(),
      })
      .where(eq(t.adminUsers.id, user.id));
    await tx.delete(t.adminRecoveryCodes).where(eq(t.adminRecoveryCodes.userId, user.id));
  });
  await audit(actor, "2fa.disabled", { kind: "admin_user", id: user.id });
}

export async function regenerateRecoveryCodes(
  actor: Actor,
  code: string,
): Promise<{ recoveryCodes: string[] }> {
  requireAdmin(actor);
  await rateLimit(`2fa:codes:${actor.userId}`, LIMITS.loginEmail);
  const user = await loadUser(actor.userId);
  if (!user.totpEnabledAt) throw new AppError("conflict", "Turn on two-step sign-in first.");
  const recoveryCodes = await db().transaction(async (tx) => {
    if (!(await checkSecondFactor(user, code, tx)))
      throw invalid("That code isn't right.", { code: "Incorrect code" });
    return replaceRecoveryCodes(user.id, tx);
  });
  await audit(actor, "2fa.recovery_codes_regenerated", { kind: "admin_user", id: user.id });
  return { recoveryCodes };
}

/**
 * Second step of sign-in. The challenge token came from a correct password; it allows a few
 * attempts within five minutes, then the person has to start over.
 */
export async function completeSecondStep(
  challengeToken: string | undefined,
  code: string,
  ctx: RequestContext,
): Promise<NewSession> {
  await rateLimit(`login:ip:${ctx.ip ?? "unknown"}`, LIMITS.login);
  const expired = () =>
    new AppError("unauthenticated", "Sign-in timed out. Enter your password again.");
  if (!challengeToken || challengeToken.length > 100) throw expired();
  const [challenge] = await db()
    .select()
    .from(t.adminLoginChallenges)
    .where(
      and(
        eq(t.adminLoginChallenges.tokenHash, hashToken(challengeToken)),
        isNull(t.adminLoginChallenges.usedAt),
        gt(t.adminLoginChallenges.expiresAt, new Date()),
      ),
    );
  if (!challenge || challenge.attempts >= MAX_CHALLENGE_ATTEMPTS) throw expired();
  const user = await loadUser(challenge.userId);
  if (user.disabledAt) throw expired();
  const ok = await db().transaction(async (tx) => {
    await tx
      .update(t.adminLoginChallenges)
      .set({ attempts: sql`${t.adminLoginChallenges.attempts} + 1` })
      .where(eq(t.adminLoginChallenges.id, challenge.id));
    const passed = await checkSecondFactor(user, code, tx);
    if (passed)
      await tx
        .update(t.adminLoginChallenges)
        .set({ usedAt: new Date() })
        .where(eq(t.adminLoginChallenges.id, challenge.id));
    return passed;
  });
  if (!ok) {
    await audit({ kind: "system" }, "login.second_step_failed", {
      kind: "admin_user",
      id: user.id,
    });
    throw invalid("That code isn't right. Use the newest code from your app, or a recovery code.", {
      code: "Incorrect code",
    });
  }
  await db()
    .update(t.adminUsers)
    .set({ lastLoginAt: new Date() })
    .where(eq(t.adminUsers.id, user.id));
  await audit(
    { kind: "admin", userId: user.id, role: user.role, sessionId: "", name: user.name },
    "login.succeeded",
    undefined,
    { secondStep: true },
  );
  return createSession(user.id, ctx);
}

/** For tests and the CLI: turns two-step sign-in off without a code. */
export async function resetTwoFactorForUser(userId: string) {
  await db()
    .update(t.adminUsers)
    .set({
      totpSecretSealed: null,
      totpPendingSealed: null,
      totpEnabledAt: null,
      totpLastCounter: null,
    })
    .where(eq(t.adminUsers.id, userId));
  await db().delete(t.adminRecoveryCodes).where(eq(t.adminRecoveryCodes.userId, userId));
  await revokeAllSessions(userId);
}
