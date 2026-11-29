import sharp from "sharp";
import { watermarkContext } from "@/server/media/process";
import { watermarkOverlay } from "@/server/media/watermark";
import { currentAdmin } from "@/web/actor";

/** A sample image stamped with the studio's current watermark, for the Settings preview. */
export async function GET() {
  if (!(await currentAdmin())) return new Response("Not found", { status: 404 });
  const width = 900;
  const height = 600;
  const sample = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#cfd8dc"/><stop offset=".55" stop-color="#8d6e63"/><stop offset="1" stop-color="#263238"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
  );
  const ctx = await watermarkContext();
  const overlay = await watermarkOverlay(width, height, ctx.style, ctx.studioName, ctx.logo);
  const png = await sharp(sample).composite([overlay]).webp({ quality: 85 }).toBuffer();
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/webp", "Cache-Control": "private, no-store" },
  });
}
