# GalleryKit — Product Definition

## Positioning

A one-time-purchase, self-hosted alternative to subscription client-gallery services. The
photographer deploys it once (or pays someone to), then runs their business from an admin UI
without touching code. Their clients get a gallery experience that feels like a printed
monograph, not a file-sharing tool.

**GalleryKit is a standalone gallery and client-delivery system, not a website replacement.**
Photographers keep their existing site (WordPress, Webflow, Squarespace, Framer, Shopify,
Next.js, anything) and run GalleryKit beside it, typically at `gallery.example.com`, linking
between the two. The built-in photography website (portfolio pages) is an optional module that is
off by default and arrives after the MVP.

## Buyer and distribution (decided 2026-11-28)

- **Primary buyer: web designers, agencies, and technical studios** who install and maintain
  GalleryKit for photographers. One agency license covers multiple installs.
- **Daily user: the photographer.** After installation, everything they do happens in the admin,
  which must be as easy as hosted gallery services.
- **Direct-to-photographer sales are a later, optional track**, unlocked by one-click deploys,
  an in-app update mechanism, automatic backups, and an importer (see ROADMAP).
- Value proposition, in order: own your data and domain, full white-label, no storage caps, no
  sales commission, one-time license. Not "cheaper" — infrastructure still costs ~$8–40/month.

## Modules

| Module                                                                    | MVP              | Default                                                 | Notes                                           |
| ------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------- | ----------------------------------------------- |
| **Core** (galleries, media, share links, proofing, downloads, admin)      | Yes              | Always on                                               | Gallery-only deployment = Core alone            |
| **Commerce** (Stripe digital sales)                                       | Yes              | Off until Stripe keys are set and the module is enabled |                                                 |
| **Portfolio site** (home page, public gallery index, about/contact pages) | No — later phase | Off                                                     | Gallery-only installs never expose these routes |
| **Embeds** (embeddable gallery widget / iframe for existing sites)        | No — later phase | Off                                                     |                                                 |
| **Headless API** (versioned, documented, token-authenticated)             | No — later phase | Off                                                     | Service layer designed for it now (ADR-0013)    |

Module availability is enforced twice: the presentation layer hides navigation and returns 404
for disabled module routes, and the service layer refuses disabled-module operations
(`ModuleDisabledError`) regardless of the caller. See ADR-0014.

## Branding and white-label

The client-facing experience carries the photographer's brand only. There is no mandatory
"Powered by GalleryKit" mark (an optional credit can be enabled by the owner). Configurable from
the admin without code:

- Studio name, logo (light and dark variants), favicon/app icon
- Typography: choice among bundled, self-hosted font pairings per theme (no external font CDNs)
- Colors: accent and surface overrides within theme limits that keep WCAG AA contrast
  (validated on save; the UI explains when a choice is rejected)
- **Return-to-website link** (label + URL) shown in gallery navigation and footer
- Email sender name and footer (when SMTP is configured)
- Social preview defaults (Open Graph title/image)

## Domains

- Runs at its own domain or subdomain (recommended: `gallery.example.com` via a CNAME/A record).
- Subpath hosting under an existing site (`example.com/gallery`) is **not** supported in the MVP:
  it requires a reverse proxy on the existing site's host, which most hosted site builders cannot
  configure. Documented as a possible later option.
- HTTPS is provided by the host (Caddy auto-TLS in the Docker setup; Vercel/managed platforms
  automatically). See `docs/DOMAINS.md`.

## Users

| User            | Description                                             | Primary needs                                                                 |
| --------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Owner**       | Photographer or studio owner. Nontechnical after setup. | Upload fast, publish, share, see client selections, get paid, deliver files   |
| **Staff admin** | Assistant or second shooter with admin access           | Same as owner except managing admins and payment settings                     |
| **Installer**   | The buyer or a freelancer they hire. Technical.         | Reproducible install, clear env docs, health checks, upgrades, backups        |
| **Visitor**     | Anyone with a public or share-link URL                  | Browse beautifully, fast, on a phone                                          |
| **Client**      | A named person invited to a proofing session            | Favorite, comment, submit selections, download what they are entitled to, buy |

## Core concepts

- **Gallery** — a titled set of photos, optionally split into **sections** ("Ceremony",
  "Reception"). Has a status (draft/published/archived), a visibility, a theme, and a download
  policy.
- **Visibility** — `public` (anyone with the gallery URL; listed on the portfolio index only if
  that module is enabled), `unlisted` (reachable only through a share link), `private` (reachable
  only through a proofing session).
- **Share link** — anonymous, revocable, expirable, rotatable access to view a gallery,
  optionally password-protected, optionally allowing web-size downloads. Many per gallery.
- **Proofing session** — an invitation for one named client. Tracks their favorites, comments,
  and submission. Carries its own permissions (selection limit, download rights). Distinct from a
  share link: a share link identifies _a URL_, a proofing session identifies _a person_.
- **Photo-level access** — a photo can be hidden from everyone, or restricted to specific
  proofing sessions (e.g., a boudoir subset visible only to the client).
- **Product** — something a client can buy. v1: digital downloads (single photo or whole
  gallery, web or original resolution). Prices live on the server.
- **Order** — created at checkout, fulfilled only after Stripe confirms payment; fulfillment
  issues download grants.
- **Theme** — a code-defined presentation (layout, typography, navigation, gallery style) chosen
  per gallery, configurable through options, not through custom code.

## Scope for v1.0

In scope:

1. First-run setup with bootstrap secret; owner account; branding settings (logo, favicon,
   typography, colors, return-to-website link).
2. Admin: galleries, sections, bulk upload (thousands of files), reorder, cover, captions/alt text,
   hide/restrict photos, publish/archive.
3. Image pipeline: validation, EXIF orientation, sRGB previews, metadata stripping, responsive
   variants, retries, visible job status.
4. Gallery delivery (gallery-only mode): gallery pages in 3 themes, lightbox, white-label,
   custom domain. No portfolio pages; the root URL shows a branded landing that links back to the
   photographer's website.
5. Share links: password, expiry, revoke, rotate, download toggle.
6. Proofing: invitations (copyable link; email if SMTP configured), favorites, comments,
   selection limit, submit, admin review and export of selection filenames (for Lightroom).
7. Downloads: single photo, section, selection, whole gallery (pre-built split ZIP archives).
8. Commerce (optional, Stripe): digital products, Checkout, verified webhook fulfillment.
9. Operations: health page, demo mode, backup/restore docs, upgrade path, troubleshooting.

Out of scope for v1.0 (candidates for later): portfolio site module, embeds, headless API,
subpath hosting, print lab fulfillment, video, RAW/HEIC originals
(see SPEC_REVIEW), client accounts with passwords, multi-tenant hosting, booking/contracts/
invoicing, AI culling or face search, watermark burn-in (open question), custom theme code
uploaded by buyers, i18n beyond English strings being externalized.

## Required vs optional integrations

| Integration                                                   | Required?                         | Without it                                                     |
| ------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------- |
| PostgreSQL                                                    | **Required**                      | —                                                              |
| S3-compatible bucket                                          | **Required**                      | —                                                              |
| A host that runs Node.js (VPS, container platform, or Vercel) | **Required**                      | —                                                              |
| Stripe                                                        | Optional                          | Commerce UI hidden; free downloads still work                  |
| SMTP                                                          | Optional                          | Admin copies invitation links manually; no notification emails |
| Cron trigger                                                  | Required only on serverless hosts | Long-running worker handles scheduling itself                  |

## Product principles applied

- Ownership: all data in buyer-controlled Postgres and bucket; plain SQL schema; export via
  `pg_dump` and bucket sync.
- Low cost: no per-image optimizer billing, WebP-first variants, egress-free storage recommended.
- Nontechnical operation: every operational state (failed jobs, misconfigured CORS, webhook not
  received) is visible in the admin health page with a plain-language fix.

## Product decisions (2026-11-29)

| Question        | Decision                                                                                                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| License model   | Sell both: a **per-site license** (solo designers, single studios) and an **agency pack** for unlimited client sites. Prices to be set. No license server: terms are contractual.                                                                                         |
| Watermarks      | **In v1.** Optional per gallery; watermarks are burned into preview images clients see. Permitted downloads and purchases are delivered clean.                                                                                                                            |
| HEIC (iPhone)   | **Supported without shipping an HEVC decoder** (patent risk): the browser converts HEIC to JPEG before upload where it can (Safari/macOS uses Apple's decoder; iPhones usually convert automatically); otherwise a clear "export as JPEG" message. RAW stays unsupported. |
| Client identity | Link + optional PIN for v1. Email confirmation later.                                                                                                                                                                                                                     |
| Tax             | Left to the photographer in v1; Stripe Tax as an optional switch later.                                                                                                                                                                                                   |
| Commerce scope  | Digital downloads only in v1 (print sales deferred).                                                                                                                                                                                                                      |
| Staff accounts  | Owner + assistant roles are enough for v1.                                                                                                                                                                                                                                |

## Original open questions (answered above)

1. **Commerce scope.** Confirm v1 sells digital downloads only, with print sales deferred. (Print
   sales imply lab integrations or manual fulfillment, shipping, and tax — a large scope.)
2. **Staff accounts.** Confirm two roles (owner, admin) are enough for v1.
3. **Watermarks.** Should previews of unpaid/proofing galleries support a burned-in watermark?
   It adds a variant set per gallery and reprocessing when changed.
4. **HEIC/RAW.** Confirm JPEG, PNG, TIFF, and WebP originals are sufficient for v1.
5. **Distribution and license.** Source-available commercial license, delivered via private repo
   access? This affects the upgrade instructions.
6. **Tax.** If selling, should Stripe Tax be supported (optional switch) or left to the buyer?
7. **Client identity.** Is a proofing link + optional PIN acceptable, or do clients need to verify
   their email (requires SMTP)?
