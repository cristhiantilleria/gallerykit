import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { keys, storage } from "@/integrations/storage";
import { db, t } from "@/server/db";
import { uuidv7 } from "@/server/ids";
import { runForBudget } from "@/server/jobs/runner";
import { enqueue } from "@/server/jobs/queue";
import type { Actor } from "@/server/policy";
import { photoDownloadUrl } from "@/server/services/downloads";
import { createGallery, updateGallery, watermarkPending } from "@/server/services/galleries";
import { createProofingSession, enterWithToken, visitorFromToken } from "@/server/services/sharing";
import { updateWatermark } from "@/server/services/studio";
import { viewGallery } from "@/server/services/viewing";
import { makeOwner } from "../support/factories";

let owner: Extract<Actor, { kind: "admin" }>;

async function addPhoto(galleryId: string) {
  const id = uuidv7();
  const key = keys.original(galleryId, id, "jpg");
  const body = await sharp({
    create: { width: 1200, height: 800, channels: 3, background: "#808080" },
  })
    .jpeg()
    .toBuffer();
  await storage().put(key, body, { contentType: "image/jpeg" });
  await db()
    .insert(t.photos)
    .values({
      id,
      galleryId,
      position: `a${id}`,
      originalKey: key,
      originalFilename: `${id}.jpg`,
      originalBytes: body.length,
    });
  await enqueue("photo.process", { photoId: id }, { idempotencyKey: `photo:${id}:process` });
  return id;
}

const kindsOf = async (photoId: string) =>
  (await db().select().from(t.photoVariants).where(eq(t.photoVariants.photoId, photoId)))
    .map((v) => v.kind)
    .sort();

beforeAll(async () => {
  owner = await makeOwner();
});

describe("watermarked previews", () => {
  it("are created during processing when the gallery has watermarks on", async () => {
    const g = await createGallery(owner, { title: "Marked" });
    await updateGallery(owner, g.id, { watermark: true });
    const id = await addPhoto(g.id);
    await runForBudget(60_000);
    expect(await kindsOf(id)).toEqual(
      expect.arrayContaining(["wm_thumb", "wm_w1024", "wm_w1600", "wm_w2400"]),
    );
    // The stamp really changes pixels compared to the clean preview.
    const variants = await db()
      .select()
      .from(t.photoVariants)
      .where(eq(t.photoVariants.photoId, id));
    const clean = await sharp(
      await storage().getBuffer(variants.find((v) => v.kind === "w1024")!.storageKey),
    )
      .raw()
      .toBuffer();
    const marked = await sharp(
      await storage().getBuffer(variants.find((v) => v.kind === "wm_w1024")!.storageKey),
    )
      .raw()
      .toBuffer();
    let diff = 0;
    for (let i = 0; i < clean.length; i++) diff += Math.abs(clean[i]! - marked[i]!);
    expect(diff / clean.length).toBeGreaterThan(1);
  });

  it("clients only ever get watermarked URLs; downloads stay clean", async () => {
    const g = await createGallery(owner, { title: "Client view" });
    const id = await addPhoto(g.id);
    await runForBudget(60_000);
    const s = await createProofingSession(owner, g.id, { clientName: "C", downloadPolicy: "web" });
    const client = (await visitorFromToken(
      g.id,
      (await enterWithToken("proofing", s.token, "10.2.0.1")).visitorToken,
    ))!;

    await db().update(t.galleries).set({ watermark: true }).where(eq(t.galleries.id, g.id));
    // Turned on, but not yet rendered: the photo has no image rather than a clean fallback.
    let view = await viewGallery(client, g.slug);
    expect(view.photos[0]!.image).toBeNull();
    expect(await watermarkPending(g.id)).toBe(1);

    await updateGallery(owner, g.id, { watermark: true });
    await runForBudget(60_000);
    expect(await watermarkPending(g.id)).toBe(0);
    view = await viewGallery(client, g.slug);
    expect(view.photos[0]!.image!.srcSet).toMatch(/wm_/);
    expect(view.photos[0]!.image!.srcSet).not.toMatch(/\/w1024\./);

    const download = await photoDownloadUrl(client, id, "web");
    expect(decodeURIComponent(download)).toContain(`derivatives/${id}/download.jpg`);
  });

  it("changing the style re-renders watermarks with new image keys", async () => {
    const [g] = await db()
      .select()
      .from(t.galleries)
      .where(and(eq(t.galleries.title, "Marked")));
    const [p] = await db().select().from(t.photos).where(eq(t.photos.galleryId, g!.id));
    const before = (
      await db()
        .select()
        .from(t.photoVariants)
        .where(and(eq(t.photoVariants.photoId, p!.id), eq(t.photoVariants.kind, "wm_w1600")))
    )[0]!.storageKey;
    await updateWatermark(owner, { text: "PROOF", position: "center", opacity: 0.55 });
    await runForBudget(60_000);
    const after = (
      await db()
        .select()
        .from(t.photoVariants)
        .where(and(eq(t.photoVariants.photoId, p!.id), eq(t.photoVariants.kind, "wm_w1600")))
    )[0]!.storageKey;
    expect(after).not.toBe(before);
    expect(await storage().head(before)).toBeNull();
  });

  it("refuses the logo option without a logo", async () => {
    await expect(
      updateWatermark(owner, { useLogo: true, position: "tiled", opacity: 0.35 }),
    ).rejects.toMatchObject({ code: "validation" });
  });
});
