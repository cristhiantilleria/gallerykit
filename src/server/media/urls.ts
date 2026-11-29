import "server-only";
import { inArray } from "drizzle-orm";
import { signingWindow, storage } from "@/integrations/storage";
import { db, t } from "../db";

/** Preview URLs are valid for one to two hours and identical within an hour (ADR-0004). */
const PREVIEW_WINDOW_SECONDS = 3600;

export type PhotoImage = {
  src: string;
  srcSet: string;
  thumb: string;
  width: number;
  height: number;
  placeholder: string | null;
};

/**
 * Signs preview URLs for many photos at once. Caller must have checked authorization.
 * With `watermark`, only watermarked previews are used: a photo whose watermarked versions aren't
 * ready yet gets no image at all, never a clean fallback.
 */
export async function previewUrls(
  photos: { id: string; width: number | null; height: number | null; placeholder: string | null }[],
  opts: { watermark?: boolean } = {},
): Promise<Map<string, PhotoImage>> {
  const out = new Map<string, PhotoImage>();
  if (!photos.length) return out;
  const variants = await db()
    .select()
    .from(t.photoVariants)
    .where(
      inArray(
        t.photoVariants.photoId,
        photos.map((p) => p.id),
      ),
    );
  const byPhoto = new Map<string, typeof variants>();
  for (const v of variants) byPhoto.set(v.photoId, [...(byPhoto.get(v.photoId) ?? []), v]);
  const win = signingWindow(PREVIEW_WINDOW_SECONDS);
  const s = storage();
  const sign = (key: string) =>
    s.signedGetUrl(key, { ...win, cacheControl: "private, max-age=3600" });
  await Promise.all(
    photos.map(async (p) => {
      const prefix = opts.watermark ? "wm_" : "";
      const vs = (byPhoto.get(p.id) ?? [])
        .filter((v) => v.format === "webp" && v.kind.startsWith("wm_") === Boolean(opts.watermark))
        .sort((a, b) => a.width - b.width);
      if (!vs.length) return;
      const signed = await Promise.all(vs.map(async (v) => ({ v, url: await sign(v.storageKey) })));
      const thumb = signed.find((x) => x.v.kind === `${prefix}thumb`) ?? signed[0]!;
      const large = signed.find((x) => x.v.kind === `${prefix}w1600`) ?? signed[signed.length - 1]!;
      out.set(p.id, {
        src: large.url,
        srcSet: signed.map((x) => `${x.url} ${x.v.width}w`).join(", "),
        thumb: thumb.url,
        width: p.width ?? large.v.width,
        height: p.height ?? large.v.height,
        placeholder: p.placeholder,
      });
    }),
  );
  return out;
}

export async function socialImageUrl(photoId: string): Promise<string | null> {
  const all = await db()
    .select()
    .from(t.photoVariants)
    .where(inArray(t.photoVariants.photoId, [photoId]));
  const social = all.find((x) => x.kind === "social") ?? all[0];
  if (!social) return null;
  return storage().signedGetUrl(social.storageKey, signingWindow(24 * 3600));
}
