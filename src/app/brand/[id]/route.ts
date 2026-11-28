import { Readable } from "node:stream";
import { storage } from "@/integrations/storage";
import { isUuid } from "@/server/ids";
import { brandAsset } from "@/server/services/studio";

/** Logos and icons are public by design: they appear on every client page. */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const asset = await brandAsset(id);
  if (!asset) return new Response("Not found", { status: 404 });
  const stream = Readable.toWeb(
    (await storage().getStream(asset.storageKey)) as Readable,
  ) as ReadableStream;
  return new Response(stream, {
    headers: {
      "Content-Type": asset.mimeType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
