# GalleryKit

Self-hosted client galleries, proofing and delivery for photographers. One installation per
photographer or studio, on infrastructure they own. No GalleryKit account, subscription,
telemetry or license server.

GalleryKit runs beside the photographer's existing website (typically at `gallery.example.com`)
rather than replacing it.

**Bought GalleryKit?** Start with **[docs/GETTING_STARTED.md](docs/GETTING_STARTED.md)**: purchase to a
running gallery site in about 15 minutes. Questions: support@gallerykit.pics.

**Status:** 1.0 — see [CHANGELOG.md](CHANGELOG.md).

## What it does

- **Upload** thousands of photos straight to your bucket, with pause, retry and resume.
- **Process** them safely: real format check, orientation fix, sRGB, no GPS or camera serials in
  what clients see, responsive sizes.
- **Share** in one step: a personal link for a client to pick favorites, a guest link (optional
  password), or a public page.
- **Proof**: clients heart photos, comment, and send their picks; you get a Lightroom-ready list.
- **Deliver**: single downloads and whole-gallery ZIPs, at web size or full resolution.
- **Sell** (optional): downloads through the photographer's own Stripe account.
- **Brand** it: logo, colors, fonts, favicon, link back to their website. No GalleryKit branding.

## Try it locally (no Docker needed)

Requires Node.js 24+ and pnpm 9.

```bash
pnpm install
cp .env.example .env          # then: openssl rand -hex 32 → SESSION_SECRET, openssl rand -hex 16 → GALLERYKIT_BOOTSTRAP_SECRET
pnpm db:dev                   # terminal 1: local PostgreSQL (PGlite) on port 5433
pnpm db:migrate               # terminal 2
pnpm dev                      # http://localhost:3000/setup
```

Or load sample content first with `pnpm db:seed-demo` ([docs/DEMO.md](docs/DEMO.md)).

## Install for real

Download the latest release bundle, copy it to a server and run `sudo ./install.sh` — see
**[docs/INSTALL.md](docs/INSTALL.md)** (Docker on a VPS recommended; plain Node, Vercel and
container platforms also covered). Agencies: **[docs/AGENCY.md](docs/AGENCY.md)**.

## Development

```bash
pnpm format:check && pnpm lint && pnpm typecheck   # static checks
pnpm test                                           # unit + integration (PostgreSQL via PGlite)
pnpm test:e2e                                       # browser journeys + accessibility (Playwright)
pnpm build                                          # production build
```

Read [AGENTS.md](AGENTS.md) before changing code.

## Documentation

|                                                                                                                                                         |                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| [INSTALL](docs/INSTALL.md) · [CONFIGURATION](docs/CONFIGURATION.md) · [DOMAINS](docs/DOMAINS.md)                                                        | Setting up                       |
| [OPERATIONS](docs/OPERATIONS.md) · [TROUBLESHOOTING](docs/TROUBLESHOOTING.md) · [DEMO](docs/DEMO.md) · [OWNER_CHECKLIST](docs/OWNER_CHECKLIST.md)       | Running it                       |
| [PRODUCT](docs/PRODUCT.md) · [DESIGN](docs/DESIGN.md) · [ROADMAP](docs/ROADMAP.md) · [PROGRESS](docs/PROGRESS.md)                                       | Product                          |
| [ARCHITECTURE](docs/ARCHITECTURE.md) · [DATA_MODEL](docs/DATA_MODEL.md) · [MEDIA](docs/MEDIA.md) · [DEPLOYMENT](docs/DEPLOYMENT.md) · [ADRs](docs/adr/) | Engineering                      |
| [SPEC_REVIEW](docs/SPEC_REVIEW.md)                                                                                                                      | Phase 0 review of the directives |

License: see [LICENSE.md](LICENSE.md) (commercial, Site and Agency editions) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
