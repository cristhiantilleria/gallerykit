import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import exifr from "exifr";
import sharp, { type Metadata, type Sharp } from "sharp";
import { keys, storage } from "@/integrations/storage";
import { db, t } from "../db";
import type { ExifPublic, VariantKind } from "../db/schema";
import { uuidv7 } from "../ids";
import { sniffImageFormat } from "./sniff";

/** Long-edge sizes (MEDIA.md). Never upscaled. */
export const VARIANTS: { kind: VariantKind; size: number; format: "webp" | "jpeg" }[] = [
  { kind: "thumb", size: 480, format: "webp" },
  { kind: "w1024", size: 1024, format: "webp" },
  { kind: "w1600", size: 1600, format: "webp" },
  { kind: "w2400", size: 2400, format: "webp" },
  { kind: "social", size: 1200, format: "jpeg" },
  // "Web size" download: a JPEG anyone can open, at a resolution fit for screens and social.
  { kind: "download", size: 2048, format: "jpeg" },
];

const MAX_INPUT_PIXELS = 200_000_000;
const IMMUTABLE = "private, max-age=31536000, immutable";

sharp.cache(false);
sharp.concurrency(1);

/**
 * photo.process job (MEDIA.md § Processing pipeline). Idempotent: deterministic keys and
 * upserted variant rows make re-runs safe after a crash.
 */
export async function processPhoto(photoId: string): Promise<"ready" | "rejected" | "skipped"> {
  const [photo] = await db()
    .select()
    .from(t.photos)
    .where(and(eq(t.photos.id, photoId), isNull(t.photos.deletedAt)));
  if (!photo) return "skipped";
  if (photo.status === "ready" || photo.status === "rejected") return "skipped";
  await db()
    .update(t.photos)
    .set({ status: "processing", updatedAt: new Date() })
    .where(eq(t.photos.id, photoId));

  const s = storage();
  const head = await s.getRange(photo.originalKey, 0, 65_535);
  const format = sniffImageFormat(head);
  if (!format) return reject(photoId, "This file isn't a JPEG, PNG, TIFF or WebP image.");

  const original = await s.getBuffer(photo.originalKey);
  let pipeline: Sharp;
  let meta: Metadata;
  try {
    pipeline = sharp(original, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: "error",
      sequentialRead: true,
    });
    meta = await pipeline.metadata();
  } catch (err) {
    return reject(photoId, describeSharpError(err));
  }
  if (!meta.width || !meta.height) return reject(photoId, "The image has no readable dimensions.");

  // Width/height after applying EXIF orientation.
  const rotated = (meta.orientation ?? 1) >= 5;
  const width = rotated ? meta.height : meta.width;
  const height = rotated ? meta.width : meta.height;

  // Rotate per EXIF, convert to sRGB from the embedded ICC profile, embed compact sRGB.
  // sharp strips EXIF/XMP/IPTC (including GPS) from outputs by default.
  const base = pipeline.rotate().toColorspace("srgb");

  const variantRows: (typeof t.photoVariants.$inferInsert)[] = [];
  try {
    for (const v of VARIANTS) {
      const resized = base
        .clone()
        .resize({ width: v.size, height: v.size, fit: "inside", withoutEnlargement: true })
        .withIccProfile("srgb");
      const out =
        v.format === "webp"
          ? resized.webp({ quality: 80, effort: 4 })
          : resized.jpeg({ quality: 82, mozjpeg: true });
      const { data, info } = await out.toBuffer({ resolveWithObject: true });
      const key = keys.variant(photoId, v.kind, v.format);
      await s.put(key, data, {
        contentType: v.format === "webp" ? "image/webp" : "image/jpeg",
        cacheControl: IMMUTABLE,
      });
      variantRows.push({
        id: uuidv7(),
        photoId,
        kind: v.kind,
        format: v.format,
        width: info.width,
        height: info.height,
        bytes: info.size,
        storageKey: key,
      });
    }
  } catch (err) {
    if (isSharpInputError(err)) return reject(photoId, describeSharpError(err));
    throw err;
  }

  const tiny = await base
    .clone()
    .resize(24, 24, { fit: "inside" })
    .blur(1)
    .webp({ quality: 40 })
    .toBuffer();
  const exif = await readPublicExif(original);

  await db().transaction(async (tx) => {
    for (const row of variantRows) {
      await tx
        .insert(t.photoVariants)
        .values(row)
        .onConflictDoUpdate({
          target: [t.photoVariants.photoId, t.photoVariants.kind, t.photoVariants.format],
          set: {
            width: row.width,
            height: row.height,
            bytes: row.bytes,
            storageKey: row.storageKey,
          },
        });
    }
    await tx
      .update(t.photos)
      .set({
        status: "ready",
        detectedFormat: format,
        width,
        height,
        placeholder: `data:image/webp;base64,${tiny.toString("base64")}`,
        exifPublic: exif.public,
        takenAt: exif.takenAt,
        processingError: null,
        updatedAt: new Date(),
      })
      .where(eq(t.photos.id, photoId));
    await tx
      .update(t.galleries)
      .set({
        contentVersion: sql`${t.galleries.contentVersion} + 1`,
        coverPhotoId: sql`coalesce(${t.galleries.coverPhotoId}, ${photoId}::uuid)`,
        updatedAt: new Date(),
      })
      .where(eq(t.galleries.id, photo.galleryId));
  });
  return "ready";
}

async function reject(photoId: string, reason: string): Promise<"rejected"> {
  await db()
    .update(t.photos)
    .set({ status: "rejected", processingError: reason, updatedAt: new Date() })
    .where(eq(t.photos.id, photoId));
  return "rejected";
}

/** Called by the runner when a photo.process job is dead-lettered after transient failures. */
export async function markPhotoFailed(photoId: string, reason: string) {
  await db()
    .update(t.photos)
    .set({ status: "failed", processingError: reason.slice(0, 500), updatedAt: new Date() })
    .where(and(eq(t.photos.id, photoId), sql`${t.photos.status} <> 'ready'`));
}

function isSharpInputError(err: unknown) {
  const m = err instanceof Error ? err.message : "";
  return /pixel limit|unsupported image format|Input buffer|corrupt|VipsJpeg|premature end|bad seek|improper image header/i.test(
    m,
  );
}

function describeSharpError(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  if (/pixel limit/i.test(m)) return "The image is too large (over 200 megapixels).";
  if (isSharpInputError(err)) return "The file couldn't be read. It may be damaged or incomplete.";
  throw err instanceof Error ? err : new Error(m);
}

async function readPublicExif(
  buf: Buffer,
): Promise<{ public: ExifPublic | null; takenAt: Date | null }> {
  try {
    const e = (await exifr.parse(buf, {
      pick: [
        "Make",
        "Model",
        "LensModel",
        "FocalLength",
        "FNumber",
        "ExposureTime",
        "ISO",
        "DateTimeOriginal",
      ],
    })) as Record<string, unknown> | undefined;
    if (!e) return { public: null, takenAt: null };
    const pub: ExifPublic = {
      make: typeof e.Make === "string" ? e.Make.trim() : undefined,
      model: typeof e.Model === "string" ? e.Model.trim() : undefined,
      lens: typeof e.LensModel === "string" ? e.LensModel.trim() : undefined,
      focalLength: typeof e.FocalLength === "number" ? e.FocalLength : undefined,
      fNumber: typeof e.FNumber === "number" ? e.FNumber : undefined,
      exposureTime: typeof e.ExposureTime === "number" ? e.ExposureTime : undefined,
      iso: typeof e.ISO === "number" ? e.ISO : undefined,
    };
    const takenAt =
      e.DateTimeOriginal instanceof Date && !Number.isNaN(e.DateTimeOriginal.getTime())
        ? e.DateTimeOriginal
        : null;
    return { public: pub, takenAt };
  } catch {
    return { public: null, takenAt: null };
  }
}
