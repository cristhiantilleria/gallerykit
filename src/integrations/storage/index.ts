import "server-only";
import { env } from "@/server/env";
import { LocalStorage } from "./local";
import { S3Storage } from "./s3";
import type { Storage } from "./types";

export type { Storage } from "./types";

const g = globalThis as unknown as { __gkStorage?: Storage };

export function storage(): Storage {
  if (!g.__gkStorage) {
    const e = env();
    g.__gkStorage =
      e.STORAGE_DRIVER === "local"
        ? new LocalStorage(e.LOCAL_STORAGE_DIR, e.APP_URL, e.SESSION_SECRET)
        : new S3Storage({
            endpoint: e.S3_ENDPOINT,
            region: e.S3_REGION,
            bucket: e.S3_BUCKET!,
            accessKeyId: e.S3_ACCESS_KEY_ID!,
            secretAccessKey: e.S3_SECRET_ACCESS_KEY!,
            forcePathStyle: e.S3_FORCE_PATH_STYLE,
          });
  }
  return g.__gkStorage;
}

export function setStorageForTests(s: Storage | undefined) {
  g.__gkStorage = s;
}

/** Storage key layout (MEDIA.md). Keys are server-generated, never taken from clients. */
export const keys = {
  original: (galleryId: string, photoId: string, ext: string) =>
    `originals/${galleryId}/${photoId}/${crypto.randomUUID()}.${ext}`,
  variant: (photoId: string, kind: string, format: string) =>
    `derivatives/${photoId}/${kind}.${format === "jpeg" ? "jpg" : format}`,
  archivePart: (archiveId: string, part: number) => `archives/${archiveId}/part-${part}.zip`,
  brand: (assetId: string, ext: string) => `brand/${assetId}.${ext}`,
};

/**
 * Signing windows for cache-stable URLs (ADR-0004): URLs signed within the same window are
 * identical, so browsers cache images across page loads.
 */
export function signingWindow(windowSeconds: number, now = Date.now()) {
  const start = now - (now % (windowSeconds * 1000));
  return { signedAt: new Date(start), expiresAt: new Date(start + windowSeconds * 2000) };
}
