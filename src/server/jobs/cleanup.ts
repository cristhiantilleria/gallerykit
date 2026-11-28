import "server-only";
import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { storage } from "@/integrations/storage";
import { db, t } from "../db";
import { cleanupRateLimits } from "../rate-limit";

const DAY = 24 * 3600 * 1000;

/** Hourly maintenance (MEDIA.md § Orphaned-file cleanup). Every step is bounded and idempotent. */
export async function runCleanup() {
  const s = storage();
  const now = Date.now();
  const report = { expiredUploads: 0, orphanMultipart: 0, purgedPhotos: 0, purgedArchives: 0 };

  // 1. Expire abandoned uploads and abort their multipart uploads.
  const expired = await db()
    .select()
    .from(t.uploads)
    .where(and(eq(t.uploads.status, "initiated"), lt(t.uploads.expiresAt, new Date())))
    .limit(500);
  for (const u of expired) {
    await s.abortMultipart(u.storageKey, u.multipartUploadId).catch(() => {});
    await db().update(t.uploads).set({ status: "expired" }).where(eq(t.uploads.id, u.id));
    report.expiredUploads++;
  }

  // 2. Multipart uploads in the bucket that no active upload row knows about.
  const pending = await s.listMultipartUploads("originals/");
  if (pending.length) {
    const active = new Set(
      (
        await db()
          .select({ id: t.uploads.multipartUploadId })
          .from(t.uploads)
          .where(eq(t.uploads.status, "initiated"))
      ).map((r) => r.id),
    );
    for (const m of pending) {
      if (!active.has(m.uploadId) && now - m.initiated.getTime() > 2 * DAY) {
        await s.abortMultipart(m.key, m.uploadId).catch(() => {});
        report.orphanMultipart++;
      }
    }
  }

  // 3. Permanently remove photos deleted more than 30 days ago (originals, variants, rows).
  const doomed = await db()
    .select({ id: t.photos.id, originalKey: t.photos.originalKey })
    .from(t.photos)
    .where(and(isNotNull(t.photos.deletedAt), lt(t.photos.deletedAt, new Date(now - 30 * DAY))))
    .limit(200);
  if (doomed.length) {
    const ids = doomed.map((p) => p.id);
    const variants = await db()
      .select({ key: t.photoVariants.storageKey })
      .from(t.photoVariants)
      .where(inArray(t.photoVariants.photoId, ids));
    await s.delete([...doomed.map((p) => p.originalKey), ...variants.map((v) => v.key)]);
    await db().delete(t.photos).where(inArray(t.photos.id, ids));
    report.purgedPhotos = ids.length;
  }

  // 4. Archives that expired or no longer match their gallery.
  await db().execute(
    sql`update ${t.downloadArchives} a set status = 'stale' from ${t.galleries} g where g.id = a.gallery_id and a.content_version < g.content_version and a.status <> 'stale'`,
  );
  const oldArchives = await db()
    .select({ id: t.downloadArchives.id })
    .from(t.downloadArchives)
    .where(
      sql`${t.downloadArchives.expiresAt} < now() or (${t.downloadArchives.status} = 'stale' and ${t.downloadArchives.createdAt} < now() - interval '1 day')`,
    )
    .limit(100);
  for (const a of oldArchives) {
    const parts = await db()
      .select({ key: t.downloadArchiveParts.storageKey })
      .from(t.downloadArchiveParts)
      .where(eq(t.downloadArchiveParts.archiveId, a.id));
    await s.delete(parts.map((p) => p.key));
    await db().delete(t.downloadArchives).where(eq(t.downloadArchives.id, a.id));
    report.purgedArchives++;
  }

  // 5. Housekeeping rows.
  await cleanupRateLimits();
  await db()
    .delete(t.adminSessions)
    .where(
      sql`${t.adminSessions.expiresAt} < now() - interval '7 days' or ${t.adminSessions.revokedAt} < now() - interval '7 days'`,
    );
  await db()
    .delete(t.visitorSessions)
    .where(sql`${t.visitorSessions.expiresAt} < now() - interval '7 days'`);
  await db()
    .delete(t.jobs)
    .where(
      sql`${t.jobs.status} = 'succeeded' and ${t.jobs.finishedAt} < now() - interval '30 days'`,
    );
  return report;
}
