import { beforeAll, describe, expect, it } from "vitest";
import { db, t } from "@/server/db";
import { uuidv7 } from "@/server/ids";
import type { Actor } from "@/server/policy";
import { createGallery } from "@/server/services/galleries";
import { createProofingSession, enterWithToken, visitorFromToken } from "@/server/services/sharing";
import {
  addComment,
  clientSelections,
  listComments,
  replyToClient,
  setFavorite,
} from "@/server/services/viewing";
import { makeAdmin, makeOwner } from "../support/factories";

let owner: Extract<Actor, { kind: "admin" }>;
let galleryId: string;
const photoIds: string[] = [];

beforeAll(async () => {
  owner = await makeOwner();
  galleryId = (await createGallery(owner, { title: "Comments" })).id;
  for (let i = 0; i < 2; i++) {
    const id = uuidv7();
    photoIds.push(id);
    await db()
      .insert(t.photos)
      .values({
        id,
        galleryId,
        position: `a${i}`,
        status: "ready",
        originalKey: `x/${id}`,
        originalFilename: `IMG_${i}.jpg`,
        originalBytes: 1,
        width: 10,
        height: 10,
      });
  }
});

describe("comment conversations", () => {
  it("shows comments on unpicked photos too, and the client sees the photographer's reply", async () => {
    const s = await createProofingSession(owner, galleryId, { clientName: "Ana" });
    const client = (await visitorFromToken(
      galleryId,
      (await enterWithToken("proofing", s.token, "10.1.0.1")).visitorToken,
    ))!;
    await setFavorite(client, photoIds[0]!, true);
    await addComment(client, photoIds[1]!, "Can this one be black and white?");

    const view = await clientSelections(owner, galleryId, s.id);
    expect(view.photos.map((p) => p.id)).toEqual([photoIds[0]]);
    expect(view.conversations).toHaveLength(1);
    expect(view.conversations[0]).toMatchObject({ photoId: photoIds[1], picked: false });

    const assistant = await makeAdmin(owner);
    await replyToClient(
      assistant,
      galleryId,
      s.id,
      photoIds[1]!,
      "Yes — it'll be in your final set.",
    );
    const thread = await listComments(client, photoIds[1]!);
    expect(thread.map((c) => c.author)).toEqual(["client", "admin"]);
  });

  it("refuses replies from non-admins and to another gallery's client", async () => {
    const s = await createProofingSession(owner, galleryId, { clientName: "Ben" });
    await expect(
      replyToClient({ kind: "anonymous" }, galleryId, s.id, photoIds[0]!, "hi"),
    ).rejects.toMatchObject({ code: "unauthenticated" });
    const other = await createGallery(owner, { title: "Other" });
    await expect(replyToClient(owner, other.id, s.id, photoIds[0]!, "hi")).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(replyToClient(owner, galleryId, s.id, photoIds[0]!, "   ")).rejects.toMatchObject({
      code: "validation",
    });
  });
});
