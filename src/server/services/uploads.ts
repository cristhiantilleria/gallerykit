import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import { z } from "zod";
import { keys, storage } from "@/integrations/storage";
import { db, t } from "../db";
import { env } from "../env";
import { AppError, invalid, notFound } from "../errors";
import { uuidv7 } from "../ids";
import { enqueue } from "../jobs/queue";
import { ACCEPTED_EXTENSIONS } from "../media/sniff";
import { requireAdmin, type Actor } from "../policy";
import { assertNotDemo } from "../settings";
import { parse } from "../validation";
import { getGallery } from "./galleries";

const MIN_PART = 8 * 1024 * 1024;
const MAX_PARTS = 9000;
const UPLOAD_TTL_MS = 48 * 3600 * 1000;
const PART_URL_TTL_S = 3600;

export function partSizeFor(bytes: number): number {
  return Math.max(MIN_PART, Math.ceil(bytes / MAX_PARTS / (1024 * 1024)) * 1024 * 1024);
}

export function extensionOf(filename: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(filename);
  return (m?.[1] ?? "").toLowerCase();
}

const fileInput = z.object({
  name: z.string().min(1).max(255),
  size: z.number().int().positive(),
  type: z.string().max(100).optional(),
  lastModified: z.number().int().nonnegative(),
});

export const createBatchInput = z.object({
  galleryId: z.uuid(),
  batchId: z.uuid().optional(),
  files: z.array(fileInput).min(1).max(2000),
});

export type UploadTicket = {
  uploadId: string;
  fingerprint: string;
  partSize: number;
  partCount: number;
  status: "initiated" | "completed" | "rejected";
  error?: string;
};

export function fingerprintOf(f: { name: string; size: number; lastModified: number }) {
  return `${f.name}:${f.size}:${f.lastModified}`;
}

/**
 * Starts (or resumes) an upload batch. Each accepted file gets a server-generated key and a
 * multipart upload. Re-sending the same files to the same batch returns the existing tickets,
 * which is how interrupted batches resume (MEDIA.md § Upload flow).
 */
export async function createUploadBatch(actor: Actor, raw: z.input<typeof createBatchInput>) {
  requireAdmin(actor);
  assertNotDemo();
  const input = parse(createBatchInput, raw);
  await getGallery(input.galleryId);
  const maxBytes = env().MAX_UPLOAD_MB * 1024 * 1024;

  let batchId = input.batchId;
  if (batchId) {
    const [b] = await db()
      .select()
      .from(t.uploadBatches)
      .where(and(eq(t.uploadBatches.id, batchId), eq(t.uploadBatches.galleryId, input.galleryId)));
    if (!b) throw notFound("That upload");
  } else {
    batchId = uuidv7();
    await db().insert(t.uploadBatches).values({
      id: batchId,
      galleryId: input.galleryId,
      createdBy: actor.userId,
      fileCount: input.files.length,
    });
  }

  const fingerprints = input.files.map(fingerprintOf);
  const existing = await db()
    .select()
    .from(t.uploads)
    .where(and(eq(t.uploads.batchId, batchId), inArray(t.uploads.fingerprint, fingerprints)));
  const byFp = new Map(existing.map((u) => [u.fingerprint, u]));
  const s = storage();
  const tickets: UploadTicket[] = [];

  for (const file of input.files) {
    const fingerprint = fingerprintOf(file);
    const prev = byFp.get(fingerprint);
    if (prev && (prev.status === "initiated" || prev.status === "completed")) {
      tickets.push({
        uploadId: prev.id,
        fingerprint,
        partSize: prev.partSize,
        partCount: Math.ceil(prev.declaredBytes / prev.partSize),
        status: prev.status,
      });
      continue;
    }
    const ext = extensionOf(file.name);
    if (!(ACCEPTED_EXTENSIONS as readonly string[]).includes(ext)) {
      tickets.push({
        uploadId: "",
        fingerprint,
        partSize: 0,
        partCount: 0,
        status: "rejected",
        error: "Only JPEG, PNG, TIFF and WebP photos can be uploaded.",
      });
      continue;
    }
    if (file.size > maxBytes) {
      tickets.push({
        uploadId: "",
        fingerprint,
        partSize: 0,
        partCount: 0,
        status: "rejected",
        error: `This file is larger than ${env().MAX_UPLOAD_MB} MB.`,
      });
      continue;
    }
    const id = uuidv7();
    const photoId = uuidv7();
    const key = keys.original(input.galleryId, photoId, ext === "jpeg" ? "jpg" : ext);
    const multipartUploadId = await s.createMultipart(key, "application/octet-stream");
    const partSize = partSizeFor(file.size);
    await db()
      .insert(t.uploads)
      .values({
        id,
        batchId,
        galleryId: input.galleryId,
        createdBy: actor.userId,
        storageKey: key,
        multipartUploadId,
        clientFilename: file.name,
        declaredBytes: file.size,
        declaredType: file.type ?? null,
        fingerprint,
        partSize,
        photoId,
        expiresAt: new Date(Date.now() + UPLOAD_TTL_MS),
      })
      .onConflictDoUpdate({
        target: [t.uploads.batchId, t.uploads.fingerprint],
        set: {
          storageKey: key,
          multipartUploadId,
          status: "initiated",
          photoId,
          partSize,
          error: null,
          expiresAt: new Date(Date.now() + UPLOAD_TTL_MS),
        },
      });
    tickets.push({
      uploadId: id,
      fingerprint,
      partSize,
      partCount: Math.ceil(file.size / partSize),
      status: "initiated",
    });
  }
  return { batchId, tickets };
}

async function loadUpload(actor: Actor, uploadId: string) {
  requireAdmin(actor);
  const [u] = await db()
    .select()
    .from(t.uploads)
    .where(eq(t.uploads.id, parse(z.uuid(), uploadId)));
  if (!u) throw notFound("That upload");
  return u;
}

/** Presigned part URLs plus the parts the bucket already has (for resuming). */
export async function signUploadParts(actor: Actor, uploadId: string, partNumbers: number[]) {
  const u = await loadUpload(actor, uploadId);
  if (u.status !== "initiated") throw new AppError("conflict", "This upload is already finished.");
  if (u.expiresAt < new Date())
    throw new AppError("conflict", "This upload expired. Add the file again.");
  const total = Math.ceil(u.declaredBytes / u.partSize);
  const wanted = parse(z.array(z.number().int().min(1).max(total)).max(200), partNumbers);
  const s = storage();
  const urls = await Promise.all(
    wanted.map(async (n) => ({
      partNumber: n,
      url: await s.signedPartUrl(u.storageKey, u.multipartUploadId, n, PART_URL_TTL_S),
    })),
  );
  return { urls };
}

export async function uploadedParts(actor: Actor, uploadId: string) {
  const u = await loadUpload(actor, uploadId);
  if (u.status !== "initiated") return { status: u.status, parts: [] as number[] };
  const parts = await storage().listParts(u.storageKey, u.multipartUploadId);
  return { status: u.status, parts: parts.map((p) => p.partNumber) };
}

/**
 * Finishes an upload. The server lists the parts itself (never trusting client ETags), checks
 * sizes against the declared size and the limit, then creates the photo and queues processing.
 * Idempotent: completing twice returns the same photo.
 */
export async function completeUpload(actor: Actor, uploadId: string): Promise<{ photoId: string }> {
  assertNotDemo();
  const u = await loadUpload(actor, uploadId);
  if (u.status === "completed" && u.photoId) return { photoId: u.photoId };
  if (u.status !== "initiated") throw new AppError("conflict", "This upload can't be completed.");
  const s = storage();
  const parts = await s.listParts(u.storageKey, u.multipartUploadId);
  const expected = Math.ceil(u.declaredBytes / u.partSize);
  const received = parts.reduce((sum, p) => sum + p.size, 0);
  const contiguous = parts.length === expected && parts.every((p, i) => p.partNumber === i + 1);
  if (!contiguous || received !== u.declaredBytes) {
    throw invalid(`Upload incomplete: received ${parts.length} of ${expected} parts.`);
  }
  await s.completeMultipart(u.storageKey, u.multipartUploadId, parts);
  const head = await s.head(u.storageKey);
  const maxBytes = env().MAX_UPLOAD_MB * 1024 * 1024;
  if (!head || head.size !== u.declaredBytes || head.size > maxBytes) {
    await s.delete([u.storageKey]);
    await db()
      .update(t.uploads)
      .set({ status: "rejected", error: "Size check failed" })
      .where(eq(t.uploads.id, u.id));
    throw invalid("The uploaded file doesn't match what was expected. Try again.");
  }
  const photoId = u.photoId!;
  await db().transaction(async (tx) => {
    // Lock the gallery row so concurrent completions get distinct positions.
    await tx.execute(sqlLockGallery(u.galleryId));
    const [last] = await tx
      .select({ position: t.photos.position })
      .from(t.photos)
      .where(eq(t.photos.galleryId, u.galleryId))
      .orderBy(desc(t.photos.position))
      .limit(1);
    await tx
      .insert(t.photos)
      .values({
        id: photoId,
        galleryId: u.galleryId,
        position: generateKeyBetween(last?.position ?? null, null),
        originalKey: u.storageKey,
        originalFilename: u.clientFilename,
        originalBytes: head.size,
      })
      .onConflictDoNothing();
    await tx.update(t.uploads).set({ status: "completed" }).where(eq(t.uploads.id, u.id));
    await enqueue(
      "photo.process",
      { photoId },
      { idempotencyKey: `photo:${photoId}:process`, priority: 3 },
      tx,
    );
  });
  return { photoId };
}

function sqlLockGallery(galleryId: string) {
  return sql`select id from ${t.galleries} where id = ${galleryId} for update`;
}

export async function abortUpload(actor: Actor, uploadId: string) {
  const u = await loadUpload(actor, uploadId);
  if (u.status !== "initiated") return;
  await storage()
    .abortMultipart(u.storageKey, u.multipartUploadId)
    .catch(() => {});
  await db().update(t.uploads).set({ status: "aborted" }).where(eq(t.uploads.id, u.id));
}

/** Processing progress for a gallery, shown live in the editor. */
export async function processingSummary(actor: Actor, galleryId: string) {
  requireAdmin(actor);
  const rows = await db()
    .select({ status: t.photos.status })
    .from(t.photos)
    .where(and(eq(t.photos.galleryId, galleryId), isNull(t.photos.deletedAt)));
  const summary = { pending: 0, processing: 0, ready: 0, failed: 0, rejected: 0 };
  for (const r of rows) summary[r.status]++;
  return summary;
}
