import { Readable } from "node:stream";
import { storage } from "@/integrations/storage";
import type { LocalStorage } from "@/integrations/storage/local";

/**
 * Serves the local development/demo storage driver's signed URLs (GET objects, PUT upload
 * parts). Returns 404 when the S3 driver is in use.
 */
function local(): LocalStorage | null {
  const s = storage();
  return s.driver === "local" ? (s as LocalStorage) : null;
}

export async function GET(request: Request) {
  const s = local();
  const params = s?.verify(new URL(request.url).searchParams);
  if (!s || !params || params.op !== "get") return new Response("Not found", { status: 404 });
  const key = params.k!;
  const head = await s.head(key);
  if (!head) return new Response("Not found", { status: 404 });
  const meta = await s.meta(key);
  const headers = new Headers({
    "Content-Type": meta?.contentType ?? "application/octet-stream",
    "Content-Length": String(head.size),
    "Cache-Control": params.c ?? "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  });
  if (params.d) headers.set("Content-Disposition", params.d);
  const stream = Readable.toWeb((await s.getStream(key)) as Readable) as ReadableStream;
  return new Response(stream, { headers });
}

export async function PUT(request: Request) {
  const s = local();
  const params = s?.verify(new URL(request.url).searchParams);
  if (!s || !params || params.op !== "part") return new Response("Forbidden", { status: 403 });
  const body = Buffer.from(await request.arrayBuffer());
  const etag = await s.writePart(params.k!, params.u!, Number(params.p), body);
  return new Response(null, {
    status: 200,
    headers: { ETag: etag, "Access-Control-Expose-Headers": "ETag" },
  });
}
