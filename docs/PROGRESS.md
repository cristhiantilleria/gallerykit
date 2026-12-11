# Progress Log

Newest first. Each entry: date, phase, what changed, verification, open items.

## 2026-12-10 — Real photographs in the sales-site screenshots; gallery count fix

- Demo seed takes an optional `DEMO_PHOTOS_DIR` (wedding/ 18, lake/ 9). The sales-site screenshots
  were recaptured from a demo seeded with Jennifer Kalenberg's Unsplash photos (kept out of the
  repo in `.data/`). The demo client now has a 10-pick limit and leaves one comment.
- Fixed: the admin gallery list showed 0 photos, links and clients (unqualified correlated
  subqueries in Drizzle); same fix applied to client pick/comment and order item counts. New unit
  test; 70 tests pass.
- Design review: all findings resolved (verdict: ship for the scored fixes).

## 2026-12-01 — Sales site redesign

- gallerykit.pics rebuilt as "issue one of a photography magazine": full-bleed cover photograph
  with the cobalt GalleryKit masthead, a cover-price box ("No subscription. Pay once.") as the
  primary Buy, founding Agency price $299 for the first five (config: `founding`, `agencyFounding`
  link), a real table of contents, a photographic opener, Fig. plates of the product, a cobalt price
  spread, letters (FAQ) and a back cover. Archivo + Source Serif 4, self-hosted.
- Photography: three Unsplash photographs (Unsplash License), credited on the page and in the
  colophon, provenance sidecars in `site/img/*.json`. Design system: docs/SITE_DESIGN.md.
- Checked at 1440, 1280 and 390 wide (no sideways scroll); design detector clean; two independent
  design reviews. Open: product screenshots still show generated demo photos (needs real photos in
  the demo gallery).

## 2026-12-01 — Ready to sell

- Sale notification email to the photographer and nightly backups (`gk install-backup-schedule`,
  keeps 14); unit test covers the sale email.
- Sales site in `site/` for gallerykit.pics: walkthrough with real screenshots, Site $149 / Agency
  $499, FAQ with 14-day refund, privacy, license page generated from LICENSE.md. Buy buttons read
  Stripe payment links from `site/config.js` and fall back to email. Checked at desktop and phone
  widths (no sideways scroll).
- Buyer guide `docs/GETTING_STARTED.md` (shipped in the deploy bundle); installer asks for GitHub
  access when the image pull is refused; `scripts/grant-access.sh` adds/removes buyers on the
  organisation's `customers` team.
- Open: repo transfer to a GitHub organisation, live payment links and Pages deploy (owner);
  release 1.0.1 from the organisation afterwards so images live there; the installer's new
  GitHub prompt is **unverified** until that release's install test (CI passes the token, so the
  prompt path itself needs a manual run).

## 2026-11-29 — GalleryKit 1.0.0 released

- **v1.0.0** published (private): images `ghcr.io/cristhiantilleria/gallerykit:1.0.0` and `:latest`
  (amd64 + arm64) and `gallerykit-deploy-1.0.0.tar.gz`.
- Install test on fresh runners: **fresh install of 1.0.0** passes every step; **upgrade
  1.0.0-rc.1 → 1.0.0** with `gk upgrade` passes, and `gk rollback` back to rc.1 stays healthy.
- The Release workflow now runs the install test automatically after publishing.

## 2026-11-29 — Release install verified on a fresh server (CI); v1.0.0

The **Install test** workflow installed v1.0.0-rc.1 from its release bundle on a fresh Ubuntu
runner, with an S3-compatible test server as the bucket, Caddy HTTPS on `localhost`, and the
private images pulled with a token: install.sh completed; health, setup page and CSP header through
Caddy; `gk status` (all containers up), `gk doctor` (database, storage, processing ✓; it correctly
flagged the test bucket's missing CORS rule); `gk backup` + `gk restore`; and a failed
`gk upgrade` left the version untouched with the app healthy. Release **v1.0.0** cut afterwards;
the same workflow also tests upgrading rc.1 → 1.0.0 and rolling back.

Not covered without a real server: a public domain's Let's Encrypt certificate.

## 2026-11-29 — Agency package and first release candidate

- Release pipeline (`.github/workflows/release.yml`), `install.sh`, `gk` server tool, `fleet.sh`,
  `docs/AGENCY.md`; CI runs shellcheck on the scripts.
- **v1.0.0-rc.1 released** (private prerelease): multi-arch image
  `ghcr.io/cristhiantilleria/gallerykit:1.0.0-rc.1` (amd64 + arm64) and
  `gallerykit-deploy-1.0.0-rc.1.tar.gz` (compose without build step, Caddyfile, scripts, docs).
  Bundle contents checked.
- `fleet.sh` hasn't been run against real servers (it only wraps `ssh` + `gk`).
- **Open (sales setup):** images are private; each buying agency needs read access (e.g. invite to
  the package/repo or a token). Decide when setting up checkout for GalleryKit itself.

## 2026-11-29 — Purchase receipt email verified

Second Stripe test purchase (4242 card) with SMTP configured: order fulfilled by the webhook,
receipt email job sent through the Mailtrap sandbox (job succeeded with SMTP configured), the
email's link matches the receipt page, and the purchased file downloads from R2. The earlier
receipt (before SMTP was set up) had been skipped silently, as designed.

Notes: Stripe CLI 1.55 needs `--events …` (or `--all-snapshot`) with `stripe listen`; docs updated.
Stripe Checkout still shows the account's public business name; set it under Settings → Business →
Public details.

## 2026-11-29 — Product decisions implemented

- Decisions recorded in PRODUCT.md (license editions, watermarks, HEIC, PIN identity, tax later).
- **Watermarked previews** (migration 0002): per gallery, studio style in Settings with live
  preview; clients only get `wm_*` images, never a clean fallback; downloads/purchases stay clean.
  Verified on R2 in the browser (client viewer serves `wm_w1600`); 4 tests.
- **HEIC**: converted to JPEG in the browser with the OS decoder (no HEVC decoder shipped).
  Verified here: the fallback message in Chromium (which can't decode HEIC; real `sips`-made HEIC
  file) and the convert-and-upload path. **Unverified:** decoding a real HEIC in Safari.
- **LICENSE.md** is now a draft commercial license (Site and Agency editions) for lawyer review;
  prices, update period, support terms and governing law are placeholders.

## 2026-11-29 — Email verified; project moved; keys rotated

- Project moved to `~/Projects/gallerykit` (out of the iCloud-synced Desktop, which had been
  creating duplicate files in the PGlite data folder). Git history and remote unchanged.
- R2 and Stripe test keys rotated by the owner's assistant; `pnpm gk:doctor` passes every check
  from the new location, including "SMTP connection verified".
- Email verified: a client invitation sent through the Mailtrap sandbox (send job succeeded).
- Stripe account public name set to "Lumen Studio" for test checkouts (account-wide setting).

## 2026-11-28 — End-to-end verification with real services

The product owner's assistant connected a Cloudflare R2 bucket (`gallerykit-test`, private, CORS
for `http://localhost:3000`, object read/write token scoped to the bucket) and Stripe test mode.
`pnpm gk:doctor` passed all required checks (the CORS check warns because the scoped token can't
read bucket settings; the browser upload below proves the rule works).

**Verified in the browser against R2 and Stripe (test mode)**

- Direct browser → R2 multipart uploads (CORS), including a 9.4 MB file in 2 parts; 5/5 uploaded.
- Processing reading originals from and writing variants to R2; thumbnails served via signed
  R2 URLs under the CSP.
- Client link: web-size download from R2 (allowed), full-resolution refused (403).
- "Download all": ZIP streamed into R2 by the job runner and downloaded (valid ZIP, all files).
- Stripe Checkout (sandbox) shows server-side product name and price; paid with Stripe's test
  card → redirected to the receipt page; `checkout.session.completed` delivered via
  `stripe listen`, signature verified, order fulfilled; the 9.4 MB original downloaded from R2
  through the purchase grant.
- Refund (Stripe sandbox) → `charge.refunded` delivered → order marked refunded and download
  access revoked.

**Notes**

- Stripe Checkout shows the Stripe account's business name; photographers set it in Stripe
  (Settings → Business → Public details).
- Demo photos stored on local disk were copied into the test bucket so the demo still works.

## 2026-11-28 — Post-MVP hardening (round 2)

**Changed**

- `pnpm gk:doctor`: checks configuration, database, storage, bucket CORS, job runner, Stripe (live
  key check) and SMTP from the terminal; prints no secrets.
- System page: bucket CORS check (the most common install mistake).
- Two-step sign-in for admins (ADR-0018), with migration `0001_two_step_sign_in` (additive).
- `docs/OWNER_CHECKLIST.md`: what the product owner needs to set up for end-to-end testing.

**Verification:** 65 unit/integration tests and 5 e2e journeys pass locally; 2FA set-up screen
checked in the browser (QR code and key render). Full 2FA sign-in is covered by tests only.

**Environment note:** the project sits in an iCloud-synced Desktop folder, which created
"name 2.ext" conflict copies in build output and in the PGlite dev database folder. Source files
are unaffected (git shows no duplicates). Recommended: move the project outside iCloud-synced
folders.

## 2026-11-28 — Post-MVP hardening (round 1)

**Changed**

- Scale: the admin editor signs thumbnails on demand and renders the grid in pages; the client
  gallery payload was trimmed. Measured on a 2,000-photo gallery (dev mode): editor HTML
  4.6 MB → 0.7 MB (48 KB gzipped), client page 813 KB → 685 KB (39 KB gzipped).
  `scripts/seed-load.ts` creates load-test galleries.
- Admin UX: accessible dialogs replace every browser prompt/confirm (sections, deleting photos and
  galleries, turning off links); empty sections explain what to do.
- Proofing: the photographer replies to client comments; comments on unpicked photos are now
  visible to the photographer (previously they weren't shown anywhere).
- Themes: Plain reviewed and fixed (centred section index/titles; section numbers only in
  Monograph, where they no longer run into titles).
- CI: a Docker job validates `docker-compose.yml`, builds the image, and boots web + worker
  against PostgreSQL 17 (health check, setup page, worker start-up). First green run on
  2026-11-28: the Dockerfile is verified.
- Tests: 51 unit/integration tests (comments, owner-only actions, module enforcement) and the
  e2e suite checks that `/admin/orders` is a 404 while selling is off.

## 2026-11-28 — MVP build (Phases 1–8)

Built continuously at the product owner's request ("build as much as possible, interrupt only for
breaking updates"). Decisions D1–D8 accepted; positioning changed to B2B-first (agencies install,
photographers use); "obvious and easy" made the top design principle.

**Built**

- Foundation: Next.js 16 app, strict TypeScript, env validation, Drizzle schema + SQL migration,
  bootstrap-secret setup, admin sessions/invites/roles, Postgres rate limits, audit log, policy
  module, module enforcement, CSP/security headers (proxy), health endpoint + System page.
- Storage: S3 adapter + local dev/demo driver with signed URLs; direct multipart uploads with
  progress, bounded concurrency, retry, pause/cancel and resume of interrupted batches.
- Processing: Postgres job queue (worker / embedded / tick), photo pipeline (magic-byte check,
  pixel limit, EXIF orientation, sRGB, metadata stripping, WebP variants, web-size JPEG,
  placeholder), dead-letter → "Retry", hourly cleanup.
- Galleries: editor (drop-to-upload, keyboard + drag reorder, sections, bulk hide/delete/restrict,
  cover, captions/alt), three themes with layouts, branding (logo, favicon, accent with contrast
  check, fonts, website link), gallery-only landing, white-label.
- Sharing & proofing: one Share dialog (client / anyone with link / everyone), passwords and
  PINs, revoke/rotate/reopen, favorites with limits, comments, submit, picks page with Lightroom
  filter, Clients list.
- Downloads: single photo (web/original) and split ZIP archives with polling UI.
- Commerce: products, Stripe Checkout with server pricing, signed + idempotent webhook
  fulfillment, refunds revoke grants, receipt page, Orders admin; module off by default.
- Operations: Dockerfile, Docker Compose (Caddy + web + worker + Postgres), vercel.json cron, CI
  workflow, demo seed, INSTALL/CONFIGURATION/OPERATIONS/TROUBLESHOOTING/DEMO docs, CHANGELOG,
  LICENSE placeholder, third-party notices, ADR-0015…0017.

**Verification (actual results)**

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`: pass, no suppressions.
- `pnpm test`: 6 files, 45 tests pass (policy matrix, env validation, auth/setup incl. concurrent
  setup, upload → process → share → proof → download flow on PGlite + local storage, Stripe
  webhook signature/idempotency/refund, job queue retries/leases).
- `pnpm test:e2e`: 5 Playwright journeys pass in Chromium (setup, upload, share, client picks,
  access denial, CSRF origin check) with axe WCAG 2.2 A/AA checks on 4 pages: no serious/critical
  violations.
- `pnpm build` passes with no environment variables set.
- Manual in the browser: setup, gallery creation, 12-photo drop upload, processing, client link,
  hearts with limit, viewer keyboard/arrows, comments, web download allowed / original refused,
  send picks, ZIP of picks, picks page; Monograph and Darkroom themes; mobile (375 px) admin and
  client gallery; dark-mode admin.
- GitHub Actions CI (Ubuntu, Node 24, PostgreSQL 17 service): format, lint, typecheck, 45 tests,
  migrations applied twice on a clean PostgreSQL server plus `db:check`, production build and the
  Playwright suite — all green on the first run (2026-11-28).
- Demo seed: 27 generated photos processed in ~40 s (~1.5 s/photo) on an Apple Silicon laptop.

**Unverified (no environment available here)**

- The full Docker Compose stack with Caddy and real HTTPS on a server (the image itself is now
  built and booted in CI; see the hardening round 1 entry).
- Vercel deployment and tick-mode throughput.
- Large originals (24–45 MP, 100 MB) and galleries of thousands of photos.
- Safari/Firefox, real touch devices, and a manual screen-reader pass.
- The Plain theme was not visually reviewed.

**Known limitations**

- Clients' picks lock after sending until the photographer reopens them (by design).
- HEIC/RAW not supported; no watermarks; no print sales; no TOTP 2FA yet.
- Section rename/delete use browser prompts (functional, not polished).
- Signed preview URLs remain valid up to 2 hours after access is revoked (documented, ADR-0004).
- LGPL libvips licensing note needs legal review before sale (THIRD_PARTY_NOTICES.md).

## 2026-11-28 — Phase 0: Architecture and product definition

**Changed**

- Created repository with README, AGENTS.md, and docs: PRODUCT, SPEC_REVIEW, ARCHITECTURE,
  DATA_MODEL, MEDIA, DEPLOYMENT, DOMAINS, DESIGN, ROADMAP, PROGRESS, and ADR-0001…0014.
- Incorporated the "Frontend independence and modular architecture" amendment: gallery-only
  deployment as the MVP default, optional modules with dual enforcement (ADR-0014),
  transport-agnostic services for a future API (ADR-0013), white-label branding, custom-domain
  guide outline.

**Verification**

- Documentation only; no code, tests, or builds exist yet. Nothing to run.
- Cost figures in DEPLOYMENT.md are **unverified** assumptions and must be re-checked against
  current provider pricing.
- Processing throughput and Vercel duration fit for ZIP parts are **unverified** estimates, to be
  measured in Phases 3 and 6.

**Open items (need product-owner decisions)**

- Approve or change decisions D1–D8 (ARCHITECTURE.md).
- Answer open questions 1–7 (PRODUCT.md): commerce scope, staff roles, watermarks, HEIC/RAW,
  license/distribution, tax, client identity.
- Environment: install Docker/OrbStack or a local PostgreSQL before Phase 1.
