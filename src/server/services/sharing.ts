import "server-only";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../audit";
import { hashPassword, verifyPassword } from "../auth/password";
import { hashToken, randomToken } from "../crypto";
import { db, t, type Executor } from "../db";
import { DOWNLOAD_POLICIES } from "../db/schema";
import { env } from "../env";
import { AppError, notFound } from "../errors";
import { uuidv7 } from "../ids";
import { enqueue } from "../jobs/queue";
import { requireAdmin, type Actor, type ProofingGrant, type ShareGrant } from "../policy";
import { LIMITS, rateLimit } from "../rate-limit";
import { assertNotDemo } from "../settings";
import { parse } from "../validation";
import { getGallery } from "./galleries";

const VISITOR_SESSION_MS = 30 * 24 * 3600 * 1000;

export const shareUrl = (token: string) => `${env().APP_URL}/s/${token}`;
export const proofingUrl = (token: string) => `${env().APP_URL}/p/${token}`;

/** Sharing a draft gallery publishes it — sharing is the photographer's intent (DESIGN.md). */
async function publishIfDraft(galleryId: string, tx: Executor) {
  await tx
    .update(t.galleries)
    .set({ status: "published", updatedAt: new Date() })
    .where(and(eq(t.galleries.id, galleryId), eq(t.galleries.status, "draft")));
}

async function revokeVisitorSessions(
  where: { shareLinkId?: string; proofingSessionId?: string },
  tx: Executor,
) {
  await tx
    .update(t.visitorSessions)
    .set({ revokedAt: new Date() })
    .where(
      and(
        isNull(t.visitorSessions.revokedAt),
        where.shareLinkId
          ? eq(t.visitorSessions.shareLinkId, where.shareLinkId)
          : eq(t.visitorSessions.proofingSessionId, where.proofingSessionId!),
      ),
    );
}

/* Share links ----------------------------------------------------------------------------- */

export const shareLinkInput = z.object({
  label: z.string().trim().max(120).default("Share link"),
  password: z
    .string()
    .max(200)
    .optional()
    .transform((v) => (v ? v : undefined)),
  allowDownloads: z.enum(["none", "web"]).default("none"),
  expiresAt: z.coerce.date().nullable().optional(),
});

export async function createShareLink(
  actor: Actor,
  galleryId: string,
  raw: z.input<typeof shareLinkInput>,
) {
  requireAdmin(actor);
  assertNotDemo();
  const input = parse(shareLinkInput, raw);
  const gallery = await getGallery(galleryId);
  if (gallery.visibility === "private") {
    throw new AppError(
      "validation",
      "This gallery is only for named clients. Change who can see it first.",
    );
  }
  const token = randomToken();
  const id = uuidv7();
  await db().transaction(async (tx) => {
    await tx.insert(t.shareLinks).values({
      id,
      galleryId,
      label: input.label || "Share link",
      tokenHash: hashToken(token),
      passwordHash: input.password ? await hashPassword(input.password) : null,
      allowDownloads: input.allowDownloads,
      expiresAt: input.expiresAt ?? null,
    });
    await publishIfDraft(galleryId, tx);
  });
  await audit(actor, "share_link.created", { kind: "share_link", id }, { galleryId });
  return { id, token, url: shareUrl(token) };
}

export async function revokeShareLink(actor: Actor, galleryId: string, linkId: string) {
  requireAdmin(actor);
  assertNotDemo();
  await db().transaction(async (tx) => {
    const rows = await tx
      .update(t.shareLinks)
      .set({ revokedAt: new Date() })
      .where(and(eq(t.shareLinks.id, linkId), eq(t.shareLinks.galleryId, galleryId)))
      .returning({ id: t.shareLinks.id });
    if (!rows.length) throw notFound("That link");
    await revokeVisitorSessions({ shareLinkId: linkId }, tx);
  });
  await audit(actor, "share_link.revoked", { kind: "share_link", id: linkId });
}

/** Issues a new link with the same settings and revokes the old one (and everyone using it). */
export async function rotateShareLink(actor: Actor, galleryId: string, linkId: string) {
  requireAdmin(actor);
  assertNotDemo();
  const [old] = await db()
    .select()
    .from(t.shareLinks)
    .where(
      and(
        eq(t.shareLinks.id, linkId),
        eq(t.shareLinks.galleryId, galleryId),
        isNull(t.shareLinks.revokedAt),
      ),
    );
  if (!old) throw notFound("That link");
  const token = randomToken();
  const id = uuidv7();
  await db().transaction(async (tx) => {
    await tx.insert(t.shareLinks).values({
      ...old,
      id,
      tokenHash: hashToken(token),
      rotatedFromId: old.id,
      useCount: 0,
      lastUsedAt: null,
      createdAt: new Date(),
    });
    await tx.update(t.shareLinks).set({ revokedAt: new Date() }).where(eq(t.shareLinks.id, old.id));
    await revokeVisitorSessions({ shareLinkId: old.id }, tx);
  });
  await audit(actor, "share_link.rotated", { kind: "share_link", id }, { from: old.id });
  return { id, token, url: shareUrl(token) };
}

/* Proofing sessions (named clients) ------------------------------------------------------- */

export const proofingInput = z.object({
  clientName: z.string().trim().min(1, "Enter the client's name.").max(120),
  clientEmail: z
    .union([z.email("Enter a valid email address."), z.literal("")])
    .optional()
    .transform((v) => v || undefined),
  pin: z
    .string()
    .regex(/^\d{4,8}$/, "Use 4 to 8 digits.")
    .optional()
    .or(z.literal(""))
    .transform((v) => v || undefined),
  selectionLimit: z.coerce.number().int().min(1).max(100000).nullable().optional(),
  downloadPolicy: z.enum(DOWNLOAD_POLICIES).default("web"),
  canComment: z.boolean().default(true),
  expiresAt: z.coerce.date().nullable().optional(),
  sendEmail: z.boolean().default(false),
});

export async function createProofingSession(
  actor: Actor,
  galleryId: string,
  raw: z.input<typeof proofingInput>,
) {
  requireAdmin(actor);
  assertNotDemo();
  const input = parse(proofingInput, raw);
  const gallery = await getGallery(galleryId);
  const token = randomToken();
  const id = uuidv7();
  await db().transaction(async (tx) => {
    await tx.insert(t.proofingSessions).values({
      id,
      galleryId,
      clientName: input.clientName,
      clientEmail: input.clientEmail ?? null,
      tokenHash: hashToken(token),
      pinHash: input.pin ? await hashPassword(input.pin) : null,
      selectionLimit: input.selectionLimit ?? null,
      downloadPolicy: input.downloadPolicy,
      canComment: input.canComment,
      expiresAt: input.expiresAt ?? null,
    });
    await publishIfDraft(galleryId, tx);
    if (input.sendEmail && input.clientEmail) {
      await enqueue(
        "email.send",
        {
          template: "client_invite",
          to: input.clientEmail,
          data: {
            clientName: input.clientName,
            galleryTitle: gallery.title,
            url: proofingUrl(token),
            hasPin: Boolean(input.pin),
          },
        },
        {},
        tx,
      );
    }
  });
  await audit(actor, "proofing.created", { kind: "proofing_session", id }, { galleryId });
  return { id, token, url: proofingUrl(token) };
}

export async function revokeProofingSession(actor: Actor, galleryId: string, sessionId: string) {
  requireAdmin(actor);
  assertNotDemo();
  await db().transaction(async (tx) => {
    const rows = await tx
      .update(t.proofingSessions)
      .set({ revokedAt: new Date(), status: "closed" })
      .where(and(eq(t.proofingSessions.id, sessionId), eq(t.proofingSessions.galleryId, galleryId)))
      .returning({ id: t.proofingSessions.id });
    if (!rows.length) throw notFound("That client");
    await revokeVisitorSessions({ proofingSessionId: sessionId }, tx);
  });
  await audit(actor, "proofing.revoked", { kind: "proofing_session", id: sessionId });
}

/** New link for the same client; selections and comments are kept. */
export async function rotateProofingSession(actor: Actor, galleryId: string, sessionId: string) {
  requireAdmin(actor);
  assertNotDemo();
  const token = randomToken();
  await db().transaction(async (tx) => {
    const rows = await tx
      .update(t.proofingSessions)
      .set({ tokenHash: hashToken(token) })
      .where(
        and(
          eq(t.proofingSessions.id, sessionId),
          eq(t.proofingSessions.galleryId, galleryId),
          isNull(t.proofingSessions.revokedAt),
        ),
      )
      .returning({ id: t.proofingSessions.id });
    if (!rows.length) throw notFound("That client");
    await revokeVisitorSessions({ proofingSessionId: sessionId }, tx);
  });
  await audit(actor, "proofing.rotated", { kind: "proofing_session", id: sessionId });
  return { token, url: proofingUrl(token) };
}

/** Lets a client change their picks again after submitting. */
export async function reopenProofingSession(actor: Actor, galleryId: string, sessionId: string) {
  requireAdmin(actor);
  assertNotDemo();
  await db()
    .update(t.proofingSessions)
    .set({ status: "active", submittedAt: null })
    .where(
      and(
        eq(t.proofingSessions.id, sessionId),
        eq(t.proofingSessions.galleryId, galleryId),
        isNull(t.proofingSessions.revokedAt),
      ),
    );
  await audit(actor, "proofing.reopened", { kind: "proofing_session", id: sessionId });
}

export async function listSharing(actor: Actor, galleryId: string) {
  requireAdmin(actor);
  await getGallery(galleryId);
  const [links, clients] = await Promise.all([
    db()
      .select({
        id: t.shareLinks.id,
        label: t.shareLinks.label,
        hasPassword: sql<boolean>`${t.shareLinks.passwordHash} is not null`,
        allowDownloads: t.shareLinks.allowDownloads,
        expiresAt: t.shareLinks.expiresAt,
        useCount: t.shareLinks.useCount,
        lastUsedAt: t.shareLinks.lastUsedAt,
        createdAt: t.shareLinks.createdAt,
      })
      .from(t.shareLinks)
      .where(and(eq(t.shareLinks.galleryId, galleryId), isNull(t.shareLinks.revokedAt)))
      .orderBy(desc(t.shareLinks.createdAt)),
    db()
      .select({
        id: t.proofingSessions.id,
        clientName: t.proofingSessions.clientName,
        clientEmail: t.proofingSessions.clientEmail,
        status: t.proofingSessions.status,
        selectionLimit: t.proofingSessions.selectionLimit,
        downloadPolicy: t.proofingSessions.downloadPolicy,
        hasPin: sql<boolean>`${t.proofingSessions.pinHash} is not null`,
        submittedAt: t.proofingSessions.submittedAt,
        lastUsedAt: t.proofingSessions.lastUsedAt,
        expiresAt: t.proofingSessions.expiresAt,
        picks: sql<number>`(select count(*)::int from ${t.selections} s where s.proofing_session_id = ${t.proofingSessions}.${sql.identifier("id")})`,
      })
      .from(t.proofingSessions)
      .where(and(eq(t.proofingSessions.galleryId, galleryId), isNull(t.proofingSessions.revokedAt)))
      .orderBy(desc(t.proofingSessions.createdAt)),
  ]);
  return { links, clients };
}

/* Visitor access ------------------------------------------------------------------------- */

export type Entry = {
  galleryId: string;
  slug: string;
  visitorToken: string;
  needsUnlock: boolean;
  expiresAt: Date;
};

/**
 * Exchanges a share/proofing token from a URL for a visitor session. The page then redirects to
 * a token-free URL so the token doesn't linger in history or referrers.
 */
export async function enterWithToken(
  kind: "share" | "proofing",
  token: string,
  ip: string | null,
): Promise<Entry> {
  await rateLimit(`enter:${ip ?? "unknown"}`, LIMITS.unlock);
  if (!token || token.length > 100) throw notFound("That link");
  const now = new Date();
  const hashed = hashToken(token);
  let galleryId: string;
  let grantId: string;
  let locked: boolean;
  let grantExpiry: Date | null;
  if (kind === "share") {
    const [l] = await db()
      .select()
      .from(t.shareLinks)
      .where(
        and(
          eq(t.shareLinks.tokenHash, hashed),
          isNull(t.shareLinks.revokedAt),
          or(isNull(t.shareLinks.expiresAt), gt(t.shareLinks.expiresAt, now)),
        ),
      );
    if (!l) throw notFound("That link");
    await db()
      .update(t.shareLinks)
      .set({ useCount: sql`${t.shareLinks.useCount} + 1`, lastUsedAt: now })
      .where(eq(t.shareLinks.id, l.id));
    [galleryId, grantId, locked, grantExpiry] = [
      l.galleryId,
      l.id,
      Boolean(l.passwordHash),
      l.expiresAt,
    ];
  } else {
    const [p] = await db()
      .select()
      .from(t.proofingSessions)
      .where(
        and(
          eq(t.proofingSessions.tokenHash, hashed),
          isNull(t.proofingSessions.revokedAt),
          or(isNull(t.proofingSessions.expiresAt), gt(t.proofingSessions.expiresAt, now)),
        ),
      );
    if (!p) throw notFound("That link");
    await db()
      .update(t.proofingSessions)
      .set({ lastUsedAt: now, status: p.status === "invited" ? "active" : p.status })
      .where(eq(t.proofingSessions.id, p.id));
    [galleryId, grantId, locked, grantExpiry] = [
      p.galleryId,
      p.id,
      Boolean(p.pinHash),
      p.expiresAt,
    ];
  }
  const gallery = await getGallery(galleryId).catch(() => null);
  if (!gallery) throw notFound("That link");
  const visitorToken = randomToken();
  const maxExpiry = new Date(now.getTime() + VISITOR_SESSION_MS);
  const expiresAt = grantExpiry && grantExpiry < maxExpiry ? grantExpiry : maxExpiry;
  await db()
    .insert(t.visitorSessions)
    .values({
      id: uuidv7(),
      tokenHash: hashToken(visitorToken),
      galleryId,
      shareLinkId: kind === "share" ? grantId : null,
      proofingSessionId: kind === "proofing" ? grantId : null,
      unlocked: !locked,
      expiresAt,
    });
  return { galleryId, slug: gallery.slug, visitorToken, needsUnlock: locked, expiresAt };
}

/** Resolves a visitor cookie to an Actor, re-checking the grant every request (revocation is immediate). */
export async function visitorFromToken(
  galleryId: string,
  token: string | undefined,
): Promise<Extract<Actor, { kind: "visitor" }> | null> {
  if (!token || token.length > 100) return null;
  const now = new Date();
  const [row] = await db()
    .select({ v: t.visitorSessions, link: t.shareLinks, proof: t.proofingSessions })
    .from(t.visitorSessions)
    .leftJoin(t.shareLinks, eq(t.shareLinks.id, t.visitorSessions.shareLinkId))
    .leftJoin(t.proofingSessions, eq(t.proofingSessions.id, t.visitorSessions.proofingSessionId))
    .where(
      and(
        eq(t.visitorSessions.tokenHash, hashToken(token)),
        eq(t.visitorSessions.galleryId, galleryId),
        isNull(t.visitorSessions.revokedAt),
        gt(t.visitorSessions.expiresAt, now),
      ),
    );
  if (!row) return null;
  let grant: ShareGrant | ProofingGrant;
  if (row.link) {
    if (row.link.revokedAt || (row.link.expiresAt && row.link.expiresAt <= now)) return null;
    grant = { type: "share", shareLinkId: row.link.id, allowDownloads: row.link.allowDownloads };
  } else if (row.proof) {
    const p = row.proof;
    if (p.revokedAt || (p.expiresAt && p.expiresAt <= now)) return null;
    grant = {
      type: "proofing",
      proofingSessionId: p.id,
      clientName: p.clientName,
      canFavorite: p.canFavorite,
      canComment: p.canComment,
      downloadPolicy: p.downloadPolicy,
      selectionLimit: p.selectionLimit,
      status: p.status,
    };
  } else {
    return null;
  }
  return { kind: "visitor", sessionId: row.v.id, galleryId, unlocked: row.v.unlocked, grant };
}

/** Checks a share-link password or client PIN and unlocks the visitor session. */
export async function unlockVisitor(
  galleryId: string,
  token: string | undefined,
  secret: string,
  ip: string | null,
) {
  await rateLimit(`unlock:${ip ?? "unknown"}`, LIMITS.unlock);
  if (!token) throw notFound("That gallery");
  const [row] = await db()
    .select({
      v: t.visitorSessions,
      linkHash: t.shareLinks.passwordHash,
      pinHash: t.proofingSessions.pinHash,
    })
    .from(t.visitorSessions)
    .leftJoin(t.shareLinks, eq(t.shareLinks.id, t.visitorSessions.shareLinkId))
    .leftJoin(t.proofingSessions, eq(t.proofingSessions.id, t.visitorSessions.proofingSessionId))
    .where(
      and(
        eq(t.visitorSessions.tokenHash, hashToken(token)),
        eq(t.visitorSessions.galleryId, galleryId),
        isNull(t.visitorSessions.revokedAt),
      ),
    );
  if (!row) throw notFound("That gallery");
  await rateLimit(`unlock:session:${row.v.id}`, { limit: 8, windowSeconds: 15 * 60 });
  const stored = row.linkHash ?? row.pinHash;
  if (!stored || !(await verifyPassword(stored, secret))) {
    throw new AppError(
      "validation",
      row.pinHash ? "That PIN isn't right." : "That password isn't right.",
    );
  }
  await db()
    .update(t.visitorSessions)
    .set({ unlocked: true })
    .where(eq(t.visitorSessions.id, row.v.id));
}
