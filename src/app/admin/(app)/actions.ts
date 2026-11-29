"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AppError } from "@/server/errors";
import {
  changePassword,
  inviteAdmin,
  revokeInvite,
  setAdminDisabled,
} from "@/server/services/auth";
import { createProduct, setProductActive } from "@/server/services/commerce";
import * as galleries from "@/server/services/galleries";
import * as sharing from "@/server/services/sharing";
import {
  removeBrandAsset,
  updateBranding,
  updateModules,
  updateWatermark,
  uploadBrandAsset,
} from "@/server/services/studio";
import { reopenProofingSession } from "@/server/services/sharing";
import { retryPhoto } from "@/server/services/galleries";
import { env } from "@/server/env";
import { replyToClient } from "@/server/services/viewing";
import {
  beginTwoFactor,
  confirmTwoFactor,
  disableTwoFactor,
  regenerateRecoveryCodes,
} from "@/server/services/two-factor";
import { runAction } from "@/web/action";
import { currentAdmin } from "@/web/actor";
import { adminCookieName, setCookie } from "@/web/cookies";
import { requestContext } from "@/web/request";

async function admin() {
  const a = await currentAdmin();
  if (!a) throw new AppError("unauthenticated", "Your session ended. Sign in again.");
  return a;
}

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v : undefined;
};
const nullable = (f: FormData, k: string) => {
  const v = str(f, k);
  return v === undefined ? undefined : v.trim() === "" ? null : v;
};

/* Galleries ------------------------------------------------------------------------------- */

export async function createGalleryAction(_: unknown, form: FormData) {
  const result = await runAction(async () =>
    galleries.createGallery(await admin(), {
      title: str(form, "title") ?? "",
      eventDate: str(form, "eventDate"),
    }),
  );
  if (result.ok) redirect(`/admin/galleries/${result.data.id}`);
  return result;
}

export async function updateGalleryAction(galleryId: string, _: unknown, form: FormData) {
  return runAction(async () => {
    const expires = nullable(form, "expiresAt");
    await galleries.updateGallery(await admin(), galleryId, {
      title: str(form, "title"),
      slug: str(form, "slug"),
      subtitle: nullable(form, "subtitle"),
      description: nullable(form, "description"),
      eventDate: nullable(form, "eventDate"),
      visibility: str(form, "visibility") as "public" | "unlisted" | "private" | undefined,
      theme: str(form, "theme") as "monograph" | "darkroom" | "plain" | undefined,
      themeOptions: str(form, "layout") ? { layout: str(form, "layout")! } : undefined,
      downloadPolicy: str(form, "downloadPolicy") as "none" | "web" | "original" | undefined,
      watermark: form.has("watermarkField") ? form.get("watermark") === "on" : undefined,
      expiresAt:
        expires === undefined
          ? undefined
          : expires === null
            ? null
            : new Date(`${expires}T23:59:59`),
    });
    revalidatePath(`/admin/galleries/${galleryId}`);
  }, "Saved");
}

export async function setGalleryStatusAction(
  galleryId: string,
  status: "draft" | "published" | "archived",
) {
  return runAction(async () => {
    await galleries.updateGallery(await admin(), galleryId, { status });
    revalidatePath(`/admin/galleries/${galleryId}`);
  });
}

export async function deleteGalleryAction(galleryId: string) {
  const result = await runAction(async () => galleries.deleteGallery(await admin(), galleryId));
  if (result.ok) redirect("/admin?deleted=1");
  return result;
}

/* Photos ---------------------------------------------------------------------------------- */

export async function photosAction(
  galleryId: string,
  op: "hide" | "show" | "delete" | "cover" | "retry",
  ids: string[],
) {
  return runAction(async () => {
    const a = await admin();
    if (op === "hide" || op === "show")
      await galleries.setPhotosHidden(a, galleryId, ids, op === "hide");
    else if (op === "delete") await galleries.deletePhotos(a, galleryId, ids);
    else if (op === "cover") await galleries.updateGallery(a, galleryId, { coverPhotoId: ids[0] });
    else if (op === "retry") for (const id of ids) await retryPhoto(a, galleryId, id);
    revalidatePath(`/admin/galleries/${galleryId}`);
  });
}

export async function editorThumbsAction(galleryId: string, ids: string[]) {
  return runAction(async () => galleries.editorThumbs(await admin(), galleryId, ids));
}

export async function movePhotoAction(
  galleryId: string,
  photoId: string,
  afterId: string | null,
  beforeId: string | null,
) {
  return runAction(async () => {
    await galleries.movePhoto(await admin(), galleryId, photoId, afterId, beforeId);
    revalidatePath(`/admin/galleries/${galleryId}`);
  });
}

export async function updatePhotoAction(
  galleryId: string,
  photoId: string,
  _: unknown,
  form: FormData,
) {
  return runAction(async () => {
    await galleries.updatePhoto(await admin(), galleryId, photoId, {
      altText: nullable(form, "altText"),
      caption: nullable(form, "caption"),
    });
    revalidatePath(`/admin/galleries/${galleryId}`);
  }, "Saved");
}

export async function restrictPhotosAction(
  galleryId: string,
  ids: string[],
  clientIds: string[] | null,
) {
  return runAction(async () => {
    await galleries.setPhotoRestriction(await admin(), galleryId, ids, clientIds);
    revalidatePath(`/admin/galleries/${galleryId}`);
  });
}

export async function sectionAction(
  galleryId: string,
  op: "create" | "rename" | "delete" | "assign",
  payload: { sectionId?: string | null; title?: string; photoIds?: string[] },
) {
  return runAction(async () => {
    const a = await admin();
    if (op === "create") await galleries.createSection(a, galleryId, payload.title ?? "");
    else if (op === "rename")
      await galleries.renameSection(a, galleryId, payload.sectionId!, payload.title ?? "");
    else if (op === "delete") await galleries.deleteSection(a, galleryId, payload.sectionId!);
    else
      await galleries.movePhotosToSection(
        a,
        galleryId,
        payload.photoIds ?? [],
        payload.sectionId ?? null,
      );
    revalidatePath(`/admin/galleries/${galleryId}`);
  });
}

/* Sharing --------------------------------------------------------------------------------- */

export async function createShareLinkAction(galleryId: string, _: unknown, form: FormData) {
  return runAction(async () => {
    const r = await sharing.createShareLink(await admin(), galleryId, {
      label: str(form, "label") || "Share link",
      password: str(form, "password"),
      allowDownloads: str(form, "allowDownloads") === "web" ? "web" : "none",
      expiresAt: str(form, "expiresAt") ? new Date(`${str(form, "expiresAt")}T23:59:59`) : null,
    });
    revalidatePath(`/admin/galleries/${galleryId}`);
    return { url: r.url };
  });
}

export async function createClientAction(galleryId: string, _: unknown, form: FormData) {
  return runAction(async () => {
    const limit = str(form, "selectionLimit");
    const r = await sharing.createProofingSession(await admin(), galleryId, {
      clientName: str(form, "clientName") ?? "",
      clientEmail: str(form, "clientEmail"),
      pin: str(form, "pin"),
      selectionLimit: limit ? Number(limit) : null,
      downloadPolicy: (str(form, "downloadPolicy") as "none" | "web" | "original") ?? "web",
      canComment: form.get("canComment") === "on",
      sendEmail: form.get("sendEmail") === "on",
      expiresAt: str(form, "expiresAt") ? new Date(`${str(form, "expiresAt")}T23:59:59`) : null,
    });
    revalidatePath(`/admin/galleries/${galleryId}`);
    return { url: r.url };
  });
}

export async function makePublicAction(galleryId: string) {
  return runAction(async () => {
    await galleries.updateGallery(await admin(), galleryId, {
      visibility: "public",
      status: "published",
    });
    revalidatePath(`/admin/galleries/${galleryId}`);
    return { url: `${env().APP_URL}/g/${(await galleries.getGallery(galleryId)).slug}` };
  });
}

export async function shareOpAction(
  galleryId: string,
  kind: "link" | "client",
  op: "revoke" | "rotate" | "reopen",
  id: string,
) {
  return runAction(async () => {
    const a = await admin();
    let url: string | undefined;
    if (kind === "link") {
      if (op === "revoke") await sharing.revokeShareLink(a, galleryId, id);
      if (op === "rotate") url = (await sharing.rotateShareLink(a, galleryId, id)).url;
    } else {
      if (op === "revoke") await sharing.revokeProofingSession(a, galleryId, id);
      if (op === "rotate") url = (await sharing.rotateProofingSession(a, galleryId, id)).url;
      if (op === "reopen") await reopenProofingSession(a, galleryId, id);
    }
    revalidatePath(`/admin/galleries/${galleryId}`);
    return { url };
  });
}

export async function replyAction(
  galleryId: string,
  clientId: string,
  photoId: string,
  _: unknown,
  form: FormData,
) {
  return runAction(async () => {
    await replyToClient(await admin(), galleryId, clientId, photoId, str(form, "body") ?? "");
    revalidatePath(`/admin/galleries/${galleryId}/clients/${clientId}`);
  });
}

/* Settings -------------------------------------------------------------------------------- */

export async function brandingAction(_: unknown, form: FormData) {
  return runAction(async () => {
    await updateBranding(await admin(), {
      studioName: str(form, "studioName") ?? "",
      contactEmail: str(form, "contactEmail"),
      websiteUrl: str(form, "websiteUrl"),
      websiteLinkLabel: str(form, "websiteLinkLabel"),
      defaultTheme: (str(form, "defaultTheme") ?? "monograph") as "monograph",
      accent: str(form, "accent"),
      fontPairing: (str(form, "fontPairing") || undefined) as "classic" | undefined,
      showCredit: form.get("showCredit") === "on",
      defaultDownloadPolicy: (str(form, "defaultDownloadPolicy") ?? "web") as "web",
    });
    revalidatePath("/admin", "layout");
  }, "Saved");
}

export async function watermarkAction(_: unknown, form: FormData) {
  return runAction(async () => {
    await updateWatermark(await admin(), {
      text: str(form, "text"),
      useLogo: form.get("useLogo") === "on",
      position: (str(form, "position") ?? "tiled") as "tiled",
      opacity: Number(str(form, "opacity") ?? 0.35),
    });
    revalidatePath("/admin/settings");
  }, "Saved. Galleries with watermarks are being updated.");
}

export async function brandAssetAction(kind: "logo" | "favicon", _: unknown, form: FormData) {
  return runAction(
    async () => {
      const a = await admin();
      if (form.get("remove") === "1") {
        await removeBrandAsset(a, kind);
      } else {
        const file = form.get("file");
        if (!(file instanceof File) || file.size === 0)
          throw new AppError("validation", "Choose an image first.");
        await uploadBrandAsset(a, kind, Buffer.from(await file.arrayBuffer()));
      }
      revalidatePath("/admin/settings");
    },
    kind === "logo" ? "Logo updated" : "Icon updated",
  );
}

export async function modulesAction(_: unknown, form: FormData) {
  return runAction(async () => {
    await updateModules(await admin(), {
      commerce: form.get("commerce") === "on",
      currency: str(form, "currency") ?? "usd",
    });
    revalidatePath("/admin", "layout");
  }, "Saved");
}

export async function inviteAdminAction(_: unknown, form: FormData) {
  return runAction(async () => {
    const { token } = await inviteAdmin(await admin(), {
      email: str(form, "email") ?? "",
      role: "admin",
    });
    revalidatePath("/admin/settings");
    return { url: `${env().APP_URL}/admin/invite/${token}` };
  });
}

export async function adminOpAction(op: "revokeInvite" | "disable" | "enable", id: string) {
  return runAction(async () => {
    const a = await admin();
    if (op === "revokeInvite") await revokeInvite(a, id);
    else await setAdminDisabled(a, id, op === "disable");
    revalidatePath("/admin/settings");
  });
}

export async function changePasswordAction(_: unknown, form: FormData) {
  return runAction(async () => {
    const session = await changePassword(
      await admin(),
      { current: str(form, "current") ?? "", next: str(form, "next") ?? "" },
      await requestContext(),
    );
    await setCookie(adminCookieName(), session.token, session.expiresAt);
  }, "Password changed. Other devices were signed out.");
}

/* Two-step sign-in ------------------------------------------------------------------------ */

export async function twoFactorBeginAction() {
  return runAction(async () => beginTwoFactor(await admin()));
}

export async function twoFactorConfirmAction(_: unknown, form: FormData) {
  return runAction(async () => {
    const r = await confirmTwoFactor(await admin(), str(form, "code") ?? "");
    revalidatePath("/admin/settings");
    return r;
  });
}

export async function twoFactorDisableAction(_: unknown, form: FormData) {
  return runAction(async () => {
    await disableTwoFactor(await admin(), {
      password: str(form, "password") ?? "",
      code: str(form, "code") ?? "",
    });
    revalidatePath("/admin/settings");
  }, "Two-step sign-in is off.");
}

export async function twoFactorCodesAction(_: unknown, form: FormData) {
  return runAction(async () => regenerateRecoveryCodes(await admin(), str(form, "code") ?? ""));
}

/* Commerce -------------------------------------------------------------------------------- */

export async function createProductAction(_: unknown, form: FormData) {
  return runAction(async () => {
    await createProduct(await admin(), {
      name: str(form, "name") ?? "",
      kind: (str(form, "kind") ?? "photo_download") as "photo_download",
      quality: (str(form, "quality") ?? "web") as "web",
      price: Number(str(form, "price") ?? 0),
      galleryId: str(form, "galleryId") || null,
    });
    revalidatePath("/admin/orders");
  }, "Product added");
}

export async function productActiveAction(id: string, active: boolean) {
  return runAction(async () => {
    await setProductActive(await admin(), id, active);
    revalidatePath("/admin/orders");
  });
}
