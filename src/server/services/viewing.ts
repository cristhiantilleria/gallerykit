import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../audit";
import { db, t } from "../db";
import { env } from "../env";
import { AppError, notFound } from "../errors";
import { uuidv7 } from "../ids";
import { enqueue } from "../jobs/queue";
import { previewUrls } from "../media/urls";
import {
  assertCanViewGallery,
  canChangeSelections,
  canComment,
  canViewGallery,
  canViewPhoto,
  downloadAllowance,
  proofingGrant,
  requireAdmin,
  visiblePhotosWhere,
  type Actor,
} from "../policy";
import { LIMITS, rateLimit } from "../rate-limit";
import { getSettings, isModuleEnabled } from "../settings";
import { parse } from "../validation";
import { getGallery, getGalleryBySlug, type Gallery } from "./galleries";

/* Client-facing gallery ------------------------------------------------------------------- */

export type GalleryView = Awaited<ReturnType<typeof viewGallery>>;

/** Everything a client-facing gallery page renders, filtered by policy. */
export async function viewGallery(actor: Actor, slug: string) {
  const gallery = await getGalleryBySlug(slug);
  if (!gallery) throw notFound("That gallery");
  assertCanViewGallery(actor, gallery);
  const [sections, photos, settings] = await Promise.all([
    db()
      .select({ id: t.gallerySections.id, title: t.gallerySections.title })
      .from(t.gallerySections)
      .where(eq(t.gallerySections.galleryId, gallery.id))
      .orderBy(asc(t.gallerySections.position)),
    db()
      .select({
        id: t.photos.id,
        sectionId: t.photos.sectionId,
        width: t.photos.width,
        height: t.photos.height,
        placeholder: t.photos.placeholder,
        altText: t.photos.altText,
        caption: t.photos.caption,
      })
      .from(t.photos)
      .where(
        and(
          visiblePhotosWhere(actor, gallery.id),
          actor.kind === "admin"
            ? and(
                eq(t.photos.status, "ready"),
                eq(t.photos.hidden, false),
                eq(t.photos.restricted, false),
              )
            : undefined,
        ),
      )
      .orderBy(asc(t.photos.position), asc(t.photos.createdAt)),
    getSettings(),
  ]);
  // Sign URLs only for the first screenfuls; the client asks for more as the visitor scrolls,
  // which keeps the HTML small for galleries with thousands of photos.
  const images = await previewUrls(photos.slice(0, INITIAL_IMAGES), {
    watermark: gallery.watermark,
  });
  const grant = proofingGrant(actor);
  const favorites = grant
    ? (
        await db()
          .select({ photoId: t.selections.photoId })
          .from(t.selections)
          .where(eq(t.selections.proofingSessionId, grant.proofingSessionId))
      ).map((r) => r.photoId)
    : [];
  const commerce = await isModuleEnabled("commerce");
  const products = commerce
    ? await db()
        .select({
          id: t.products.id,
          name: t.products.name,
          kind: t.products.kind,
          quality: t.products.quality,
          priceMinor: t.products.priceMinor,
          currency: t.products.currency,
        })
        .from(t.products)
        .where(
          and(
            eq(t.products.active, true),
            or(isNull(t.products.galleryId), eq(t.products.galleryId, gallery.id)),
          ),
        )
    : [];
  return {
    gallery: {
      id: gallery.id,
      slug: gallery.slug,
      title: gallery.title,
      subtitle: gallery.subtitle,
      description: gallery.description,
      eventDate: gallery.eventDate,
      theme: gallery.theme,
      themeOptions: gallery.themeOptions,
      coverPhotoId: gallery.coverPhotoId,
    },
    sections,
    // Kept minimal: galleries can hold thousands of photos. The client derives fallback alt text.
    photos: photos
      .filter((p) => p.width && p.height)
      .map((p) => ({
        id: p.id,
        sectionId: p.sectionId,
        alt: p.altText,
        caption: p.caption,
        width: p.width!,
        height: p.height!,
        image: images.get(p.id) ?? null,
      })),
    favorites,
    proofing: grant
      ? {
          clientName: grant.clientName,
          selectionLimit: grant.selectionLimit,
          status: grant.status,
          canFavorite: canChangeSelections(actor, gallery),
          canComment: canComment(actor, gallery),
        }
      : null,
    downloads: downloadAllowance(actor, gallery),
    products: products.filter((p) => p.currency === settings.currency),
    studio: {
      name: settings.studioName,
      websiteUrl: settings.websiteUrl,
      websiteLabel: settings.websiteLinkLabel,
      logoAssetId: settings.logoAssetId,
      showCredit: settings.showCredit,
      brand: settings.brandTokens,
    },
  };
}

const INITIAL_IMAGES = 120;

/** Signed preview URLs for more photos of a gallery the actor may view (infinite scroll). */
export async function moreImages(actor: Actor, galleryId: string, ids: string[]) {
  const valid = parse(z.array(z.uuid()).max(300), ids);
  const gallery = await getGallery(galleryId).catch(() => null);
  if (!gallery || !canViewGallery(actor, gallery) || !valid.length) return {};
  const rows = await db()
    .select({
      id: t.photos.id,
      width: t.photos.width,
      height: t.photos.height,
      placeholder: t.photos.placeholder,
    })
    .from(t.photos)
    .where(and(visiblePhotosWhere(actor, gallery.id), inArray(t.photos.id, valid)));
  return Object.fromEntries(await previewUrls(rows, { watermark: gallery.watermark }));
}

/* Proofing: favorites, comments, submit --------------------------------------------------- */

async function galleryFor(actor: Actor) {
  if (actor.kind !== "visitor")
    throw new AppError("forbidden", "Open your gallery link to pick favorites.");
  const gallery = await getGallery(actor.galleryId).catch(() => null);
  if (!gallery || !canViewGallery(actor, gallery)) throw notFound("That gallery");
  return gallery;
}

async function assertPhotoVisible(actor: Actor, gallery: Gallery, photoId: string) {
  const [p] = await db()
    .select()
    .from(t.photos)
    .where(and(eq(t.photos.id, parse(z.uuid(), photoId)), eq(t.photos.galleryId, gallery.id)));
  if (!p) throw notFound("That photo");
  const restrictedTo = p.restricted
    ? (
        await db().select().from(t.photoRestrictions).where(eq(t.photoRestrictions.photoId, p.id))
      ).map((r) => r.proofingSessionId)
    : [];
  if (!canViewPhoto(actor, gallery, p, restrictedTo)) throw notFound("That photo");
  return p;
}

export async function setFavorite(actor: Actor, photoId: string, favorite: boolean) {
  const gallery = await galleryFor(actor);
  await rateLimit(
    `visitor:${actor.kind === "visitor" ? actor.sessionId : ""}`,
    LIMITS.visitorWrite,
  );
  if (!canChangeSelections(actor, gallery))
    throw new AppError(
      "forbidden",
      "Your picks have been sent, so they can't be changed. Ask your photographer to reopen them.",
    );
  const grant = proofingGrant(actor)!;
  await assertPhotoVisible(actor, gallery, photoId);
  if (!favorite) {
    await db()
      .delete(t.selections)
      .where(
        and(
          eq(t.selections.proofingSessionId, grant.proofingSessionId),
          eq(t.selections.photoId, photoId),
        ),
      );
  } else {
    await db().transaction(async (tx) => {
      if (grant.selectionLimit) {
        await tx.execute(sqlLockProofing(grant.proofingSessionId));
        const [c] = await tx
          .select({ n: count() })
          .from(t.selections)
          .where(eq(t.selections.proofingSessionId, grant.proofingSessionId));
        if ((c?.n ?? 0) >= grant.selectionLimit)
          throw new AppError(
            "conflict",
            `You've picked ${grant.selectionLimit}, which is the limit. Remove one to choose another.`,
          );
      }
      await tx
        .insert(t.selections)
        .values({ proofingSessionId: grant.proofingSessionId, photoId })
        .onConflictDoNothing();
    });
  }
  const [c] = await db()
    .select({ n: count() })
    .from(t.selections)
    .where(eq(t.selections.proofingSessionId, grant.proofingSessionId));
  return { count: c?.n ?? 0 };
}

const sqlLockProofing = (id: string) =>
  sql`select id from ${t.proofingSessions} where id = ${id} for update`;

export async function listComments(actor: Actor, photoId: string) {
  const gallery = await galleryFor(actor);
  const grant = proofingGrant(actor);
  if (!grant) return [];
  await assertPhotoVisible(actor, gallery, photoId);
  return db()
    .select({
      id: t.comments.id,
      author: t.comments.author,
      body: t.comments.body,
      createdAt: t.comments.createdAt,
    })
    .from(t.comments)
    .where(
      and(
        eq(t.comments.proofingSessionId, grant.proofingSessionId),
        eq(t.comments.photoId, photoId),
        isNull(t.comments.deletedAt),
      ),
    )
    .orderBy(asc(t.comments.createdAt));
}

export async function addComment(actor: Actor, photoId: string, body: string) {
  const gallery = await galleryFor(actor);
  await rateLimit(
    `visitor:${actor.kind === "visitor" ? actor.sessionId : ""}`,
    LIMITS.visitorWrite,
  );
  if (!canComment(actor, gallery))
    throw new AppError("forbidden", "Comments are turned off for this gallery.");
  const text = parse(z.string().trim().min(1, "Write a comment first.").max(2000), body);
  await assertPhotoVisible(actor, gallery, photoId);
  const grant = proofingGrant(actor)!;
  const id = uuidv7();
  await db().insert(t.comments).values({
    id,
    proofingSessionId: grant.proofingSessionId,
    photoId,
    author: "client",
    body: text,
  });
  return { id };
}

export async function submitSelections(actor: Actor) {
  const gallery = await galleryFor(actor);
  if (!canChangeSelections(actor, gallery))
    throw new AppError("conflict", "Your picks were already sent.");
  const grant = proofingGrant(actor)!;
  const [c] = await db()
    .select({ n: count() })
    .from(t.selections)
    .where(eq(t.selections.proofingSessionId, grant.proofingSessionId));
  if (!c?.n) throw new AppError("validation", "Pick at least one photo first.");
  await db()
    .update(t.proofingSessions)
    .set({ status: "submitted", submittedAt: new Date() })
    .where(eq(t.proofingSessions.id, grant.proofingSessionId));
  const settings = await getSettings();
  if (settings.contactEmail) {
    await enqueue("email.send", {
      template: "selections_submitted",
      to: settings.contactEmail,
      data: {
        clientName: grant.clientName,
        galleryTitle: gallery.title,
        count: c.n,
        url: `${env().APP_URL}/admin/galleries/${gallery.id}?client=${grant.proofingSessionId}`,
      },
    });
  }
  await audit(
    actor,
    "proofing.submitted",
    { kind: "proofing_session", id: grant.proofingSessionId },
    { count: c.n },
  );
  return { count: c.n };
}

/* Admin view of clients ------------------------------------------------------------------- */

export async function listClients(actor: Actor) {
  requireAdmin(actor);
  return db()
    .select({
      id: t.proofingSessions.id,
      clientName: t.proofingSessions.clientName,
      clientEmail: t.proofingSessions.clientEmail,
      status: t.proofingSessions.status,
      submittedAt: t.proofingSessions.submittedAt,
      lastUsedAt: t.proofingSessions.lastUsedAt,
      selectionLimit: t.proofingSessions.selectionLimit,
      galleryId: t.galleries.id,
      galleryTitle: t.galleries.title,
      picks: sql<number>`(select count(*)::int from ${t.selections} s where s.proofing_session_id = ${t.proofingSessions}.${sql.identifier("id")})`,
      comments: sql<number>`(select count(*)::int from ${t.comments} c where c.proofing_session_id = ${t.proofingSessions}.${sql.identifier("id")} and c.deleted_at is null)`,
    })
    .from(t.proofingSessions)
    .innerJoin(t.galleries, eq(t.galleries.id, t.proofingSessions.galleryId))
    .where(and(isNull(t.proofingSessions.revokedAt), isNull(t.galleries.deletedAt)))
    .orderBy(desc(t.proofingSessions.lastUsedAt), desc(t.proofingSessions.createdAt));
}

export async function clientSelections(actor: Actor, galleryId: string, proofingSessionId: string) {
  requireAdmin(actor);
  const [session] = await db()
    .select()
    .from(t.proofingSessions)
    .where(
      and(
        eq(t.proofingSessions.id, proofingSessionId),
        eq(t.proofingSessions.galleryId, galleryId),
      ),
    );
  if (!session) throw notFound("That client");
  const picked = await db()
    .select({
      id: t.photos.id,
      filename: t.photos.originalFilename,
      width: t.photos.width,
      height: t.photos.height,
      placeholder: t.photos.placeholder,
    })
    .from(t.selections)
    .innerJoin(t.photos, eq(t.photos.id, t.selections.photoId))
    .where(and(eq(t.selections.proofingSessionId, proofingSessionId), isNull(t.photos.deletedAt)))
    .orderBy(asc(t.photos.position));
  const commentRows = await db()
    .select({
      photoId: t.comments.photoId,
      body: t.comments.body,
      author: t.comments.author,
      createdAt: t.comments.createdAt,
    })
    .from(t.comments)
    .where(and(eq(t.comments.proofingSessionId, proofingSessionId), isNull(t.comments.deletedAt)))
    .orderBy(asc(t.comments.createdAt));
  // Conversations cover every photo the client commented on, picked or not.
  const commentedIds = [...new Set(commentRows.map((c) => c.photoId))];
  const commented = commentedIds.length
    ? await db()
        .select({
          id: t.photos.id,
          filename: t.photos.originalFilename,
          width: t.photos.width,
          height: t.photos.height,
          placeholder: t.photos.placeholder,
        })
        .from(t.photos)
        .where(and(inArray(t.photos.id, commentedIds), isNull(t.photos.deletedAt)))
        .orderBy(asc(t.photos.position))
    : [];
  const images = await previewUrls([
    ...picked,
    ...commented.filter((c) => !picked.some((p) => p.id === c.id)),
  ]);
  return {
    session: {
      id: session.id,
      clientName: session.clientName,
      status: session.status,
      submittedAt: session.submittedAt,
      selectionLimit: session.selectionLimit,
    },
    photos: picked.map((p) => ({
      id: p.id,
      filename: p.filename,
      thumb: images.get(p.id)?.thumb ?? null,
      comments: commentRows.filter((c) => c.photoId === p.id),
    })),
    conversations: commented.map((p) => ({
      photoId: p.id,
      filename: p.filename,
      thumb: images.get(p.id)?.thumb ?? null,
      picked: picked.some((x) => x.id === p.id),
      comments: commentRows.filter((c) => c.photoId === p.id),
    })),
    /** Filenames without extensions, comma-separated: paste into Lightroom's filter to find the picks. */
    lightroomFilter: picked.map((p) => p.filename.replace(/\.[^.]+$/, "")).join(", "),
  };
}

/** The photographer answers a client's comment thread on one photo. */
export async function replyToClient(
  actor: Actor,
  galleryId: string,
  proofingSessionId: string,
  photoId: string,
  body: string,
) {
  requireAdmin(actor);
  const text = parse(z.string().trim().min(1, "Write a reply first.").max(2000), body);
  const [session] = await db()
    .select({ id: t.proofingSessions.id })
    .from(t.proofingSessions)
    .where(
      and(
        eq(t.proofingSessions.id, proofingSessionId),
        eq(t.proofingSessions.galleryId, galleryId),
      ),
    );
  const [photo] = await db()
    .select({ id: t.photos.id })
    .from(t.photos)
    .where(and(eq(t.photos.id, photoId), eq(t.photos.galleryId, galleryId)));
  if (!session || !photo) throw notFound("That conversation");
  const id = uuidv7();
  await db().insert(t.comments).values({
    id,
    proofingSessionId,
    photoId,
    author: "admin",
    adminUserId: actor.userId,
    body: text,
  });
  await audit(actor, "comment.replied", { kind: "proofing_session", id: proofingSessionId });
  return { id };
}

export async function photosByIds(galleryId: string, ids: string[]) {
  if (!ids.length) return [];
  return db()
    .select()
    .from(t.photos)
    .where(
      and(eq(t.photos.galleryId, galleryId), inArray(t.photos.id, ids), isNull(t.photos.deletedAt)),
    );
}
