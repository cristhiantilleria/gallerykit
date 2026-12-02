# Changelog

All notable changes are documented here. GalleryKit follows [Semantic Versioning](https://semver.org).

## [Unreleased]

### Added

- The photographer gets an email for every sale ("You made a sale"), with the amount, buyer and
  items.
- Nightly database backups: `install.sh` schedules `./gk backup` at 03:30 server time, keeping the
  last 14 (`KEEP_BACKUPS`). Existing servers: run `./gk install-backup-schedule` once.
- The installer asks for a GitHub username and token when the server images need them.
- Getting started guide for buyers (docs/GETTING_STARTED.md).

## [1.0.0] — 2026-11-29

First release. Everything below was in 1.0.0-rc.1, plus: the installer passes
`S3_FORCE_PATH_STYLE` for self-hosted S3 servers, and every release is installed and checked on a
fresh server by the Install test workflow.

### Added

- Releases: versioned Docker images (amd64 + arm64) and a deploy bundle per release.
- `install.sh` one-command server install; `gk` server tool (status, doctor, backup, restore,
  upgrade with automatic rollback); `fleet.sh` for agencies managing many sites.
- Agency guide (docs/AGENCY.md).
- Commercial license v1.0 (Site and Agency editions).
- iPhone HEIC photos are converted to JPEG in the browser where supported (Safari), with clear
  instructions elsewhere.
- Watermarked previews per gallery (text or logo, tiled/centre/corner, strength), with a live
  preview in Settings; downloads and purchases stay clean.
- Two-step sign-in for admins (authenticator app codes + recovery codes).
- Photographer replies to client comments.
- `pnpm gk:doctor` integration checker and a bucket CORS health check.

- First-run setup protected by a bootstrap secret; owner and invited assistant accounts.
- Galleries with sections, cover, captions and alt text, hide/restrict photos, archive/delete.
- Direct-to-storage multipart uploads with progress, pause, cancel, retry and resume.
- Photo processing: format verification, EXIF orientation, sRGB, metadata stripping, responsive
  WebP variants, web-size JPEG downloads, placeholders, retries and cleanup.
- Three client-facing themes (Monograph, Darkroom, Plain) with brand colors, fonts, logo,
  favicon and return-to-website link; white-label by default.
- One Share dialog: client proofing links (favorites, limits, comments, PIN), guest links
  (password, downloads), or public.
- Single-photo downloads and bulk ZIP archives built in parts.
- Optional selling with Stripe Checkout and verified, idempotent webhook fulfillment.
- Admin System page with integration health checks; `/api/health`.
- Docker Compose (Caddy + web + worker + Postgres), plain Node and Vercel deployment.
- Demo mode with generated sample content.
