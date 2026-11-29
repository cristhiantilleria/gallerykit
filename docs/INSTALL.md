# Installing GalleryKit

GalleryKit needs three things you control:

|                                                       | Required | Notes                                                                                |
| ----------------------------------------------------- | -------- | ------------------------------------------------------------------------------------ |
| A server or platform that runs Node.js 24 (or Docker) | Yes      | VPS, container platform, or Vercel                                                   |
| PostgreSQL 16+                                        | Yes      | Bundled in the Docker setup, or any managed Postgres                                 |
| An S3-compatible bucket                               | Yes      | Cloudflare R2 recommended (no download fees); Backblaze B2, AWS S3, Wasabi also work |
| A domain or subdomain                                 | Yes      | e.g. `gallery.example.com` — see [DOMAINS.md](DOMAINS.md)                            |
| Stripe account                                        | Optional | Only to sell downloads                                                               |
| SMTP credentials                                      | Optional | Only to email links automatically                                                    |

Pick one path:

- [A. Docker Compose on a VPS](#a-docker-compose-on-a-vps-recommended) — recommended
- [B. Plain Node.js](#b-plain-nodejs)
- [C. Vercel](#c-vercel)
- [D. Container platforms (Railway, Render, Fly.io, Coolify)](#d-container-platforms)

Then: [Set up the bucket](#set-up-the-bucket) · [First run](#first-run) · [Optional: selling](#optional-selling-with-stripe) · [Optional: email](#optional-email)

---

## A. Docker Compose on a VPS (recommended)

**Fastest:** download `gallerykit-deploy-<version>.tar.gz` from the latest GitHub release, copy it to
the server, extract it and run `sudo ./install.sh`. It installs Docker if needed, asks for the
domain and bucket, generates all secrets and starts everything. The manual steps below do the same
by hand (or from a source checkout).

Tested target: a 2 vCPU / 4 GB VPS running Ubuntu 24.04 with Docker installed.

```bash
git clone <your GalleryKit repository> gallerykit && cd gallerykit
cp .env.example .env
```

Edit `.env`:

```bash
APP_URL=https://gallery.example.com
SESSION_SECRET=$(openssl rand -hex 32)
GALLERYKIT_BOOTSTRAP_SECRET=$(openssl rand -hex 16)
STORAGE_DRIVER=s3
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
S3_REGION=auto
S3_BUCKET=gallerykit
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
DATABASE_POOL_MAX=10
JOB_RUNNER_MODE=worker
JOB_CONCURRENCY=2
```

Also add the two values Docker Compose itself uses (it reads the same `.env` file):

```bash
APP_DOMAIN=gallery.example.com
POSTGRES_PASSWORD=<openssl rand -hex 16>
```

`DATABASE_URL` is built by `docker-compose.yml`. Point your domain's DNS at the server (see
[DOMAINS.md](DOMAINS.md)), make sure ports 80 and 443 are open, then:

```bash
docker compose up -d --build
```

Caddy obtains HTTPS certificates automatically. The web container runs database migrations on
start; the worker container processes photos.

## B. Plain Node.js

```bash
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env    # fill in DATABASE_URL, APP_URL, secrets, S3_*
pnpm db:migrate
pnpm build
pnpm start              # web, port 3000
pnpm worker             # second process (systemd/PM2), or set JOB_RUNNER_MODE=embedded
```

Put a reverse proxy with HTTPS in front (Caddy: `gallery.example.com { reverse_proxy localhost:3000 }`).
GalleryKit expects exactly one trusted proxy and reads the client IP from `X-Forwarded-For`.

**Single process option:** `JOB_RUNNER_MODE=embedded` runs the photo processing inside the web
server. Simplest to operate; fine for small studios. Use a separate worker when uploading
thousands of photos at once.

## C. Vercel

Supported with limits (see [DEPLOYMENT.md](DEPLOYMENT.md)): a paid Vercel plan is required for
commercial use and per-minute cron.

1. Create a Postgres database (Neon, Supabase, or any reachable Postgres). Use the **pooled**
   connection string and set `DATABASE_POOL_MAX=3`.
   - Supabase: use the direct Postgres connection string, and disable the Data API (or enable RLS
     on every table with no policies). GalleryKit never uses Supabase API keys. See
     [ARCHITECTURE.md § Database trust model](ARCHITECTURE.md#database-trust-model-and-rls-adr-0008).
2. Import the repository into Vercel. Add every variable from `.env.example`, with
   `JOB_RUNNER_MODE=tick` and `CRON_SECRET=$(openssl rand -hex 16)`.
3. Run migrations once from your computer: `DATABASE_URL=<direct url> pnpm db:migrate`
   (repeat after each upgrade).
4. `vercel.json` already schedules `/api/jobs/tick` every minute; Vercel sends the
   `CRON_SECRET` automatically.

## D. Container platforms

Use the Dockerfile. Create two services from the same image: **web** (command `web`, port 3000,
health check `/api/health`) and **worker** (command `worker`, env `RUN_MIGRATIONS=false`). Attach
the platform's Postgres as `DATABASE_URL`. Or run one service with `JOB_RUNNER_MODE=embedded`.

---

## Set up the bucket

1. Create a **private** bucket (no public access).
2. Create an access key limited to that bucket with read, write, delete and list permissions.
3. **CORS** — required for direct uploads from the browser. Allow your `APP_URL`:

```json
[
  {
    "AllowedOrigins": ["https://gallery.example.com"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

- Cloudflare R2: Bucket → Settings → CORS Policy (same JSON).
- Backblaze B2: use the S3-compatible CORS rules via the B2 CLI or the "Custom" CORS option.
- AWS S3: Bucket → Permissions → CORS.

4. **Lifecycle rules** (recommended): abort incomplete multipart uploads after 2 days; expire
   objects under `archives/` after 14 days.

The admin **System** page (or `pnpm gk:doctor` on the server) tests that the key can write, read
and delete, and that the CORS rule allows uploads from `APP_URL`.

## First run

1. Open `https://gallery.example.com/setup`.
2. Enter the `GALLERYKIT_BOOTSTRAP_SECRET`, your studio name, and the owner's email and password.
3. Follow the _Getting started_ checklist: logo, link to your website, first gallery, first share.

`/setup` disappears permanently once the owner exists. You can then remove
`GALLERYKIT_BOOTSTRAP_SECRET` from the environment.

## Optional: selling with Stripe

1. In Stripe → Developers → API keys, copy the secret key → `STRIPE_SECRET_KEY`.
2. Developers → Webhooks → Add endpoint: `https://gallery.example.com/api/webhooks/stripe`, events
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.expired`, `charge.refunded`. Copy the signing secret → `STRIPE_WEBHOOK_SECRET`.
3. In Stripe → Settings → Business → **Public details**, set the business name clients should see
   at checkout (the studio's name).
4. Restart, then in **Settings → Selling** turn selling on and choose the currency, and add products
   under **Orders**. Money goes to the photographer's own Stripe account.

## Optional: email

Set `SMTP_URL` (for example `smtps://user:pass@smtp.provider.com:465`) and
`EMAIL_FROM="Studio Name <hello@example.com>"`. Use an address on the photographer's domain with
SPF/DKIM set up at the email provider. Without email, GalleryKit shows links to copy and send.
