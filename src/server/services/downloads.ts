import "server-only";
import { and, asc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { PassThrough, type Readable } from "node:stream";
import yazl from "yazl";
import { keys, storage } from "@/integrations/storage";
import { hashToken } from "../crypto";
import { db, t } from "../db";
import type { DownloadPolicy } from "../db/schema";
import { AppError, notFound } from "../errors";
import { uuidv7 } from "../ids";
import { enqueue } from "../jobs/queue";
import { createHash } from "node:crypto";
import {
  canDownload,
  canViewPhoto,
  proofingGrant,
  visiblePhotosWhere,
  type Actor,
} from "../policy";
import { getGallery, type Gallery } from "./galleries";

const ORIGINAL_URL_TTL_MS = 10 * 60 * 1000;
const ARCHIVE_TTL_MS = 14 * 24 * 3600 * 1000;
export const ARCHIVE_PART_BYTES = Number(process.env.ARCHIVE_PART_MB ?? 2048) * 1024 * 1024;

export type Quality = "web" | "original";

/* Purchased download grants (receipt links) ----------------------------------------------- */

type Grant = typeof t.downloadGrants.$inferSelect;

export async function findGrant(token: string | undefined | null): Promise<Grant | null> {
  if (!token || token.length > 100) return null;
  const now = new Date();
  const [g] = await db()
    .select()
    .from(t.downloadGrants)
    .where(
      and(
        eq(t.downloadGrants.tokenHash, hashToken(token)),
        isNull(t.downloadGrants.revokedAt),
        or(isNull(t.downloadGrants.expiresAt), gt(t.downloadGrants.expiresAt, now)),
      ),
    );
  return g ?? null;
}

function grantCovers(
  grant: Grant | null,
  galleryId: string,
  photoId: string | null,
  quality: Quality,
): boolean {
  if (!grant || grant.galleryId !== galleryId) return false;
  if (quality === "original" && grant.quality !== "original") return false;
  return grant.photoIds === null || (photoId !== null && grant.photoIds.includes(photoId));
}

/* Single photo ---------------------------------------------------------------------------- */

/** Authorizes and returns a short-lived signed URL that downloads one photo as an attachment. */
export async function photoDownloadUrl(
  actor: Actor,
  photoId: string,
  quality: Quality,
  grantToken?: string | null,
): Promise<string> {
  const [photo] = await db()
    .select()
    .from(t.photos)
    .where(and(eq(t.photos.id, photoId), isNull(t.photos.deletedAt)));
  if (!photo || photo.status !== "ready") throw notFound("That photo");
  const gallery = await getGallery(photo.galleryId).catch(() => null);
  if (!gallery) throw notFound("That photo");
  const grant = await findGrant(grantToken);
  const viaGrant = grantCovers(grant, gallery.id, photo.id, quality);
  if (!viaGrant) {
    const restrictedTo = photo.restricted
      ? (
          await db()
            .select()
            .from(t.photoRestrictions)
            .where(eq(t.photoRestrictions.photoId, photo.id))
        ).map((r) => r.proofingSessionId)
      : [];
    if (!canViewPhoto(actor, gallery, photo, restrictedTo)) throw notFound("That photo");
    if (!canDownload(actor, gallery, quality))
      throw new AppError("forbidden", "Downloads aren't available for this photo.");
  } else {
    await db()
      .update(t.downloadGrants)
      .set({ useCount: sql`${t.downloadGrants.useCount} + 1` })
      .where(eq(t.downloadGrants.id, grant!.id));
  }
  const s = storage();
  const expiresAt = new Date(Date.now() + ORIGINAL_URL_TTL_MS);
  if (quality === "original") {
    return s.signedGetUrl(photo.originalKey, {
      expiresAt,
      downloadName: photo.originalFilename,
      cacheControl: "private, no-store",
    });
  }
  const [variant] = await db()
    .select()
    .from(t.photoVariants)
    .where(and(eq(t.photoVariants.photoId, photo.id), eq(t.photoVariants.kind, "download")));
  if (!variant)
    throw new AppError("conflict", "This photo is still being prepared. Try again in a minute.");
  return s.signedGetUrl(variant.storageKey, {
    expiresAt,
    downloadName: `${photo.originalFilename.replace(/\.[^.]+$/, "")}.jpg`,
    cacheControl: "private, no-store",
  });
}

/* Archives (ADR-0006) ----------------------------------------------------------------------- */

type ArchivePhoto = { id: string; bytes: number };

async function photosForArchive(
  actor: Actor,
  gallery: Gallery,
  scope: "gallery" | "selection" | "order",
  quality: Quality,
  grant: Grant | null,
): Promise<ArchivePhoto[]> {
  const sizeExpr =
    quality === "original"
      ? t.photos.originalBytes
      : sql<number>`coalesce((select v.bytes from ${t.photoVariants} v where v.photo_id = ${t.photos.id} and v.kind = 'download'), 0)`;
  let where;
  if (scope === "order") {
    if (!grant) throw new AppError("forbidden", "This download link isn't valid.");
    where = and(
      eq(t.photos.galleryId, gallery.id),
      isNull(t.photos.deletedAt),
      eq(t.photos.status, "ready"),
      grant.photoIds ? inArray(t.photos.id, grant.photoIds) : undefined,
    );
  } else if (scope === "selection") {
    const p = proofingGrant(actor);
    if (!p) throw new AppError("forbidden", "Only clients can download their picks.");
    where = and(
      visiblePhotosWhere(actor, gallery.id),
      sql`exists (select 1 from ${t.selections} s where s.photo_id = ${t.photos.id} and s.proofing_session_id = ${p.proofingSessionId})`,
    );
  } else {
    where = and(visiblePhotosWhere(actor, gallery.id), eq(t.photos.status, "ready"));
  }
  const rows = await db()
    .select({ id: t.photos.id, bytes: sizeExpr })
    .from(t.photos)
    .where(where)
    .orderBy(asc(t.photos.position), asc(t.photos.createdAt));
  return rows.map((r) => ({ id: r.id, bytes: Number(r.bytes) }));
}

/** Splits photos into parts of at most `limit` bytes, preserving order. */
export function splitIntoParts<T extends { bytes: number }>(items: T[], limit: number): T[][] {
  const parts: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const item of items) {
    if (current.length && size + item.bytes > limit) {
      parts.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += item.bytes;
  }
  if (current.length) parts.push(current);
  return parts;
}

export type ArchiveStatus = {
  archiveId: string;
  status: "building" | "ready" | "failed" | "stale";
  totalBytes: number;
  photoCount: number;
  parts: { partNumber: number; status: string; bytes: number; url: string | null }[];
};

/**
 * Finds or creates the archive for exactly this set of photos and quality, and queues one build
 * job per part. Identical requests reuse the same archive until the gallery changes.
 */
export async function requestArchive(
  actor: Actor,
  galleryId: string,
  scope: "gallery" | "selection" | "order",
  quality: Quality,
  grantToken?: string | null,
): Promise<ArchiveStatus> {
  const gallery = await getGallery(galleryId).catch(() => null);
  if (!gallery) throw notFound("That gallery");
  const grant = scope === "order" ? await findGrant(grantToken) : null;
  const allowed =
    scope === "order"
      ? Boolean(
          grant &&
          grant.galleryId === gallery.id &&
          (quality === "web" || grant.quality === "original"),
        )
      : canDownload(actor, gallery, quality);
  if (!allowed) {
    throw new AppError("forbidden", "Downloads aren't available for this gallery.");
  }
  const photos = await photosForArchive(actor, gallery, scope, quality, grant);
  if (!photos.length) throw new AppError("validation", "There are no photos to download yet.");
  const scopeRef = createHash("sha256")
    .update(photos.map((p) => p.id).join(","))
    .digest("hex")
    .slice(0, 24);
  const totalBytes = photos.reduce((s, p) => s + p.bytes, 0);
  const id = uuidv7();
  const inserted = await db()
    .insert(t.downloadArchives)
    .values({
      id,
      galleryId,
      scope,
      scopeRef,
      quality,
      contentVersion: gallery.contentVersion,
      totalBytes,
      expiresAt: new Date(Date.now() + ARCHIVE_TTL_MS),
    })
    .onConflictDoNothing()
    .returning({ id: t.downloadArchives.id });
  if (inserted.length) {
    const parts = splitIntoParts(photos, ARCHIVE_PART_BYTES);
    await db().transaction(async (tx) => {
      await tx.insert(t.downloadArchiveParts).values(
        parts.map((p, i) => ({
          archiveId: id,
          partNumber: i + 1,
          photoIds: p.map((x) => x.id),
          storageKey: keys.archivePart(id, i + 1),
          bytes: 0,
        })),
      );
      for (let i = 0; i < parts.length; i++) {
        await enqueue(
          "archive.part",
          { archiveId: id, partNumber: i + 1 },
          { idempotencyKey: `archive:${id}:${i + 1}`, priority: 4, maxAttempts: 4 },
          tx,
        );
      }
    });
  }
  const [archive] = await db()
    .select()
    .from(t.downloadArchives)
    .where(
      and(
        eq(t.downloadArchives.galleryId, galleryId),
        eq(t.downloadArchives.scope, scope),
        eq(t.downloadArchives.scopeRef, scopeRef),
        eq(t.downloadArchives.quality, quality),
        eq(t.downloadArchives.contentVersion, gallery.contentVersion),
      ),
    );
  return archiveStatusFor(archive!, gallery, photos.length);
}

/** Polled by the client while parts are prepared. Re-authorizes on every call. */
export async function archiveStatus(
  actor: Actor,
  archiveId: string,
  grantToken?: string | null,
): Promise<ArchiveStatus> {
  const [archive] = await db()
    .select()
    .from(t.downloadArchives)
    .where(eq(t.downloadArchives.id, archiveId));
  if (!archive) throw notFound("That download");
  const gallery = await getGallery(archive.galleryId).catch(() => null);
  if (!gallery) throw notFound("That download");
  const grant = await findGrant(grantToken);
  const allowed =
    archive.scope === "order"
      ? grant?.galleryId === gallery.id
      : canDownload(actor, gallery, archive.quality);
  if (!allowed) throw notFound("That download");
  const parts = await db()
    .select({ photoIds: t.downloadArchiveParts.photoIds })
    .from(t.downloadArchiveParts)
    .where(eq(t.downloadArchiveParts.archiveId, archive.id));
  return archiveStatusFor(
    archive,
    gallery,
    parts.reduce((s, p) => s + p.photoIds.length, 0),
  );
}

async function archiveStatusFor(
  archive: typeof t.downloadArchives.$inferSelect,
  gallery: Gallery,
  photoCount: number,
): Promise<ArchiveStatus> {
  const parts = await db()
    .select()
    .from(t.downloadArchiveParts)
    .where(eq(t.downloadArchiveParts.archiveId, archive.id))
    .orderBy(asc(t.downloadArchiveParts.partNumber));
  const s = storage();
  const expiresAt = new Date(Date.now() + ORIGINAL_URL_TTL_MS);
  return {
    archiveId: archive.id,
    status: archive.status,
    totalBytes: archive.totalBytes,
    photoCount,
    parts: await Promise.all(
      parts.map(async (p) => ({
        partNumber: p.partNumber,
        status: p.status,
        bytes: p.bytes,
        url:
          p.status === "ready"
            ? await s.signedGetUrl(p.storageKey, {
                expiresAt,
                downloadName:
                  parts.length > 1
                    ? `${gallery.slug}-${archive.quality}-part-${p.partNumber}-of-${parts.length}.zip`
                    : `${gallery.slug}-${archive.quality}.zip`,
                cacheControl: "private, no-store",
              })
            : null,
      })),
    ),
  };
}

/** archive.part job: streams the photos of one part into a ZIP in the bucket. */
export async function buildArchivePart(archiveId: string, partNumber: number) {
  const [part] = await db()
    .select()
    .from(t.downloadArchiveParts)
    .where(
      and(
        eq(t.downloadArchiveParts.archiveId, archiveId),
        eq(t.downloadArchiveParts.partNumber, partNumber),
      ),
    );
  const [archive] = await db()
    .select()
    .from(t.downloadArchives)
    .where(eq(t.downloadArchives.id, archiveId));
  if (!part || !archive || part.status === "ready") return;
  const photos = await db().select().from(t.photos).where(inArray(t.photos.id, part.photoIds));
  const variants =
    archive.quality === "web"
      ? await db()
          .select()
          .from(t.photoVariants)
          .where(
            and(
              inArray(t.photoVariants.photoId, part.photoIds),
              eq(t.photoVariants.kind, "download"),
            ),
          )
      : [];
  const byId = new Map(photos.map((p) => [p.id, p]));
  const s = storage();
  const zip = new yazl.ZipFile();
  const used = new Set<string>();
  for (const photoId of part.photoIds) {
    const photo = byId.get(photoId);
    if (!photo || photo.deletedAt) continue;
    const key =
      archive.quality === "original"
        ? photo.originalKey
        : variants.find((v) => v.photoId === photoId)?.storageKey;
    if (!key) continue;
    const name = uniqueName(
      archive.quality === "original"
        ? photo.originalFilename
        : `${photo.originalFilename.replace(/\.[^.]+$/, "")}.jpg`,
      used,
    );
    // JPEGs don't compress further; STORE keeps CPU low and lets the job fit serverless limits.
    zip.addReadStreamLazy(
      name,
      { compress: false, mtime: photo.takenAt ?? photo.createdAt },
      (cb) => {
        s.getStream(key).then(
          (stream) => cb(null, stream),
          (err) => cb(err, undefined as never),
        );
      },
    );
  }
  zip.end();
  const out = new PassThrough();
  (zip.outputStream as Readable).on("error", (e) => out.destroy(e)).pipe(out);
  const bytes = await s.putStream(part.storageKey, out, {
    contentType: "application/zip",
    cacheControl: "private, no-store",
  });
  await db().transaction(async (tx) => {
    await tx
      .update(t.downloadArchiveParts)
      .set({ status: "ready", bytes })
      .where(
        and(
          eq(t.downloadArchiveParts.archiveId, archiveId),
          eq(t.downloadArchiveParts.partNumber, partNumber),
        ),
      );
    await tx.execute(
      sql`update ${t.downloadArchives} set status = 'ready' where id = ${archiveId} and not exists (select 1 from ${t.downloadArchiveParts} p where p.archive_id = ${archiveId} and p.status <> 'ready')`,
    );
  });
}

export async function markArchivePartFailed(archiveId: string, partNumber: number) {
  await db()
    .update(t.downloadArchiveParts)
    .set({ status: "failed" })
    .where(
      and(
        eq(t.downloadArchiveParts.archiveId, archiveId),
        eq(t.downloadArchiveParts.partNumber, partNumber),
      ),
    );
  await db()
    .update(t.downloadArchives)
    .set({ status: "failed" })
    .where(eq(t.downloadArchives.id, archiveId));
}

function uniqueName(name: string, used: Set<string>): string {
  const clean = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_") || "photo.jpg";
  let candidate = clean;
  for (let i = 2; used.has(candidate.toLowerCase()); i++)
    candidate = clean.replace(/(\.[^.]+)?$/, (ext) => `-${i}${ext}`);
  used.add(candidate.toLowerCase());
  return candidate;
}

export function downloadPolicyLabel(p: DownloadPolicy) {
  return p === "none" ? "No downloads" : p === "web" ? "Web size" : "Full resolution";
}
