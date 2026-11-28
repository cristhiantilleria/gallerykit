import { describe, expect, it } from "vitest";
import {
  canDownload,
  canViewGallery,
  canViewPhoto,
  downloadAllowance,
  canChangeSelections,
  type Actor,
  type GalleryForPolicy,
} from "@/server/policy";

const gallery = (over: Partial<GalleryForPolicy> = {}): GalleryForPolicy => ({
  id: "g1",
  status: "published",
  visibility: "unlisted",
  downloadPolicy: "original",
  expiresAt: null,
  deletedAt: null,
  ...over,
});
const photo = {
  galleryId: "g1",
  hidden: false,
  restricted: false,
  status: "ready",
  deletedAt: null,
};
const admin: Actor = { kind: "admin", userId: "u", role: "admin", sessionId: "s", name: "A" };
const anon: Actor = { kind: "anonymous" };
const share = (over = {}): Actor => ({
  kind: "visitor",
  sessionId: "v",
  galleryId: "g1",
  unlocked: true,
  grant: { type: "share", shareLinkId: "l", allowDownloads: "web", ...over },
});
const client = (over = {}): Actor => ({
  kind: "visitor",
  sessionId: "v",
  galleryId: "g1",
  unlocked: true,
  grant: {
    type: "proofing",
    proofingSessionId: "c1",
    clientName: "Anna",
    canFavorite: true,
    canComment: true,
    downloadPolicy: "original",
    selectionLimit: null,
    status: "active",
    ...over,
  },
});

describe("gallery access", () => {
  it("admins see any non-deleted gallery, including drafts", () => {
    expect(canViewGallery(admin, gallery({ status: "draft" }))).toBe(true);
    expect(canViewGallery(admin, gallery({ deletedAt: new Date() }))).toBe(false);
  });
  it("anonymous visitors only see published public galleries", () => {
    expect(canViewGallery(anon, gallery({ visibility: "public" }))).toBe(true);
    expect(canViewGallery(anon, gallery())).toBe(false);
    expect(canViewGallery(anon, gallery({ visibility: "public", status: "draft" }))).toBe(false);
  });
  it("share links open unlisted galleries but not private ones", () => {
    expect(canViewGallery(share(), gallery())).toBe(true);
    expect(canViewGallery(share(), gallery({ visibility: "private" }))).toBe(false);
    expect(canViewGallery(client(), gallery({ visibility: "private" }))).toBe(true);
  });
  it("a visitor grant only works for its own gallery and once unlocked", () => {
    expect(canViewGallery(share(), gallery({ id: "other" }))).toBe(false);
    expect(
      canViewGallery(
        { ...(share() as Extract<Actor, { kind: "visitor" }>), unlocked: false },
        gallery(),
      ),
    ).toBe(false);
  });
  it("expired or archived galleries are closed to visitors", () => {
    expect(canViewGallery(client(), gallery({ expiresAt: new Date(Date.now() - 1000) }))).toBe(
      false,
    );
    expect(canViewGallery(client(), gallery({ status: "archived" }))).toBe(false);
  });
});

describe("photo access", () => {
  it("hidden photos are admin-only", () => {
    expect(canViewPhoto(client(), gallery(), { ...photo, hidden: true })).toBe(false);
    expect(canViewPhoto(admin, gallery(), { ...photo, hidden: true })).toBe(true);
  });
  it("restricted photos are visible only to listed clients", () => {
    const p = { ...photo, restricted: true };
    expect(canViewPhoto(client(), gallery(), p, ["c1"])).toBe(true);
    expect(canViewPhoto(client({ proofingSessionId: "c2" }), gallery(), p, ["c1"])).toBe(false);
    expect(canViewPhoto(share(), gallery(), p, ["c1"])).toBe(false);
  });
  it("photos from another gallery are never visible", () => {
    expect(canViewPhoto(admin, gallery(), { ...photo, galleryId: "other" })).toBe(false);
  });
});

describe("downloads", () => {
  it("is the stricter of the gallery and the grant", () => {
    expect(downloadAllowance(share(), gallery())).toBe("web");
    expect(downloadAllowance(client(), gallery({ downloadPolicy: "web" }))).toBe("web");
    expect(downloadAllowance(client({ downloadPolicy: "none" }), gallery())).toBe("none");
  });
  it("never gives originals to anonymous visitors of public galleries", () => {
    expect(downloadAllowance(anon, gallery({ visibility: "public" }))).toBe("web");
  });
  it("purchases unlock quality the grant doesn't allow", () => {
    expect(canDownload(share({ allowDownloads: "none" }), gallery(), "original")).toBe(false);
    expect(canDownload(share({ allowDownloads: "none" }), gallery(), "original", "original")).toBe(
      true,
    );
  });
});

describe("proofing", () => {
  it("locks selections after submission", () => {
    expect(canChangeSelections(client(), gallery())).toBe(true);
    expect(canChangeSelections(client({ status: "submitted" }), gallery())).toBe(false);
    expect(canChangeSelections(share(), gallery())).toBe(false);
  });
});
