import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import { z } from "zod";
import { audit } from "../audit";
import { db, t, type Executor } from "../db";
import { DOWNLOAD_POLICIES, GALLERY_STATUSES, GALLERY_VISIBILITIES } from "../db/schema";
import { invalid, notFound } from "../errors";
import { uuidv7 } from "../ids";
import { requeue } from "../jobs/queue";
import { previewUrls } from "../media/urls";
import { requireAdmin, type Actor } from "../policy";
import { assertNotDemo, getSettings } from "../settings";
import { THEME_IDS } from "@/shared/themes";
import { parse } from "../validation";

export type Gallery = typeof t.galleries.$inferSelect;
export type Photo = typeof t.photos.$inferSelect;

/* Queries --------------------------------------------------------------------------------- */

export async function listGalleries(actor: Actor) {
  requireAdmin(actor);
  const rows = await db()
    .select({
      gallery: t.galleries,
      photoCount: sql<number>`(select count(*)::int from ${t.photos} p where p.gallery_id = ${t.galleries}.${sql.identifier("id")} and p.deleted_at is null)`,
      readyCount: sql<number>`(select count(*)::int from ${t.photos} p where p.gallery_id = ${t.galleries}.${sql.identifier("id")} and p.deleted_at is null and p.status = 'ready')`,
      shareCount: sql<number>`(select count(*)::int from ${t.shareLinks} s where s.gallery_id = ${t.galleries}.${sql.identifier("id")} and s.revoked_at is null)`,
      clientCount: sql<number>`(select count(*)::int from ${t.proofingSessions} s where s.gallery_id = ${t.galleries}.${sql.identifier("id")} and s.revoked_at is null)`,
    })
    .from(t.galleries)
    .where(isNull(t.galleries.deletedAt))
    .orderBy(desc(t.galleries.updatedAt));
  const covers = await coverImages(
    rows.map((r) => r.gallery.coverPhotoId).filter((x): x is string => !!x),
  );
  return rows.map((r) => ({
    ...r,
    cover: r.gallery.coverPhotoId ? (covers.get(r.gallery.coverPhotoId) ?? null) : null,
  }));
}

export async function coverImages(photoIds: string[]) {
  if (!photoIds.length) return new Map<string, string>();
  const rows = await db()
    .select({
      id: t.photos.id,
      width: t.photos.width,
      height: t.photos.height,
      placeholder: t.photos.placeholder,
    })
    .from(t.photos)
    .where(inArray(t.photos.id, photoIds));
  const urls = await previewUrls(rows);
  return new Map([...urls].map(([id, img]) => [id, img.thumb]));
}

export async function getGallery(id: string, tx: Executor = db()): Promise<Gallery> {
  const [g] = await tx
    .select()
    .from(t.galleries)
    .where(and(eq(t.galleries.id, id), isNull(t.galleries.deletedAt)));
  if (!g) throw notFound("That gallery");
  return g;
}

export async function getGalleryBySlug(slug: string): Promise<Gallery | null> {
  const [g] = await db()
    .select()
    .from(t.galleries)
    .where(and(eq(t.galleries.slug, slug), isNull(t.galleries.deletedAt)));
  return g ?? null;
}

/** Everything the gallery editor needs: gallery, sections, every photo with status and image. */
export async function getGalleryForEditor(actor: Actor, id: string) {
  requireAdmin(actor);
  const gallery = await getGallery(id);
  const [sections, photos] = await Promise.all([
    db()
      .select()
      .from(t.gallerySections)
      .where(eq(t.gallerySections.galleryId, id))
      .orderBy(asc(t.gallerySections.position)),
    db()
      .select()
      .from(t.photos)
      .where(and(eq(t.photos.galleryId, id), isNull(t.photos.deletedAt)))
      .orderBy(asc(t.photos.position), asc(t.photos.createdAt)),
  ]);
  const restricted = photos.filter((p) => p.restricted).map((p) => p.id);
  const restrictions = restricted.length
    ? await db()
        .select()
        .from(t.photoRestrictions)
        .where(inArray(t.photoRestrictions.photoId, restricted))
    : [];
  // Thumbnails are signed for the first screens only; the editor requests more while scrolling,
  // so a gallery with thousands of photos still loads quickly (see editorThumbs).
  const images = await previewUrls(
    photos.filter((p) => p.status === "ready").slice(0, EDITOR_INITIAL_THUMBS),
  );
  return {
    gallery,
    sections,
    photos: photos.map((p) => ({
      id: p.id,
      sectionId: p.sectionId,
      status: p.status,
      hidden: p.hidden,
      restricted: p.restricted,
      restrictedTo: restrictions.filter((r) => r.photoId === p.id).map((r) => r.proofingSessionId),
      filename: p.originalFilename,
      altText: p.altText,
      caption: p.caption,
      error: p.processingError,
      width: p.width,
      height: p.height,
      thumb: images.get(p.id)?.thumb ?? null,
    })),
  };
}

const EDITOR_INITIAL_THUMBS = 200;

/** Signed thumbnail URLs for more photos in the editor (admin only). */
export async function editorThumbs(
  actor: Actor,
  galleryId: string,
  ids: string[],
): Promise<Record<string, string>> {
  requireAdmin(actor);
  const valid = parse(z.array(z.uuid()).max(400), ids);
  if (!valid.length) return {};
  const rows = await db()
    .select({
      id: t.photos.id,
      width: t.photos.width,
      height: t.photos.height,
      placeholder: t.photos.placeholder,
    })
    .from(t.photos)
    .where(
      and(
        eq(t.photos.galleryId, galleryId),
        inArray(t.photos.id, valid),
        eq(t.photos.status, "ready"),
      ),
    );
  const urls = await previewUrls(rows);
  return Object.fromEntries([...urls].map(([id, img]) => [id, img.thumb]));
}

/* Mutations ------------------------------------------------------------------------------- */

export function slugify(input: string): string {
  const s = input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return s || "gallery";
}

async function uniqueSlug(base: string, excludeId?: string) {
  const root = slugify(base);
  const taken = new Set(
    (
      await db()
        .select({ slug: t.galleries.slug, id: t.galleries.id })
        .from(t.galleries)
        .where(sql`${t.galleries.slug} = ${root} or ${t.galleries.slug} like ${root + "-%"}`)
    )
      .filter((r) => r.id !== excludeId)
      .map((r) => r.slug),
  );
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) if (!taken.has(`${root}-${i}`)) return `${root}-${i}`;
}

export const createGalleryInput = z.object({
  title: z.string().trim().min(1, "Give the gallery a name.").max(160),
  eventDate: z.string().trim().max(40).optional(),
});

export async function createGallery(actor: Actor, raw: z.input<typeof createGalleryInput>) {
  requireAdmin(actor);
  assertNotDemo();
  const input = parse(createGalleryInput, raw);
  const settings = await getSettings();
  const id = uuidv7();
  await db()
    .insert(t.galleries)
    .values({
      id,
      slug: await uniqueSlug(input.title),
      title: input.title,
      eventDate: input.eventDate || null,
      theme: settings.defaultTheme,
      downloadPolicy: settings.defaultDownloadPolicy,
    });
  await audit(actor, "gallery.created", { kind: "gallery", id });
  return getGallery(id);
}

export const updateGalleryInput = z.object({
  title: z.string().trim().min(1, "Give the gallery a name.").max(160).optional(),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers and dashes.")
    .optional(),
  subtitle: z.string().trim().max(200).nullable().optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  eventDate: z.string().trim().max(40).nullable().optional(),
  status: z.enum(GALLERY_STATUSES).optional(),
  visibility: z.enum(GALLERY_VISIBILITIES).optional(),
  theme: z.enum(THEME_IDS).optional(),
  themeOptions: z.record(z.string(), z.string().max(40)).optional(),
  downloadPolicy: z.enum(DOWNLOAD_POLICIES).optional(),
  watermark: z.boolean().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
  coverPhotoId: z.uuid().nullable().optional(),
});

export async function updateGallery(
  actor: Actor,
  id: string,
  raw: z.input<typeof updateGalleryInput>,
) {
  requireAdmin(actor);
  assertNotDemo();
  const input = parse(updateGalleryInput, raw);
  await getGallery(id);
  if (input.slug) {
    const free = await uniqueSlug(input.slug, id);
    if (free !== input.slug)
      throw invalid("That web address is already used by another gallery.", {
        slug: "Already in use",
      });
  }
  if (input.coverPhotoId) {
    const [p] = await db()
      .select({ id: t.photos.id })
      .from(t.photos)
      .where(
        and(
          eq(t.photos.id, input.coverPhotoId),
          eq(t.photos.galleryId, id),
          eq(t.photos.status, "ready"),
        ),
      );
    if (!p) throw invalid("That photo can't be used as the cover.");
  }
  const archiveRelevant = input.downloadPolicy !== undefined;
  await db()
    .update(t.galleries)
    .set({
      ...input,
      updatedAt: new Date(),
      ...(archiveRelevant ? { contentVersion: sql`${t.galleries.contentVersion} + 1` } : {}),
    })
    .where(eq(t.galleries.id, id));
  if (input.watermark)
    await requeue("gallery.watermark", { galleryId: id }, `gallery:${id}:watermark`);
  await audit(actor, "gallery.updated", { kind: "gallery", id }, { fields: Object.keys(input) });
  return getGallery(id);
}

export async function deleteGallery(actor: Actor, id: string) {
  requireAdmin(actor);
  assertNotDemo();
  await getGallery(id);
  await db().transaction(async (tx) => {
    await tx
      .update(t.galleries)
      .set({
        deletedAt: new Date(),
        slug: sql`${t.galleries.slug} || '-deleted-' || substr(${t.galleries.id}::text, 1, 8)`,
      })
      .where(eq(t.galleries.id, id));
    await tx
      .update(t.photos)
      .set({ deletedAt: new Date() })
      .where(and(eq(t.photos.galleryId, id), isNull(t.photos.deletedAt)));
    await tx
      .update(t.shareLinks)
      .set({ revokedAt: new Date() })
      .where(and(eq(t.shareLinks.galleryId, id), isNull(t.shareLinks.revokedAt)));
    await tx
      .update(t.proofingSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(t.proofingSessions.galleryId, id), isNull(t.proofingSessions.revokedAt)));
    await tx
      .update(t.visitorSessions)
      .set({ revokedAt: new Date() })
      .where(eq(t.visitorSessions.galleryId, id));
  });
  await audit(actor, "gallery.deleted", { kind: "gallery", id });
}

async function bumpContent(galleryId: string, tx: Executor = db()) {
  await tx
    .update(t.galleries)
    .set({ contentVersion: sql`${t.galleries.contentVersion} + 1`, updatedAt: new Date() })
    .where(eq(t.galleries.id, galleryId));
}

async function photosInGallery(galleryId: string, photoIds: string[]) {
  if (!photoIds.length) return [];
  const rows = await db()
    .select()
    .from(t.photos)
    .where(
      and(
        eq(t.photos.galleryId, galleryId),
        inArray(t.photos.id, photoIds),
        isNull(t.photos.deletedAt),
      ),
    );
  if (rows.length !== new Set(photoIds).size) throw notFound("One of those photos");
  return rows;
}

const photoIds = z.array(z.uuid()).min(1).max(5000);

export const updatePhotoInput = z.object({
  altText: z.string().trim().max(500).nullable().optional(),
  caption: z.string().trim().max(1000).nullable().optional(),
});

export async function updatePhoto(
  actor: Actor,
  galleryId: string,
  photoId: string,
  raw: z.input<typeof updatePhotoInput>,
) {
  requireAdmin(actor);
  assertNotDemo();
  const input = parse(updatePhotoInput, raw);
  await photosInGallery(galleryId, [photoId]);
  await db()
    .update(t.photos)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(t.photos.id, photoId));
}

export async function setPhotosHidden(
  actor: Actor,
  galleryId: string,
  ids: string[],
  hidden: boolean,
) {
  requireAdmin(actor);
  assertNotDemo();
  const valid = parse(photoIds, ids);
  await photosInGallery(galleryId, valid);
  await db().transaction(async (tx) => {
    await tx
      .update(t.photos)
      .set({ hidden, updatedAt: new Date() })
      .where(inArray(t.photos.id, valid));
    await bumpContent(galleryId, tx);
  });
  await audit(
    actor,
    hidden ? "photos.hidden" : "photos.shown",
    { kind: "gallery", id: galleryId },
    { count: valid.length },
  );
}

export async function deletePhotos(actor: Actor, galleryId: string, ids: string[]) {
  requireAdmin(actor);
  assertNotDemo();
  const valid = parse(photoIds, ids);
  await photosInGallery(galleryId, valid);
  await db().transaction(async (tx) => {
    await tx.update(t.photos).set({ deletedAt: new Date() }).where(inArray(t.photos.id, valid));
    await tx
      .update(t.galleries)
      .set({ coverPhotoId: null })
      .where(and(eq(t.galleries.id, galleryId), inArray(t.galleries.coverPhotoId, valid)));
    await bumpContent(galleryId, tx);
  });
  await audit(actor, "photos.deleted", { kind: "gallery", id: galleryId }, { count: valid.length });
}

/** Moves one photo between two neighbours (fractional index — no renumbering of thousands). */
export async function movePhoto(
  actor: Actor,
  galleryId: string,
  photoId: string,
  afterId: string | null,
  beforeId: string | null,
) {
  requireAdmin(actor);
  assertNotDemo();
  const rows = await photosInGallery(galleryId, [
    photoId,
    ...(afterId ? [afterId] : []),
    ...(beforeId ? [beforeId] : []),
  ]);
  const pos = (id: string | null) => (id ? rows.find((r) => r.id === id)!.position : null);
  let a = pos(afterId);
  let b = pos(beforeId);
  if (a && b && a >= b) [a, b] = [b, a];
  if (a && b && a === b) b = null;
  const position = generateKeyBetween(a, b);
  await db()
    .update(t.photos)
    .set({ position, updatedAt: new Date() })
    .where(eq(t.photos.id, photoId));
}

export async function retryPhoto(actor: Actor, galleryId: string, photoId: string) {
  requireAdmin(actor);
  const [p] = await photosInGallery(galleryId, [photoId]);
  if (p!.status === "ready") return;
  await db()
    .update(t.photos)
    .set({ status: "pending", processingError: null })
    .where(eq(t.photos.id, photoId));
  await requeue("photo.process", { photoId }, `photo:${photoId}:process`);
}

/** Restrict photos to specific clients, or clear the restriction (null). */
export async function setPhotoRestriction(
  actor: Actor,
  galleryId: string,
  ids: string[],
  proofingSessionIds: string[] | null,
) {
  requireAdmin(actor);
  assertNotDemo();
  const valid = parse(photoIds, ids);
  await photosInGallery(galleryId, valid);
  if (proofingSessionIds?.length) {
    const sessions = await db()
      .select({ id: t.proofingSessions.id })
      .from(t.proofingSessions)
      .where(
        and(
          eq(t.proofingSessions.galleryId, galleryId),
          inArray(t.proofingSessions.id, proofingSessionIds),
        ),
      );
    if (sessions.length !== proofingSessionIds.length) throw notFound("That client");
  }
  await db().transaction(async (tx) => {
    await tx.delete(t.photoRestrictions).where(inArray(t.photoRestrictions.photoId, valid));
    const restricted = Boolean(proofingSessionIds?.length);
    await tx
      .update(t.photos)
      .set({ restricted, updatedAt: new Date() })
      .where(inArray(t.photos.id, valid));
    if (restricted) {
      await tx
        .insert(t.photoRestrictions)
        .values(
          valid.flatMap((photoId) =>
            proofingSessionIds!.map((proofingSessionId) => ({ photoId, proofingSessionId })),
          ),
        );
    }
    await bumpContent(galleryId, tx);
  });
  await audit(
    actor,
    "photos.restriction_changed",
    { kind: "gallery", id: galleryId },
    { count: valid.length },
  );
}

/* Sections -------------------------------------------------------------------------------- */

export async function createSection(actor: Actor, galleryId: string, title: string) {
  requireAdmin(actor);
  assertNotDemo();
  const clean = parse(z.string().trim().min(1, "Name the section.").max(120), title);
  await getGallery(galleryId);
  const [last] = await db()
    .select({ position: t.gallerySections.position })
    .from(t.gallerySections)
    .where(eq(t.gallerySections.galleryId, galleryId))
    .orderBy(desc(t.gallerySections.position))
    .limit(1);
  const id = uuidv7();
  await db()
    .insert(t.gallerySections)
    .values({
      id,
      galleryId,
      title: clean,
      position: generateKeyBetween(last?.position ?? null, null),
    });
  return id;
}

export async function renameSection(
  actor: Actor,
  galleryId: string,
  sectionId: string,
  title: string,
) {
  requireAdmin(actor);
  assertNotDemo();
  const clean = parse(z.string().trim().min(1, "Name the section.").max(120), title);
  await db()
    .update(t.gallerySections)
    .set({ title: clean })
    .where(and(eq(t.gallerySections.id, sectionId), eq(t.gallerySections.galleryId, galleryId)));
}

export async function deleteSection(actor: Actor, galleryId: string, sectionId: string) {
  requireAdmin(actor);
  assertNotDemo();
  await db()
    .delete(t.gallerySections)
    .where(and(eq(t.gallerySections.id, sectionId), eq(t.gallerySections.galleryId, galleryId)));
}

export async function movePhotosToSection(
  actor: Actor,
  galleryId: string,
  ids: string[],
  sectionId: string | null,
) {
  requireAdmin(actor);
  assertNotDemo();
  const valid = parse(photoIds, ids);
  await photosInGallery(galleryId, valid);
  if (sectionId) {
    const [s] = await db()
      .select()
      .from(t.gallerySections)
      .where(and(eq(t.gallerySections.id, sectionId), eq(t.gallerySections.galleryId, galleryId)));
    if (!s) throw notFound("That section");
  }
  await db()
    .update(t.photos)
    .set({ sectionId, updatedAt: new Date() })
    .where(inArray(t.photos.id, valid));
}

export async function galleryCounts(galleryId: string) {
  const [row] = await db()
    .select({ total: count() })
    .from(t.photos)
    .where(and(eq(t.photos.galleryId, galleryId), isNull(t.photos.deletedAt)));
  return row?.total ?? 0;
}

/**
 * gallery.watermark job: queue watermarking for every ready photo of a gallery that has it on.
 * Re-running is safe; each photo job is keyed and re-queued only once finished.
 */
export async function watermarkGallery(galleryId: string) {
  const [g] = await db()
    .select({ watermark: t.galleries.watermark })
    .from(t.galleries)
    .where(eq(t.galleries.id, galleryId));
  if (!g?.watermark) return;
  const ready = await db()
    .select({ id: t.photos.id })
    .from(t.photos)
    .where(
      and(
        eq(t.photos.galleryId, galleryId),
        eq(t.photos.status, "ready"),
        isNull(t.photos.deletedAt),
      ),
    );
  for (const p of ready)
    await requeue("photo.watermark", { photoId: p.id }, `photo:${p.id}:watermark`);
}

/** Watermarking progress for the editor: ready photos still missing watermarked previews. */
export async function watermarkPending(galleryId: string): Promise<number> {
  const [row] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(t.photos)
    .where(
      and(
        eq(t.photos.galleryId, galleryId),
        eq(t.photos.status, "ready"),
        isNull(t.photos.deletedAt),
        sql`not exists (select 1 from ${t.photoVariants} v where v.photo_id = ${t.photos.id} and v.kind = 'wm_w1600')`,
      ),
    );
  return row?.n ?? 0;
}
