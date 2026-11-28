import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { hmac, safeEqual } from "@/server/crypto";
import { contentDisposition } from "./s3";
import type { Part, PutOptions, SignedGetOptions, Storage } from "./types";

/**
 * Filesystem storage for development, tests and the demo. Mimics S3 semantics including
 * presigned URLs (HMAC-signed, served by /api/storage/local) and multipart uploads.
 * Not supported in production (env validation refuses it).
 */
export class LocalStorage implements Storage {
  readonly driver = "local" as const;
  readonly browserOrigin: string;
  private root: string;

  constructor(
    root: string,
    private appUrl: string,
    private secret: string,
  ) {
    this.root = resolve(root);
    this.browserOrigin = new URL(appUrl).origin;
  }

  /** Resolves a key to a path, refusing traversal outside the root. */
  path(key: string): string {
    if (!/^[A-Za-z0-9/_.\-]+$/.test(key) || key.includes(".."))
      throw new Error(`Invalid storage key: ${key}`);
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw new Error("Invalid storage key");
    return p;
  }

  private mpuDir(uploadId: string) {
    if (!/^[a-f0-9-]{36}$/.test(uploadId)) throw new Error("Invalid upload id");
    return join(this.root, ".multipart", uploadId);
  }

  async put(key: string, body: Buffer, opts: PutOptions) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
    await writeFile(`${p}.meta`, JSON.stringify(opts));
  }

  async putStream(key: string, body: Readable, opts: PutOptions) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await pipeline(body, createWriteStream(p));
    await writeFile(`${p}.meta`, JSON.stringify(opts));
    return (await stat(p)).size;
  }

  async getStream(key: string) {
    return createReadStream(this.path(key));
  }

  async getRange(key: string, start: number, endInclusive: number) {
    const fh = await open(this.path(key), "r");
    try {
      const len = endInclusive - start + 1;
      const buf = Buffer.alloc(len);
      const { bytesRead } = await fh.read(buf, 0, len, start);
      return buf.subarray(0, bytesRead);
    } finally {
      await fh.close();
    }
  }

  getBuffer(key: string) {
    return readFile(this.path(key));
  }

  async head(key: string) {
    try {
      return { size: (await stat(this.path(key))).size };
    } catch {
      return null;
    }
  }

  async meta(key: string): Promise<PutOptions | null> {
    try {
      return JSON.parse(await readFile(`${this.path(key)}.meta`, "utf8")) as PutOptions;
    } catch {
      return null;
    }
  }

  async delete(keys: string[]) {
    for (const k of keys) {
      await rm(this.path(k), { force: true });
      await rm(`${this.path(k)}.meta`, { force: true });
    }
  }

  async *list(prefix: string) {
    const walk = async function* (
      dir: string,
      root: string,
    ): AsyncGenerator<{ key: string; size: number; lastModified: Date }> {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const full = join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== ".multipart") yield* walk(full, root);
        } else if (!e.name.endsWith(".meta")) {
          const s = await stat(full);
          yield {
            key: full
              .slice(root.length + 1)
              .split(sep)
              .join("/"),
            size: s.size,
            lastModified: s.mtime,
          };
        }
      }
    };
    for await (const o of walk(this.root, this.root)) if (o.key.startsWith(prefix)) yield o;
  }

  sign(parts: Record<string, string>): string {
    const canonical = Object.keys(parts)
      .sort()
      .map((k) => `${k}=${parts[k]}`)
      .join("&");
    return hmac(this.secret, `local-storage:${canonical}`);
  }

  verify(params: URLSearchParams): Record<string, string> | null {
    const sig = params.get("s");
    if (!sig) return null;
    const parts: Record<string, string> = {};
    for (const [k, v] of params) if (k !== "s") parts[k] = v;
    if (!safeEqual(sig, this.sign(parts))) return null;
    if (!parts.e || Number(parts.e) < Date.now() / 1000) return null;
    return parts;
  }

  private url(parts: Record<string, string>) {
    const q = new URLSearchParams({ ...parts, s: this.sign(parts) });
    return `${this.appUrl}/api/storage/local?${q}`;
  }

  async signedGetUrl(key: string, opts: SignedGetOptions) {
    const parts: Record<string, string> = {
      op: "get",
      k: key,
      e: String(Math.floor(opts.expiresAt.getTime() / 1000)),
    };
    if (opts.downloadName) parts.d = contentDisposition(opts.downloadName);
    if (opts.cacheControl) parts.c = opts.cacheControl;
    return this.url(parts);
  }

  async createMultipart(key: string, contentType: string) {
    this.path(key);
    const id = randomUUID();
    await mkdir(this.mpuDir(id), { recursive: true });
    await writeFile(
      join(this.mpuDir(id), "info.json"),
      JSON.stringify({ key, contentType, initiated: new Date().toISOString() }),
    );
    return id;
  }

  async signedPartUrl(key: string, uploadId: string, partNumber: number, expiresInSeconds: number) {
    return this.url({
      op: "part",
      k: key,
      u: uploadId,
      p: String(partNumber),
      e: String(Math.floor(Date.now() / 1000) + expiresInSeconds),
    });
  }

  async writePart(
    key: string,
    uploadId: string,
    partNumber: number,
    body: Buffer,
  ): Promise<string> {
    const info = JSON.parse(await readFile(join(this.mpuDir(uploadId), "info.json"), "utf8")) as {
      key: string;
    };
    if (info.key !== key) throw new Error("Key mismatch");
    await writeFile(join(this.mpuDir(uploadId), `part-${partNumber}`), body);
    return `"${createHash("md5").update(body).digest("hex")}"`;
  }

  async listParts(_key: string, uploadId: string) {
    const dir = this.mpuDir(uploadId);
    const parts: Part[] = [];
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      const m = /^part-(\d+)$/.exec(name);
      if (!m) continue;
      const body = await readFile(join(dir, name));
      parts.push({
        partNumber: Number(m[1]),
        etag: `"${createHash("md5").update(body).digest("hex")}"`,
        size: body.length,
      });
    }
    return parts.sort((a, b) => a.partNumber - b.partNumber);
  }

  async completeMultipart(key: string, uploadId: string, parts: Part[]) {
    const dir = this.mpuDir(uploadId);
    const info = JSON.parse(await readFile(join(dir, "info.json"), "utf8")) as {
      contentType: string;
    };
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    const out = createWriteStream(p);
    for (const part of [...parts].sort((a, b) => a.partNumber - b.partNumber)) {
      await new Promise<void>((res, rej) => {
        const r = createReadStream(join(dir, `part-${part.partNumber}`));
        r.on("error", rej);
        r.on("end", () => res());
        r.pipe(out, { end: false });
      });
    }
    await new Promise<void>((res) => out.end(res));
    await writeFile(`${p}.meta`, JSON.stringify({ contentType: info.contentType }));
    await rm(dir, { recursive: true, force: true });
  }

  async abortMultipart(_key: string, uploadId: string) {
    await rm(this.mpuDir(uploadId), { recursive: true, force: true });
  }

  async listMultipartUploads(prefix: string) {
    const base = join(this.root, ".multipart");
    const out: { key: string; uploadId: string; initiated: Date }[] = [];
    for (const id of await readdir(base).catch(() => [] as string[])) {
      try {
        const info = JSON.parse(await readFile(join(base, id, "info.json"), "utf8")) as {
          key: string;
          initiated: string;
        };
        if (info.key.startsWith(prefix))
          out.push({ key: info.key, uploadId: id, initiated: new Date(info.initiated) });
      } catch {
        /* partially written; ignored */
      }
    }
    return out;
  }
}
