import type { Readable } from "node:stream";

export type PutOptions = { contentType: string; cacheControl?: string };
export type SignedGetOptions = {
  /** Absolute expiry. Callers round this to a window so URLs stay cache-stable (ADR-0004). */
  expiresAt: Date;
  signedAt?: Date;
  downloadName?: string;
  cacheControl?: string;
};
export type CorsRule = { origins: string[]; methods: string[]; exposeHeaders: string[] };
export type Part = { partNumber: number; etag: string; size: number };

/** Minimal object-storage contract. Implemented by the S3 adapter and the local dev driver. */
export interface Storage {
  readonly driver: "s3" | "local";
  /** Origin that browsers load media from and upload to (for CSP). */
  readonly browserOrigin: string;
  /** Bucket CORS rules, or null when the driver has none (local) or the provider won't say. */
  corsRules?(): Promise<CorsRule[] | null>;
  put(key: string, body: Buffer, opts: PutOptions): Promise<void>;
  /** Streams an object of unknown length into storage (used for ZIP archives). */
  putStream(key: string, body: Readable, opts: PutOptions): Promise<number>;
  getStream(key: string): Promise<Readable>;
  getRange(key: string, start: number, endInclusive: number): Promise<Buffer>;
  getBuffer(key: string): Promise<Buffer>;
  head(key: string): Promise<{ size: number } | null>;
  delete(keys: string[]): Promise<void>;
  list(prefix: string): AsyncIterable<{ key: string; size: number; lastModified: Date }>;
  signedGetUrl(key: string, opts: SignedGetOptions): Promise<string>;
  createMultipart(key: string, contentType: string): Promise<string>;
  signedPartUrl(
    key: string,
    uploadId: string,
    partNumber: number,
    expiresInSeconds: number,
  ): Promise<string>;
  listParts(key: string, uploadId: string): Promise<Part[]>;
  completeMultipart(key: string, uploadId: string, parts: Part[]): Promise<void>;
  abortMultipart(key: string, uploadId: string): Promise<void>;
  listMultipartUploads(
    prefix: string,
  ): Promise<{ key: string; uploadId: string; initiated: Date }[]>;
}
