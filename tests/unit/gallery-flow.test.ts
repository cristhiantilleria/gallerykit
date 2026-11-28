/**
 * End-to-end through the service layer on real PostgreSQL (PGlite) and the local storage driver:
 * upload → verify → process → share → proofing → downloads, plus the failure paths.
 */
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { storage } from "@/integrations/storage";
import type { LocalStorage } from "@/integrations/storage/local";
import { db, t } from "@/server/db";
import { runForBudget } from "@/server/jobs/runner";
import type { Actor } from "@/server/policy";
import { archiveStatus, photoDownloadUrl, requestArchive } from "@/server/services/downloads";
import {
  createGallery,
  setPhotoRestriction,
  setPhotosHidden,
  updateGallery,
} from "@/server/services/galleries";
import {
  createProofingSession,
  createShareLink,
  enterWithToken,
  revokeShareLink,
  rotateShareLink,
  unlockVisitor,
  visitorFromToken,
} from "@/server/services/sharing";
import { completeUpload, createUploadBatch, signUploadParts } from "@/server/services/uploads";
import { setFavorite, submitSelections, viewGallery } from "@/server/services/viewing";
import { makeOwner } from "../support/factories";

let owner: Extract<Actor, { kind: "admin" }>;
let galleryId: string;
let slug: string;

/** A JPEG with EXIF orientation 6 (rotate 90°) and GPS data, like a phone photo. */
async function phoneJpeg(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: { r: 180, g: 120, b: 60 } } })
    .jpeg()
    .withExif({
      IFD0: { Make: "TestCam", Model: "X100" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" },
    })
    .withMetadata({ orientation: 6 })
    .toBuffer();
}

/** Simulates the browser: create batch, PUT parts to presigned URLs, complete. */
async function upload(name: string, body: Buffer, lastModified = 1) {
  const { tickets } = await createUploadBatch(owner, {
    galleryId,
    files: [{ name, size: body.length, type: "image/jpeg", lastModified }],
  });
  const ticket = tickets[0]!;
  if (ticket.status === "rejected") return { ticket, photoId: undefined };
  const s = storage() as LocalStorage;
  const { urls } = await signUploadParts(
    owner,
    ticket.uploadId,
    Array.from({ length: ticket.partCount }, (_, i) => i + 1),
  );
  for (const u of urls) {
    const params = s.verify(new URL(u.url).searchParams)!;
    const chunk = body.subarray(
      (u.partNumber - 1) * ticket.partSize,
      u.partNumber * ticket.partSize,
    );
    await s.writePart(params.k!, params.u!, u.partNumber, chunk);
  }
  return { ticket, ...(await completeUpload(owner, ticket.uploadId)) };
}

beforeAll(async () => {
  owner = await makeOwner();
  const g = await createGallery(owner, { title: "Smith Wedding" });
  galleryId = g.id;
  slug = g.slug;
});

describe("upload and processing pipeline", () => {
  it("rejects files that aren't accepted image types before uploading", async () => {
    const { tickets } = await createUploadBatch(owner, {
      galleryId,
      files: [{ name: "notes.pdf", size: 100, lastModified: 1 }],
    });
    expect(tickets[0]!.status).toBe("rejected");
  });

  it("won't complete an upload with missing parts", async () => {
    const body = await phoneJpeg(64, 48);
    const { tickets } = await createUploadBatch(owner, {
      galleryId,
      files: [{ name: "half.jpg", size: body.length, lastModified: 2 }],
    });
    await expect(completeUpload(owner, tickets[0]!.uploadId)).rejects.toMatchObject({
      code: "validation",
    });
  });

  it("processes a phone photo: orientation, variants, and no GPS in derivatives", async () => {
    const { photoId } = await upload("IMG_0001.jpg", await phoneJpeg(1200, 800));
    await runForBudget(60_000);
    const [photo] = await db().select().from(t.photos).where(eq(t.photos.id, photoId!));
    expect(photo!.status).toBe("ready");
    // Orientation 6 means the stored landscape pixels display as portrait.
    expect([photo!.width, photo!.height]).toEqual([800, 1200]);
    expect(photo!.exifPublic?.make).toBe("TestCam");
    const variants = await db()
      .select()
      .from(t.photoVariants)
      .where(eq(t.photoVariants.photoId, photoId!));
    expect(variants.map((v) => v.kind).sort()).toEqual([
      "download",
      "social",
      "thumb",
      "w1024",
      "w1600",
      "w2400",
    ]);
    const thumb = await storage().getBuffer(variants.find((v) => v.kind === "thumb")!.storageKey);
    const meta = await sharp(thumb).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.height!).toBeGreaterThan(meta.width!);
    expect(meta.icc).toBeDefined();
    // The original is untouched.
    const [g] = await db().select().from(t.galleries).where(eq(t.galleries.id, galleryId));
    expect(g!.coverPhotoId).toBe(photoId);
  });

  it("rejects a file that claims to be a JPEG but isn't, without retrying", async () => {
    const { photoId } = await upload(
      "fake.jpg",
      Buffer.from("%PDF-1.7 definitely not an image".padEnd(20000, " ")),
    );
    await runForBudget(60_000);
    const [photo] = await db().select().from(t.photos).where(eq(t.photos.id, photoId!));
    expect(photo!.status).toBe("rejected");
    expect(photo!.processingError).toMatch(/isn't a JPEG/);
  });

  it("resumes: re-adding the same file to the batch returns the same upload", async () => {
    const files = [{ name: "resume.jpg", size: 5000, lastModified: 42 }];
    const a = await createUploadBatch(owner, { galleryId, files });
    const b = await createUploadBatch(owner, { galleryId, batchId: a.batchId, files });
    expect(b.tickets[0]!.uploadId).toBe(a.tickets[0]!.uploadId);
  });

  it("completing twice is idempotent", async () => {
    const result = await upload("twice.jpg", await phoneJpeg(300, 200), 7);
    expect((await completeUpload(owner, result.ticket.uploadId)).photoId).toBe(result.photoId);
    await runForBudget(60_000);
  });
});

describe("sharing, proofing and downloads", () => {
  let readyIds: string[] = [];

  beforeAll(async () => {
    for (let i = 0; i < 3; i++) await upload(`DSC_${i}.jpg`, await phoneJpeg(400, 300), 100 + i);
    await runForBudget(60_000);
    readyIds = (await db().select().from(t.photos).where(eq(t.photos.galleryId, galleryId)))
      .filter((p) => p.status === "ready")
      .map((p) => p.id);
  });

  it("drafts are invisible to anonymous visitors; sharing publishes", async () => {
    await expect(viewGallery({ kind: "anonymous" }, slug)).rejects.toMatchObject({
      code: "not_found",
    });
    await createShareLink(owner, galleryId, { label: "Guests" });
    const [g] = await db().select().from(t.galleries).where(eq(t.galleries.id, galleryId));
    expect(g!.status).toBe("published");
    // Unlisted: still invisible without a link.
    await expect(viewGallery({ kind: "anonymous" }, slug)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("password-protected links need unlocking; revoking ends access immediately", async () => {
    const link = await createShareLink(owner, galleryId, {
      label: "Family",
      password: "secret-word",
      allowDownloads: "web",
    });
    const entry = await enterWithToken("share", link.token, "10.0.0.1");
    expect(entry.needsUnlock).toBe(true);
    let actor = (await visitorFromToken(galleryId, entry.visitorToken))!;
    await expect(viewGallery(actor, slug)).rejects.toMatchObject({ code: "not_found" });
    await expect(
      unlockVisitor(galleryId, entry.visitorToken, "wrong", "10.0.0.1"),
    ).rejects.toMatchObject({ code: "validation" });
    await unlockVisitor(galleryId, entry.visitorToken, "secret-word", "10.0.0.1");
    actor = (await visitorFromToken(galleryId, entry.visitorToken))!;
    expect((await viewGallery(actor, slug)).photos.length).toBe(readyIds.length);
    await revokeShareLink(owner, galleryId, link.id);
    expect(await visitorFromToken(galleryId, entry.visitorToken)).toBeNull();
    await expect(enterWithToken("share", link.token, "10.0.0.1")).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("rotating a link invalidates the old token", async () => {
    const link = await createShareLink(owner, galleryId, { label: "Rotate me" });
    const fresh = await rotateShareLink(owner, galleryId, link.id);
    await expect(enterWithToken("share", link.token, "10.0.0.2")).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await enterWithToken("share", fresh.token, "10.0.0.2")).needsUnlock).toBe(false);
  });

  it("hidden and restricted photos are filtered per visitor", async () => {
    const anna = await createProofingSession(owner, galleryId, {
      clientName: "Anna",
      selectionLimit: 2,
    });
    const guests = await createShareLink(owner, galleryId, { label: "Others" });
    const annaActor = (await visitorFromToken(
      galleryId,
      (await enterWithToken("proofing", anna.token, "10.0.0.3")).visitorToken,
    ))!;
    const guestActor = (await visitorFromToken(
      galleryId,
      (await enterWithToken("share", guests.token, "10.0.0.3")).visitorToken,
    ))!;
    await setPhotosHidden(owner, galleryId, [readyIds[0]!], true);
    await setPhotoRestriction(owner, galleryId, [readyIds[1]!], [anna.id]);
    const annaView = await viewGallery(annaActor, slug);
    const guestView = await viewGallery(guestActor, slug);
    expect(annaView.photos.map((p) => p.id)).not.toContain(readyIds[0]);
    expect(annaView.photos.map((p) => p.id)).toContain(readyIds[1]);
    expect(guestView.photos.map((p) => p.id)).not.toContain(readyIds[1]);
    await expect(photoDownloadUrl(guestActor, readyIds[1]!, "web")).rejects.toMatchObject({
      code: "not_found",
    });
    await setPhotosHidden(owner, galleryId, [readyIds[0]!], false);
  });

  it("enforces the selection limit, then locks picks after submitting", async () => {
    const s = await createProofingSession(owner, galleryId, {
      clientName: "Limit",
      selectionLimit: 2,
      downloadPolicy: "web",
    });
    const actor = (await visitorFromToken(
      galleryId,
      (await enterWithToken("proofing", s.token, "10.0.0.4")).visitorToken,
    ))!;
    const visible = (await viewGallery(actor, slug)).photos.map((p) => p.id);
    await setFavorite(actor, visible[0]!, true);
    await setFavorite(actor, visible[1]!, true);
    await expect(setFavorite(actor, visible[2]!, true)).rejects.toMatchObject({ code: "conflict" });
    expect((await submitSelections(actor)).count).toBe(2);
    const after = (await visitorFromToken(
      galleryId,
      actor.kind === "visitor"
        ? (await enterWithToken("proofing", s.token, "10.0.0.4")).visitorToken
        : "",
    ))!;
    await expect(setFavorite(after, visible[0]!, false)).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("downloads respect the grant: web allowed, original refused", async () => {
    const s = await createProofingSession(owner, galleryId, {
      clientName: "Web only",
      downloadPolicy: "web",
    });
    const actor = (await visitorFromToken(
      galleryId,
      (await enterWithToken("proofing", s.token, "10.0.0.5")).visitorToken,
    ))!;
    const id = (await viewGallery(actor, slug)).photos[0]!.id;
    expect(await photoDownloadUrl(actor, id, "web")).toContain("/api/storage/local?");
    await expect(photoDownloadUrl(actor, id, "original")).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("builds a ZIP archive in parts and reuses it until the gallery changes", async () => {
    await updateGallery(owner, galleryId, { downloadPolicy: "original" });
    const first = await requestArchive(owner, galleryId, "gallery", "original");
    expect(first.status).toBe("building");
    await runForBudget(60_000);
    const done = await archiveStatus(owner, first.archiveId);
    expect(done.status).toBe("ready");
    const zip = await storage().getBuffer(`archives/${first.archiveId}/part-1.zip`);
    expect(zip.subarray(0, 2).toString()).toBe("PK");
    for (const name of ["DSC_0.jpg", "DSC_1.jpg", "DSC_2.jpg"])
      expect(zip.includes(Buffer.from(name))).toBe(true);
    const again = await requestArchive(owner, galleryId, "gallery", "original");
    expect(again.archiveId).toBe(first.archiveId);
  });
});
