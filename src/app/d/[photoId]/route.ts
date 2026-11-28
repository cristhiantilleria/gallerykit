import { NextResponse } from "next/server";
import { isUuid } from "@/server/ids";
import { getGallery } from "@/server/services/galleries";
import { photoDownloadUrl } from "@/server/services/downloads";
import { db, t } from "@/server/db";
import { eq } from "drizzle-orm";
import { galleryActor } from "@/web/actor";
import { handle } from "@/web/api";

/** Authorizes a single-photo download, then redirects to a 10-minute signed URL. */
export const GET = handle(
  async (request: Request, ctx: { params: Promise<{ photoId: string }> }) => {
    const { photoId } = await ctx.params;
    if (!isUuid(photoId)) return new NextResponse("Not found", { status: 404 });
    const url = new URL(request.url);
    const quality = url.searchParams.get("q") === "original" ? "original" : "web";
    const [photo] = await db()
      .select({ galleryId: t.photos.galleryId })
      .from(t.photos)
      .where(eq(t.photos.id, photoId));
    if (!photo) return new NextResponse("Not found", { status: 404 });
    const gallery = await getGallery(photo.galleryId).catch(() => null);
    if (!gallery) return new NextResponse("Not found", { status: 404 });
    const actor = await galleryActor(gallery.id);
    const target = await photoDownloadUrl(actor, photoId, quality, url.searchParams.get("g"));
    return NextResponse.redirect(target, { status: 302, headers: { "Cache-Control": "no-store" } });
  },
);
