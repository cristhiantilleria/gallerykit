# Specification Review (Phase 0)

Review of the "Product and Engineering Directives". The directives are the only specification
provided; no separate feature spec exists in the repository, so product scope was derived in
`PRODUCT.md` and needs owner confirmation.

## Contradictions and tensions

| #   | Tension                                                                                                                                                                                                                    | Resolution proposed                                                                                                                                                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | "Vercel is a supported provider" vs. image processing of thousands of high-res photos and bulk ZIPs, which need long-running CPU-heavy work. Serverless functions have duration, memory, and no-background-process limits. | One job queue in Postgres with two execution modes: a long-running worker (Node/Docker) or a cron-triggered, time-boxed tick (Vercel). All jobs are sized to finish within one tick. ADR-0005, ADR-0006. Vercel throughput is lower and documented as such. |
| C2  | "Minimize third-party accounts" vs. Vercel support. Vercel deployments need at least Vercel + a hosted Postgres + a bucket (3 accounts); Vercel Hobby forbids commercial use, so a paid plan is required.                  | Recommend Docker on a VPS as the primary path (VPS + bucket = 2 accounts). Vercel is supported, documented with its real costs.                                                                                                                             |
| C3  | "Do not expose private images through image optimization endpoints" vs. Next.js defaults (`next/image` optimizer caches by URL and is shared).                                                                             | Do not use the optimizer for gallery media. Pre-generate variants; `next/image` with `unoptimized` or plain `<img srcset>`. ADR-0004.                                                                                                                       |
| C4  | "Resume interrupted batches" vs. browser reality: after a reload the page loses `File` handles.                                                                                                                            | Resume is server-tracked (upload records + multipart `ListParts`); the user re-selects the folder and files are matched by fingerprint, then only missing parts upload. Within a live tab, retries are automatic. Documented limitation.                    |
| C5  | "Explicitly document RLS limitations" presumes a Supabase-style setup where the browser talks to the DB. GalleryKit's browser never talks to the DB.                                                                       | Authorization is enforced in the application. RLS is not relied on. If a buyer uses Supabase Postgres, its Data API must be disabled or every table locked with RLS and no policies. ADR-0008.                                                              |
| C7  | "Compatible with any existing website" vs. subpath hosting (`example.com/gallery`): hosted builders (Squarespace, Webflow, Shopify, Framer) cannot reverse-proxy a path to another server.                                 | MVP supports a dedicated domain/subdomain only; integration with existing sites is by links (and later embeds). Subpath via reverse proxy documented as a later, advanced option.                                                                           |
| C8  | "White-label, no mandatory branding" vs. user-chosen colors that could break WCAG AA.                                                                                                                                      | Brand colors are applied within theme constraints; contrast validated on save.                                                                                                                                                                              |
| C9  | "Design for a future headless API" vs. "no premature abstractions".                                                                                                                                                        | No API is built now. Services take plain typed inputs and an explicit `Actor`, never `Request`/cookies, so a later API route is a thin adapter. ADR-0013.                                                                                                   |
| C6  | "Persistent rate limiting" without adding Redis (another service/account).                                                                                                                                                 | Rate-limit counters in Postgres. Adequate for single-studio traffic. ADR-0002.                                                                                                                                                                              |

## Missing requirements (now proposed in PRODUCT.md, need confirmation)

- What is sold (digital vs. print), currencies, taxes, refunds.
- Admin roles and whether staff accounts exist.
- Client identity strength for proofing (link only, PIN, or email verification).
- Accepted original formats and max file size.
- Watermarking.
- Data retention: when do expired galleries' originals get deleted (never automatically, proposed).
- Email: provider-agnostic SMTP assumed; no transactional email vendor lock-in.
- Licensing/distribution channel and upgrade mechanism (git pull vs. release tarballs vs. image).
- Accessibility of photographs: alt text authoring is the photographer's job; the UI must make it
  easy and default to a sensible fallback (gallery title + position).

## Infrastructure constraints

- **Serverless limits** (Vercel): function duration and memory caps, response size caps, cron
  frequency tied to plan, no persistent process. Drives C1.
- **Egress costs**: delivering a 20 GB wedding ZIP from AWS S3 costs roughly $1.80 per download;
  Cloudflare R2 has no egress fees. Drives the storage recommendation in DEPLOYMENT.md.
- **sharp/libvips**: prebuilt binaries do not decode HEIC (HEVC patents). AVIF encoding is
  several times slower than WebP — expensive at thousands of photos.
- **Bucket CORS** must be configured by the installer for direct uploads; most failed installs of
  similar tools fail here. Needs a health check that actually tests it.
- **ZIP size**: a single multi-GB ZIP cannot be built inside one serverless invocation or streamed
  through a serverless response. Drives split archives (ADR-0006).
- **Local environment**: Docker is not installed on the development machine used in Phase 0.
  Phase 1 needs either Docker/OrbStack or a local PostgreSQL to verify migrations.

## Security risks identified

| Risk                                                         | Mitigation                                                                                                                                                                             |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup page race: someone reaches `/setup` before the owner   | Bootstrap secret from env, constant-time compare, single-use, setup permanently closed once an owner exists (DB-enforced)                                                              |
| Share token leakage via URL (history, referrer, screenshots) | Token exchanged for an HttpOnly cookie on first visit, then redirect to a token-free URL; `Referrer-Policy: strict-origin-when-cross-origin` site-wide, `no-referrer` on gallery pages |
| Signed media URLs are bearer tokens                          | Short TTL, scoped to one object, issued only after policy check; documented as the residual risk                                                                                       |
| Uploaded "images" that are polyglots or decompression bombs  | Server-generated keys, size check via HEAD, magic-byte sniff, full decode with `limitInputPixels`, originals never served inline from the app origin, derivatives re-encoded           |
| Client-manipulated prices/permissions                        | Checkout built server-side from DB products; fulfillment only from verified webhook                                                                                                    |
| Webhook replay/duplication                                   | Signature verification on raw body; `stripe_events` primary key on event id; fulfillment in one transaction                                                                            |
| Brute force on admin login, gallery passwords, PINs          | Postgres-backed rate limits per IP and per target; argon2id                                                                                                                            |
| Private photos via cached pages                              | `Cache-Control: private, no-store` on all access-controlled responses; no ISR/static caching for them                                                                                  |
| Supabase/PostgREST exposure if buyer chooses Supabase        | Documented hard requirement to disable Data API (ADR-0008)                                                                                                                             |
| Secrets in client bundles                                    | Env schema split server/client; build-time check                                                                                                                                       |

## Unnecessary complexity removed

- No microservices, no separate API server, no Redis, no message broker, no Kubernetes.
- No monorepo/workspaces: one package, one Next.js app, one extra entrypoint for the worker.
- No GraphQL. Server actions and a handful of route handlers.
- No third-party auth framework or OAuth for v1 (admin is 1–5 people with passwords).
- No AVIF in v1; WebP variants plus one JPEG for social previews and email.
- No user-uploaded theme code; themes are shipped code with options.
- No client-side ZIP generation.
- No real-time features (websockets) — proofing updates are request/response.
