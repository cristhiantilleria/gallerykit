# Media Processing and Delivery Strategy

Decided before implementation, as required, so it works on every supported deployment target.

## Storage layout (one private bucket)

```
originals/{galleryId}/{photoId}/{random}.{ext}     never served from app origin; signed GET only
derivatives/{photoId}/{kind}.{format}               re-encoded, metadata-stripped
archives/{archiveId}/part-{n}.zip                   bulk downloads, lifecycle-expired
brand/{assetId}.{ext}                               logos, favicons
```

Keys are server-generated. Unguessable names are defence in depth only; authorization never
depends on key secrecy. The bucket is private (no public ACLs). A lifecycle rule (documented per
provider) aborts incomplete multipart uploads after 2 days and expires `archives/` after 14 days.

## Upload flow (direct to storage)

1. Admin selects files/folders. The client filters by extension and size _for UX only_.
2. `createUploadBatch(galleryId, files[{name,size,type,lastModified}])` → server validates admin
   can edit the gallery, enforces max file size (default 100 MB, configurable) and count, creates
   `uploads` rows with server-generated keys, starts S3 multipart uploads.
3. Client uploads **parts** (8 MB, or larger for huge files) with presigned `UploadPart` URLs.
   - Bounded concurrency: 3 files × 2 parts in flight (configurable). Prevents saturating
     residential upstream and browser connection limits.
   - Progress via `XMLHttpRequest.upload.onprogress` per part, aggregated per file and batch.
   - Cancel: `AbortController` per file; server `AbortMultipartUpload` on cancel.
   - Retry: per part, exponential backoff with jitter, max 5 attempts; presigned URLs refreshed
     when expired. Offline detection pauses the queue.
4. Client calls `completeUpload(uploadId)`. The server calls `ListParts` itself (does not trust
   client ETags), completes the multipart upload, then `HeadObject` to confirm the object exists,
   its size matches the declared size and the limit, and it belongs to this upload's key.
5. Server creates the `photos` row (`pending`) and enqueues `photo.process` with
   `idempotency_key = photo:{photoId}:process:v1`.

**Resume after interruption.** The batch id is kept in `localStorage`. On return, the admin sees
"Upload interrupted — 412 of 1,200 files remaining" and re-selects the same folder. Files are
matched by fingerprint; for partially uploaded files the client asks the server for `ListParts`
and uploads only missing parts. Uploads untouched for 48 h become `expired` and are cleaned up.

**Bucket CORS** must allow `PUT` from `APP_URL` and expose `ETag`. The System page tests it.

## iPhone HEIC

No HEVC decoder ships with GalleryKit (patent licensing risk for a commercial product). The
uploader converts `.heic/.heif` files to high-quality JPEG in the browser with
`createImageBitmap` (which uses the operating system's decoder, e.g. Apple's in Safari), applying
orientation, then uploads the JPEG. Browsers that can't decode HEIC show instructions instead.
Trade-off: camera metadata isn't carried over. iPhones uploading from Safari usually send JPEG
already.

## Processing pipeline (`photo.process` job)

| Step     | Detail                                                                                                                                                                                                                                                                                                                  |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sniff    | Range-GET the first 64 KB; check magic bytes. Allowed: JPEG, PNG, TIFF, WebP. Anything else → `rejected` with a reason the admin can read. Browser-provided MIME type is ignored.                                                                                                                                       |
| Decode   | sharp with `limitInputPixels` (default 200 MP), `sequentialRead`, `failOn: 'error'`. Decompression bombs and corrupt files are rejected, not retried.                                                                                                                                                                   |
| Orient   | `.rotate()` applies EXIF orientation; stored width/height are post-rotation.                                                                                                                                                                                                                                            |
| Color    | Convert to sRGB using the embedded ICC profile (`.toColorspace('srgb')`) and embed a compact sRGB profile in derivatives (`.withIccProfile('srgb')`). Originals are never modified.                                                                                                                                     |
| Metadata | Derivatives carry **no** EXIF/XMP/IPTC (GPS, serials, owner names removed). An allow-list of public EXIF fields is stored in the DB for optional display. Optional: copyright string written to derivatives from settings.                                                                                              |
| Variants | `thumb` 480px (long edge), `w1024`, `w1600`, `w2400` as WebP (quality 80, effort 4); `social` 1200px JPEG for Open Graph/email; `download` 2048px JPEG for "web size" downloads; ~24px blurred placeholder stored inline in DB. Never upscale. _(As built; Phase 0 proposed a w640 WebP instead of the download JPEG.)_ |
| Write    | `PutObject` each variant with `Cache-Control: private, max-age=31536000, immutable` (object keys change if content changes). Upsert `photo_variants`.                                                                                                                                                                   |
| Finish   | Mark `ready`, bump gallery `content_version`, write audit entry.                                                                                                                                                                                                                                                        |

**Idempotency.** Variant keys are deterministic; re-running overwrites the same objects and
upserts the same rows. A job that crashed mid-way is safe to retry.

**Bounded retries.** Transient errors (network, 5xx, timeouts): retry with backoff, max 5
attempts, then `dead` and the photo shows _failed — retry_ in admin. Permanent errors (invalid
format, bomb): no retry, photo `rejected`.

**Resource limits.** `sharp.concurrency(1)` per job and job concurrency 2 by default in worker
mode (≈ 1–1.5 GB RAM for 50 MP files); `sharp.cache(false)` in long-running workers; per-job
timeout. In tick mode, one job at a time with the remaining time budget checked before starting.

**Measured (development laptop, Apple Silicon):** ~1.2–1.5 s per 6–8 MP JPEG for all six variants.
Larger files (24–45 MP) on a 2-vCPU VPS are still an unverified estimate of ~2–4 s each → a
1,000-photo wedding in roughly 20–60 min at concurrency 2.

## Watermarked previews

Galleries with **Watermark previews** on get a second preview set (`wm_thumb`, `wm_w1024`,
`wm_w1600`, `wm_w2400`) rendered from the original with the studio's style (text or logo; tiled,
centre or corner; opacity) composited by sharp. Keys include a hash of the style, so a style change
produces new objects (old ones are deleted) and never serves a stale cached image.

- Clients of a watermarked gallery only ever receive `wm_*` URLs. A photo whose watermarked
  versions aren't rendered yet has **no image** rather than a clean fallback.
- Downloads permitted by the gallery/link and purchased downloads are delivered clean.
- Link previews (Open Graph) omit the cover image for watermarked galleries.
- Turning watermarks on queues `gallery.watermark`, which queues `photo.watermark` per photo;
  changing the style in Settings re-queues every watermarked gallery. The editor shows progress.
- Text is rendered with librsvg; the Docker image installs DejaVu fonts so text renders on Linux.

## Orphaned-file cleanup (`maintenance.cleanup`, hourly)

- Abort multipart uploads with no `uploads` row or expired rows (`ListMultipartUploads`).
- Delete `originals/` objects whose upload never reached `verified` after 48 h.
- Hard-delete photos soft-deleted > 30 days ago: originals, variants, DB rows (batched).
- Delete `archives/` parts for `stale`/expired archives.
- Remove old `rate_limits` windows, expired sessions, finished jobs older than 30 days.
- Weekly reconciliation job reports (does not delete) bucket objects unknown to the DB.

## Delivery

- **Never through the Next.js image optimizer.** Gallery media uses `<img srcset sizes>` with
  pre-generated widths (`next/image` only with `unoptimized`). No private bytes enter a shared
  cache; no optimizer billing on Vercel.
- **Signed URLs issued at render time.** When a gallery page (or a paginated chunk via server
  action) renders, the server runs the policy check once, then signs a GET URL per variant.
  Signing is local HMAC (no network call), so thousands of thumbnails cost nothing extra.
- **Cache-friendly signatures.** Expiry is rounded to fixed windows (e.g., signed at the start of
  a 1-hour window, valid 2 hours) so URLs are stable across reloads and browsers cache images.
  Signed responses set `response-cache-control=private, max-age=3600`.
- **Revocation latency** is therefore bounded by the URL TTL (≤ 2 h for previews, 10 min for
  originals). Documented. Revoked visitors lose page access immediately.
- **Originals and full-res downloads**: `GET /d/{photoId}?quality=original` → policy check →
  `302` to a 10-minute signed URL with `response-content-disposition=attachment`. The redirect
  response itself is `Cache-Control: no-store`.
- Public galleries use the same mechanism (simplest single path). A later optimization may serve
  public derivatives through a CDN-cached public prefix.

## Bulk downloads (ADR-0006)

- Archives are **pre-built and split** into parts of ≤ 2 GB (configurable), each built by its own
  job: stream originals from the bucket into a ZIP (STORE, no compression — JPEGs don't compress)
  and multipart-upload the result back to the bucket. Each part fits a serverless invocation.
- Keyed by gallery `content_version`, so repeated downloads of an unchanged gallery reuse the
  same archive; any change marks archives `stale`.
- The client sees "Preparing your download (3 of 9 parts ready)"; parts download individually
  via signed URLs as they become ready, and an email (if SMTP) is sent when all are ready.
- Small scopes (≤ 50 photos and ≤ 500 MB, e.g., a selection) use the same path with one part.
- A streaming on-the-fly ZIP for Node hosts is a possible later optimization, not v1.

## Deployment compatibility of the media design

| Concern        | Docker/Node (worker)                                                         | Vercel (tick)                                                                                         |
| -------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Upload size    | Unlimited (direct to bucket)                                                 | Unlimited (direct to bucket)                                                                          |
| Processing     | Continuous, concurrency N (`worker`), or inside the web process (`embedded`) | Per-minute cron ticks + kick after upload completion; ~1 job at a time per invocation                 |
| Bulk ZIP       | Part jobs                                                                    | Part jobs (each ≤ 2 GB fits the duration limit at bucket-to-function bandwidth; to verify in Phase 6) |
| Bandwidth cost | Media never passes through the app                                           | Same                                                                                                  |
