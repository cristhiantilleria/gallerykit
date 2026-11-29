import "server-only";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectsCommand,
  GetBucketCorsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Readable } from "node:stream";
import type { CorsRule, Part, PutOptions, SignedGetOptions, Storage } from "./types";

type S3Config = {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
};

const MIN_PART = 8 * 1024 * 1024;

export class S3Storage implements Storage {
  readonly driver = "s3" as const;
  readonly browserOrigin: string;
  private client: S3Client;
  private bucket: string;

  constructor(cfg: S3Config) {
    this.bucket = cfg.bucket;
    this.client = new S3Client({
      region: cfg.region,
      endpoint: cfg.endpoint,
      forcePathStyle: cfg.forcePathStyle,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
      // Presigned browser uploads must not require checksum headers the browser won't send.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    const endpoint = new URL(cfg.endpoint ?? `https://s3.${cfg.region}.amazonaws.com`);
    this.browserOrigin = cfg.forcePathStyle
      ? endpoint.origin
      : `${endpoint.protocol}//${cfg.bucket}.${endpoint.host}`;
  }

  async corsRules(): Promise<CorsRule[] | null> {
    try {
      const res = await this.client.send(new GetBucketCorsCommand({ Bucket: this.bucket }));
      return (res.CORSRules ?? []).map((r) => ({
        origins: r.AllowedOrigins ?? [],
        methods: (r.AllowedMethods ?? []).map((m) => m.toUpperCase()),
        exposeHeaders: (r.ExposeHeaders ?? []).map((h) => h.toLowerCase()),
      }));
    } catch (err) {
      // "NoSuchCORSConfiguration" means none is set; other errors mean we can't tell.
      if ((err as { name?: string }).name === "NoSuchCORSConfiguration") return [];
      return null;
    }
  }

  async put(key: string, body: Buffer, opts: PutOptions) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: opts.contentType,
        CacheControl: opts.cacheControl,
      }),
    );
  }

  async putStream(key: string, body: Readable, opts: PutOptions): Promise<number> {
    const { UploadId } = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: opts.contentType,
        CacheControl: opts.cacheControl,
      }),
    );
    const parts: { PartNumber: number; ETag: string }[] = [];
    let buffered: Buffer[] = [];
    let bufferedBytes = 0;
    let total = 0;
    const flush = async () => {
      const PartNumber = parts.length + 1;
      const res = await this.client.send(
        new UploadPartCommand({
          Bucket: this.bucket,
          Key: key,
          UploadId,
          PartNumber,
          Body: Buffer.concat(buffered),
        }),
      );
      parts.push({ PartNumber, ETag: res.ETag! });
      buffered = [];
      bufferedBytes = 0;
    };
    try {
      for await (const chunk of body) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        buffered.push(buf);
        bufferedBytes += buf.length;
        total += buf.length;
        if (bufferedBytes >= MIN_PART * 2) await flush();
      }
      if (bufferedBytes > 0 || parts.length === 0) await flush();
      await this.client.send(
        new CompleteMultipartUploadCommand({
          Bucket: this.bucket,
          Key: key,
          UploadId,
          MultipartUpload: { Parts: parts },
        }),
      );
      return total;
    } catch (err) {
      await this.abortMultipart(key, UploadId!).catch(() => {});
      throw err;
    }
  }

  async getStream(key: string) {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return res.Body as Readable;
  }

  async getRange(key: string, start: number, endInclusive: number) {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Range: `bytes=${start}-${endInclusive}`,
      }),
    );
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  async getBuffer(key: string) {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  async head(key: string) {
    try {
      const res = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: res.ContentLength ?? 0 };
    } catch (err) {
      if (
        (err as { name?: string }).name === "NotFound" ||
        (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404
      )
        return null;
      throw err;
    }
  }

  async delete(keys: string[]) {
    for (let i = 0; i < keys.length; i += 1000) {
      const batch = keys.slice(i, i + 1000);
      if (batch.length)
        await this.client.send(
          new DeleteObjectsCommand({
            Bucket: this.bucket,
            Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
          }),
        );
    }
  }

  async *list(prefix: string) {
    let ContinuationToken: string | undefined;
    do {
      const res = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken }),
      );
      for (const o of res.Contents ?? [])
        yield { key: o.Key!, size: o.Size ?? 0, lastModified: o.LastModified ?? new Date(0) };
      ContinuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (ContinuationToken);
  }

  async signedGetUrl(key: string, opts: SignedGetOptions) {
    const signedAt = opts.signedAt ?? new Date();
    const expiresIn = Math.max(
      60,
      Math.min(7 * 24 * 3600, Math.floor((opts.expiresAt.getTime() - signedAt.getTime()) / 1000)),
    );
    const cmd = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseCacheControl: opts.cacheControl,
      ResponseContentDisposition: opts.downloadName
        ? contentDisposition(opts.downloadName)
        : undefined,
    });
    return getSignedUrl(this.client, cmd, { expiresIn, signingDate: signedAt });
  }

  async createMultipart(key: string, contentType: string) {
    const res = await this.client.send(
      new CreateMultipartUploadCommand({ Bucket: this.bucket, Key: key, ContentType: contentType }),
    );
    return res.UploadId!;
  }

  signedPartUrl(key: string, uploadId: string, partNumber: number, expiresInSeconds: number) {
    return getSignedUrl(
      this.client,
      new UploadPartCommand({
        Bucket: this.bucket,
        Key: key,
        UploadId: uploadId,
        PartNumber: partNumber,
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  async listParts(key: string, uploadId: string) {
    const parts: Part[] = [];
    let PartNumberMarker: string | undefined;
    do {
      const res = await this.client.send(
        new ListPartsCommand({
          Bucket: this.bucket,
          Key: key,
          UploadId: uploadId,
          PartNumberMarker,
        }),
      );
      for (const p of res.Parts ?? [])
        parts.push({ partNumber: p.PartNumber!, etag: p.ETag!, size: p.Size ?? 0 });
      PartNumberMarker = res.IsTruncated ? res.NextPartNumberMarker : undefined;
    } while (PartNumberMarker);
    return parts;
  }

  async completeMultipart(key: string, uploadId: string, parts: Part[]) {
    await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
      }),
    );
  }

  async abortMultipart(key: string, uploadId: string) {
    await this.client.send(
      new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId }),
    );
  }

  async listMultipartUploads(prefix: string) {
    const res = await this.client.send(
      new ListMultipartUploadsCommand({ Bucket: this.bucket, Prefix: prefix }),
    );
    return (res.Uploads ?? []).map((u) => ({
      key: u.Key!,
      uploadId: u.UploadId!,
      initiated: u.Initiated ?? new Date(0),
    }));
  }
}

export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
