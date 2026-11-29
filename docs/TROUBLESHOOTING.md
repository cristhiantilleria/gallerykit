# Troubleshooting

Start with Admin → **System**: every check explains what to do. Below are the common cases.

### The server won't start: "GalleryKit configuration is invalid"

The message lists each missing or invalid variable. Compare with `.env.example` and
[CONFIGURATION.md](CONFIGURATION.md). In production, `STORAGE_DRIVER=local` is refused on purpose.

### `/setup` shows "page not found"

Either an owner already exists (setup closes permanently), or `GALLERYKIT_BOOTSTRAP_SECRET` isn't
set. Use the sign-in page, or `pnpm gk:reset-password <email>` if the password is lost.

### Uploads fail immediately with a network error

Almost always bucket **CORS**. The bucket must allow `PUT` and `GET` from exactly your `APP_URL`
origin and expose the `ETag` header ([INSTALL.md § Set up the bucket](INSTALL.md#set-up-the-bucket)).
In the browser's developer tools, a CORS error on a request to the bucket confirms it.

### Uploads finish but photos stay "Preparing…"

The job runner isn't running. System → _Photo processing_ shows when it last ran.

- `worker` mode: start `pnpm worker` / the worker container.
- `tick` mode: check the cron calls `/api/jobs/tick` with `Authorization: Bearer $CRON_SECRET`.
- `embedded` mode: restart the web server.

### "Couldn't process" / "The file couldn't be read"

The file isn't a JPEG, PNG, TIFF or WebP image, is corrupt, or is over 200 megapixels. RAW files
aren't supported — export JPEGs from your editing software. Select the photo and press
**Retry** after fixing a transient problem (e.g. storage outage).

### "This browser can't read iPhone HEIC photos"

GalleryKit converts iPhone HEIC photos to JPEG in the browser using the computer's own decoder
(no HEVC decoder is shipped, to avoid patent licensing). Safari on macOS and iOS can do this; other
browsers can't. Upload from Safari, or export the photos as JPEG first (Photos → File → Export).
Converted photos don't keep camera details such as the date taken.

### Clients see "This gallery isn't available"

The link was turned off or replaced, the gallery is archived, expired, or still a draft, or the
gallery is "Only named clients" and they're using a guest link. Make a **New link** from the
gallery's Sharing panel.

### Images don't load, but pages do

The browser can't reach the bucket's signed URLs: check `S3_ENDPOINT`, that the bucket exists, and
that the system clock is correct (signed URLs are time-based).

### Payments succeed but the order says "Confirming your payment…"

Stripe isn't reaching the webhook. In Stripe → Webhooks check the endpoint URL and recent
deliveries; confirm `STRIPE_WEBHOOK_SECRET` matches. Stripe retries failed deliveries, and
fulfillment is safe to repeat.

### Emails don't arrive

System → **Run full check** verifies the SMTP connection. Check the sender domain's SPF/DKIM.
Clients' links can always be copied from the Share dialog instead.

### Local development: "unnamed prepared statement does not exist" or similar

The PGlite dev database (`pnpm db:dev`) serves one Postgres session. Set `DATABASE_POOL_MAX=1`
and `JOB_RUNNER_MODE=embedded` (as in `.env.example`) so only one connection uses it, or use a
real PostgreSQL server.
