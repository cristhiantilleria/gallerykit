"use server";

import { redirect } from "next/navigation";
import { isUuid } from "@/server/ids";
import { createCheckout } from "@/server/services/commerce";
import { archiveStatus, requestArchive } from "@/server/services/downloads";
import { unlockVisitor } from "@/server/services/sharing";
import {
  addComment,
  listComments,
  moreImages,
  setFavorite,
  submitSelections,
} from "@/server/services/viewing";
import { runAction } from "@/web/action";
import { galleryActor } from "@/web/actor";
import { getCookie, visitorCookieName } from "@/web/cookies";
import { requestContext } from "@/web/request";

const actorFor = async (galleryId: string) => {
  if (!isUuid(galleryId)) throw new Error("Invalid gallery");
  return galleryActor(galleryId);
};

export async function unlockAction(galleryId: string, slug: string, _: unknown, form: FormData) {
  const result = await runAction(async () => {
    await unlockVisitor(
      galleryId,
      await getCookie(visitorCookieName(galleryId)),
      String(form.get("secret") ?? ""),
      (await requestContext()).ip,
    );
  });
  if (result.ok) redirect(`/g/${slug}`);
  return result;
}

export async function favoriteAction(galleryId: string, photoId: string, on: boolean) {
  return runAction(async () => setFavorite(await actorFor(galleryId), photoId, on));
}

export async function commentsAction(galleryId: string, photoId: string) {
  return runAction(async () => listComments(await actorFor(galleryId), photoId));
}

export async function addCommentAction(galleryId: string, photoId: string, body: string) {
  return runAction(async () => addComment(await actorFor(galleryId), photoId, body));
}

export async function submitAction(galleryId: string) {
  return runAction(async () => submitSelections(await actorFor(galleryId)));
}

export async function moreImagesAction(galleryId: string, ids: string[]) {
  return runAction(async () => moreImages(await actorFor(galleryId), galleryId, ids));
}

export async function archiveAction(
  galleryId: string,
  scope: "gallery" | "selection",
  quality: "web" | "original",
) {
  return runAction(async () =>
    requestArchive(await actorFor(galleryId), galleryId, scope, quality),
  );
}

export async function archiveStatusAction(galleryId: string, archiveId: string, grant?: string) {
  return runAction(async () => archiveStatus(await actorFor(galleryId), archiveId, grant));
}

export async function orderArchiveAction(
  galleryId: string,
  quality: "web" | "original",
  grant: string,
) {
  return runAction(async () =>
    requestArchive(await actorFor(galleryId), galleryId, "order", quality, grant),
  );
}

export async function checkoutAction(
  galleryId: string,
  items: { productId: string; photoId?: string }[],
  email: string,
) {
  return runAction(async () =>
    createCheckout(
      await actorFor(galleryId),
      { galleryId, items, email },
      (await requestContext()).ip,
    ),
  );
}
