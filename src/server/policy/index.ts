/**
 * Authorization policy (ARCHITECTURE.md § Authorization model).
 *
 * This is the only place access decisions are made. Pages, server actions, route handlers and
 * jobs all go through these functions — never through ad-hoc checks.
 * Functions here are pure (no I/O) so every rule is unit-testable.
 */
import { and, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import { t } from "../db";
import type { AdminRole, DownloadPolicy } from "../db/schema";
import { AppError } from "../errors";

export type ShareGrant = {
  type: "share";
  shareLinkId: string;
  allowDownloads: "none" | "web";
};

export type ProofingGrant = {
  type: "proofing";
  proofingSessionId: string;
  clientName: string;
  canFavorite: boolean;
  canComment: boolean;
  downloadPolicy: DownloadPolicy;
  selectionLimit: number | null;
  status: "invited" | "active" | "submitted" | "closed";
};

export type Actor =
  | { kind: "anonymous" }
  | { kind: "system" }
  | { kind: "admin"; userId: string; role: AdminRole; sessionId: string; name: string }
  | {
      kind: "visitor";
      sessionId: string;
      galleryId: string;
      unlocked: boolean;
      grant: ShareGrant | ProofingGrant;
    };

export type GalleryForPolicy = {
  id: string;
  status: "draft" | "published" | "archived";
  visibility: "public" | "unlisted" | "private";
  downloadPolicy: DownloadPolicy;
  expiresAt: Date | null;
  deletedAt: Date | null;
};

export type PhotoForPolicy = {
  galleryId: string;
  hidden: boolean;
  restricted: boolean;
  status: string;
  deletedAt: Date | null;
};

export const anonymous: Actor = { kind: "anonymous" };
export const system: Actor = { kind: "system" };

/* Admin ----------------------------------------------------------------------------------- */

export function isAdmin(actor: Actor): actor is Extract<Actor, { kind: "admin" }> {
  return actor.kind === "admin";
}

export function requireAdmin(actor: Actor): asserts actor is Extract<Actor, { kind: "admin" }> {
  if (actor.kind !== "admin") {
    throw new AppError("unauthenticated", "Sign in to continue.");
  }
}

/** Owner-only actions: manage admins, module toggles, payment settings. */
export function requireOwner(actor: Actor): asserts actor is Extract<Actor, { kind: "admin" }> {
  requireAdmin(actor);
  if (actor.role !== "owner") {
    throw new AppError("forbidden", "Only the studio owner can do that.");
  }
}

/** Admins and the job runner may act on any content. */
export function canManageContent(actor: Actor): boolean {
  return actor.kind === "admin" || actor.kind === "system";
}

export function requireContentManager(actor: Actor) {
  if (!canManageContent(actor)) {
    if (actor.kind === "anonymous" || actor.kind === "visitor") {
      throw new AppError("unauthenticated", "Sign in to continue.");
    }
    throw new AppError("forbidden", "You don't have access to that.");
  }
}

/* Galleries ------------------------------------------------------------------------------- */

export function galleryIsLive(g: GalleryForPolicy, now = new Date()): boolean {
  return !g.deletedAt && g.status === "published" && (!g.expiresAt || g.expiresAt > now);
}

export function canViewGallery(actor: Actor, g: GalleryForPolicy, now = new Date()): boolean {
  if (canManageContent(actor)) return !g.deletedAt;
  if (!galleryIsLive(g, now)) return false;
  if (g.visibility === "public") return true;
  if (actor.kind !== "visitor" || actor.galleryId !== g.id || !actor.unlocked) return false;
  if (g.visibility === "unlisted") return true;
  // Private galleries are reachable only by named clients (proofing sessions).
  return actor.grant.type === "proofing";
}

/** Denied gallery access is reported as "not found" so existence isn't confirmed. */
export function assertCanViewGallery(actor: Actor, g: GalleryForPolicy) {
  if (!canViewGallery(actor, g)) throw new AppError("not_found", "That gallery doesn't exist.");
}

/* Photos ---------------------------------------------------------------------------------- */

export function canViewPhoto(
  actor: Actor,
  g: GalleryForPolicy,
  p: PhotoForPolicy,
  restrictedTo: readonly string[] = [],
): boolean {
  if (p.galleryId !== g.id || p.deletedAt) return false;
  if (canManageContent(actor)) return true;
  if (!canViewGallery(actor, g) || p.status !== "ready" || p.hidden) return false;
  if (!p.restricted) return true;
  return (
    actor.kind === "visitor" &&
    actor.grant.type === "proofing" &&
    restrictedTo.includes(actor.grant.proofingSessionId)
  );
}

/**
 * SQL predicate equivalent to canViewPhoto for listings, so restricted photos are never counted
 * or returned for other visitors. Callers must already have checked canViewGallery.
 */
export function visiblePhotosWhere(actor: Actor, galleryId: string): SQL {
  const base = and(eq(t.photos.galleryId, galleryId), isNull(t.photos.deletedAt))!;
  if (canManageContent(actor)) return base;
  const proofingId =
    actor.kind === "visitor" && actor.grant.type === "proofing"
      ? actor.grant.proofingSessionId
      : null;
  const restrictedOk = proofingId
    ? sql`exists (select 1 from ${t.photoRestrictions} where ${t.photoRestrictions.photoId} = ${t.photos.id} and ${t.photoRestrictions.proofingSessionId} = ${proofingId})`
    : sql`false`;
  return and(
    base,
    eq(t.photos.status, "ready"),
    eq(t.photos.hidden, false),
    or(eq(t.photos.restricted, false), restrictedOk),
  )!;
}

/* Downloads ------------------------------------------------------------------------------- */

const RANK: Record<DownloadPolicy, number> = { none: 0, web: 1, original: 2 };
const minPolicy = (a: DownloadPolicy, b: DownloadPolicy): DownloadPolicy =>
  RANK[a] <= RANK[b] ? a : b;

/**
 * The best download quality this actor may get for a gallery, before purchases.
 * Never derived from client input.
 */
export function downloadAllowance(actor: Actor, g: GalleryForPolicy): DownloadPolicy {
  if (canManageContent(actor)) return "original";
  if (!canViewGallery(actor, g)) return "none";
  if (actor.kind === "visitor") {
    const grantPolicy =
      actor.grant.type === "share" ? actor.grant.allowDownloads : actor.grant.downloadPolicy;
    return minPolicy(g.downloadPolicy, grantPolicy);
  }
  // Anonymous visitors of public galleries never get originals.
  return minPolicy(g.downloadPolicy, "web");
}

export function canDownload(
  actor: Actor,
  g: GalleryForPolicy,
  quality: "web" | "original",
  purchased: "none" | "web" | "original" = "none",
): boolean {
  const allowed = RANK[downloadAllowance(actor, g)] >= RANK[quality];
  return allowed || (RANK[purchased] >= RANK[quality] && canViewGallery(actor, g));
}

/* Proofing -------------------------------------------------------------------------------- */

export function proofingGrant(actor: Actor): ProofingGrant | null {
  return actor.kind === "visitor" && actor.grant.type === "proofing" ? actor.grant : null;
}

export function canChangeSelections(actor: Actor, g: GalleryForPolicy): boolean {
  const grant = proofingGrant(actor);
  return Boolean(
    grant &&
    canViewGallery(actor, g) &&
    grant.canFavorite &&
    (grant.status === "invited" || grant.status === "active"),
  );
}

export function canComment(actor: Actor, g: GalleryForPolicy): boolean {
  const grant = proofingGrant(actor);
  return Boolean(
    grant && canViewGallery(actor, g) && grant.canComment && grant.status !== "closed",
  );
}
