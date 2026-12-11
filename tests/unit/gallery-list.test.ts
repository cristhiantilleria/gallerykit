import { beforeAll, describe, expect, it } from "vitest";
import { db, t } from "@/server/db";
import { uuidv7 } from "@/server/ids";
import type { Actor } from "@/server/policy";
import { createGallery, listGalleries } from "@/server/services/galleries";
import { createProofingSession, createShareLink } from "@/server/services/sharing";
import { makeOwner } from "../support/factories";

let owner: Extract<Actor, { kind: "admin" }>;
let galleryId: string;

beforeAll(async () => {
  owner = await makeOwner();
  galleryId = (await createGallery(owner, { title: "Counted" })).id;
  for (let i = 0; i < 3; i++) {
    const id = uuidv7();
    await db()
      .insert(t.photos)
      .values({
        id,
        galleryId,
        position: `a${i}`,
        status: i < 2 ? "ready" : "pending",
        originalKey: `x/${id}`,
        originalFilename: `IMG_${i}.jpg`,
        originalBytes: 1,
        width: 10,
        height: 10,
      });
  }
  await createShareLink(owner, galleryId, { label: "Guests" });
  await createProofingSession(owner, galleryId, { clientName: "Ana" });
  await createProofingSession(owner, galleryId, { clientName: "Ben" });
});

describe("gallery list", () => {
  it("counts each gallery's photos, ready photos, links and clients", async () => {
    const row = (await listGalleries(owner)).find((r) => r.gallery.id === galleryId);
    expect(row).toMatchObject({ photoCount: 3, readyCount: 2, shareCount: 1, clientCount: 2 });
  });
});
