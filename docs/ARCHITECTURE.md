# Architecture

## Summary

A **modular monolith**: one TypeScript codebase, one Next.js application, plus a worker
entrypoint from the same codebase. PostgreSQL holds all state (including jobs, sessions, rate
limits). An S3-compatible bucket holds all binary media. Stripe and SMTP are optional adapters.

```
             Browser (visitor / client / admin)
                │   HTML, server actions             │ direct multipart PUT / signed GET
                ▼                                    ▼
   ┌────────────────────────────┐          ┌───────────────────┐
   │ Next.js app (web)          │──sign───▶│ S3-compatible     │
   │  app/  routes (thin)       │  URLs    │ bucket (private)  │
   │  services/ policy/ db/     │◀────────▶│ originals,        │
   │  integrations/             │          │ derivatives, ZIPs │
   └─────────────┬──────────────┘          └─────────▲─────────┘
                 │ SQL                               │
                 ▼                                   │
   ┌────────────────────────────┐   claims jobs      │
   │ PostgreSQL                 │◀──────────┐        │
   │ data, sessions, jobs,      │           │        │
   │ rate limits, audit         │   ┌───────┴────────┴──┐
   └────────────────────────────┘   │ Job runner        │
                                    │ mode A: worker    │  (Node/Docker: long-running)
   Stripe ──webhook──▶ web          │ mode B: cron tick │  (Vercel: /api/jobs/tick)
                                    │ mode C: embedded  │  (inside web — ADR-0015)
   SMTP ◀── email jobs              └───────────────────┘
```

Why this is the simplest architecture that meets the requirements: every required capability
(uploads, processing, authorization, payments, bulk downloads) fits in one process type plus a
job runner, with two required services the buyer controls (Postgres, bucket). Anything more
(Redis, a queue service, a separate API, a CDN image service) adds accounts, cost, and failure
modes without being necessary at single-studio scale.

## Layers

| Layer        | Location              | Responsibility                                                     | May depend on                            |
| ------------ | --------------------- | ------------------------------------------------------------------ | ---------------------------------------- |
| Presentation | `src/app`, `src/ui`   | Routing, rendering, form parsing, cookies, redirects, HTTP headers | services, policy (read-only helpers), ui |
| Services     | `src/server/services` | Business rules and workflows; transactional boundaries             | policy, db, integrations, jobs           |
| Policy       | `src/server/policy`   | Authorization decisions; module availability                       | db (read)                                |
| Data         | `src/server/db`       | Schema, migrations, queries                                        | —                                        |
| Integrations | `src/integrations/*`  | Storage, Stripe, email adapters + health checks                    | —                                        |
| Jobs         | `src/server/jobs`     | Job definitions, runner, scheduling                                | services, integrations, db               |

### Service contract (headless-ready — ADR-0013)

Every service function has the shape:

```ts
fn(actor: Actor, input: ValidatedInput): Promise<Result>
```

- `Actor` is resolved by the presentation layer from cookies (later: from an API token):
  `{ kind: "admin", userId, role } | { kind: "visitor", grant } | { kind: "system" } | { kind: "anonymous" }`.
- Inputs are validated with a schema (zod) at the boundary and are plain data — no `Request`,
  `FormData`, `cookies()`, or Next.js imports in services.
- Results are plain serializable data. Errors are typed (`NotFound`, `Forbidden`,
  `ModuleDisabled`, `Conflict`, `ValidationFailed`, `RateLimited`) and mapped to HTTP/UI by the
  presentation layer.

A future versioned API (`/api/v1/...`) is then a thin adapter: authenticate token → Actor →
call the same services → serialize. No API is built in the MVP.

## Authorization model

One module, `server/policy`, used by pages, server actions, route handlers, and jobs:

```ts
can(actor, "gallery.view", gallery); // boolean
assert(actor, "photo.download.original", photo); // throws Forbidden
visiblePhotosFilter(actor, galleryId); // SQL predicate for listings
```

- **Admin**: owner (everything) and admin (everything except admin users, payment settings,
  module toggles).
- **Visitor grant**: produced by exchanging a share-link token or proofing token for an access
  cookie. Grant = `{ galleryId, shareLinkId | proofingSessionId, permissions, version }`. Each
  request re-validates the grant against the DB (revoked? expired? rotated?) — one indexed lookup.
- **Gallery-level**: visibility, status (draft galleries invisible to visitors), expiry.
- **Photo-level**: `hidden` (admins only), `restricted` (only listed proofing sessions).
  Listings use `visiblePhotosFilter` so restricted photos are never even counted for others.
- **Downloads**: computed as gallery download policy ∩ grant permissions ∪ paid download grants.
  Never taken from client input.
- **Modules**: `assertModuleEnabled(module)` runs inside services; route groups for optional
  modules also check in their layout and return 404 (ADR-0014).

Denied access to a gallery returns 404, not 403, to avoid confirming existence.

## Authentication

- **Admin**: email + password (argon2id), server-side session table, opaque 32-byte token in an
  `HttpOnly; Secure; SameSite=Lax; Path=/` cookie with `__Host-` prefix. Idle timeout and absolute
  lifetime. Session rotation on login and privilege change. Rate-limited login.
- **Two-step sign-in** (optional per admin, ADR-0018): authenticator-app codes or single-use
  recovery codes; the session is only created after the second step.
- **Bootstrap**: `/setup` works only while no owner exists _and_ the request presents
  `GALLERYKIT_BOOTSTRAP_SECRET` (constant-time compare). Creating the owner and closing setup
  happen in one transaction guarded by a unique constraint. No public registration exists;
  additional admins are invited by the owner.
- **Visitors**: share-link or proofing tokens are exchanged for a visitor session cookie (scoped
  per gallery), then redirected to a token-free URL. Optional password (share link) or PIN
  (proofing) checked with argon2id and rate-limited.
- **CSRF**: server actions rely on Next.js origin checks; route handlers that mutate verify the
  `Origin` header against `APP_URL`; cookies are `SameSite=Lax`. The Stripe webhook is exempt and
  authenticated by signature instead.

## Caching and headers

- Access-controlled HTML and data: `Cache-Control: private, no-store`. No ISR or static
  generation for galleries that are not `public`.
- Media is never proxied through Next.js image optimization (ADR-0004).
- Security headers: CSP with nonces (images allowed from the bucket origin only),
  `X-Content-Type-Options: nosniff`, `frame-ancestors 'none'` (relaxed only for the future embed
  module, per gallery), HSTS when served over HTTPS, `Referrer-Policy: no-referrer` on gallery
  pages.

## Database trust model and RLS (ADR-0008)

- The application is the only database client. It connects as one role that owns the schema
  (migrations) — Phase 1 may split into a migration role and a runtime role with DML only.
- Anyone holding `DATABASE_URL` has full access to all data. Protect it like a root password.
- Row-Level Security is **not** used as an authorization mechanism. A single-role app would
  bypass or trivially satisfy it, and duplicating policies in SQL invites drift.
- If the buyer uses Supabase: disable the Data API (PostgREST) or enable RLS on every table with
  no policies, and never use the `anon`/`service_role` keys in GalleryKit. GalleryKit uses the
  direct Postgres connection string only.
- Backups contain everything including hashed tokens and passwords; encrypt them at rest.

## Configuration

- All configuration via environment variables validated at boot (server schema and a separate
  public schema). The app refuses to start with a clear message listing missing/invalid vars.
- Studio-level settings (branding, modules, download defaults) live in the DB and are edited in
  the admin UI, so nontechnical owners never edit env vars after install.
- Required env (Phase 1+): `DATABASE_URL`, `APP_URL`, `SESSION_SECRET`,
  `GALLERYKIT_BOOTSTRAP_SECRET`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`,
  `S3_SECRET_ACCESS_KEY`. Optional: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SMTP_URL`,
  `EMAIL_FROM`, `JOB_RUNNER_MODE` (`worker` | `embedded` | `tick`), `CRON_SECRET`, `DEMO_MODE`.
  Full reference: [CONFIGURATION.md](CONFIGURATION.md).

## Health checks

- `GET /api/health` — liveness + DB reachability (no secrets, no details), for load balancers.
- Admin **System** page — DB and migration version; bucket read/write/delete round-trip and CORS
  preflight test from the browser; job runner heartbeat and backlog/failed counts; Stripe key and
  last verified webhook; SMTP verify; disk/memory hints for worker mode. Each failure shows a
  plain-language fix and a link to TROUBLESHOOTING.

## As built (MVP) — notable implementation details

- Security headers and the nonce-based CSP are set in `src/proxy.ts` (Next.js 16 "proxy", formerly
  middleware). `style-src` allows inline style attributes (used for photo aspect ratios and brand
  tokens); scripts are nonce-only. `img-src`/`connect-src` allow exactly the bucket origin.
- Visitor share/proofing tokens arrive at `/s/<token>` or `/p/<token>`, are exchanged for an
  HttpOnly cookie, and the browser is redirected to `/g/<slug>` (no token in the address bar).
- Server actions rely on Next.js's built-in Origin check; JSON route handlers for uploads call
  `assertSameOrigin`. The Stripe webhook is authenticated by signature.
- Services validate their own input with zod (`server/validation.ts`) in addition to the forms.
- Gallery pages sign image URLs for the first 120 photos; the rest are signed on demand as the
  visitor scrolls (`moreImages`), keeping HTML small for galleries of thousands.
- Order receipt links are derived from `SESSION_SECRET` (ADR-0017).

## Decisions (accepted 2026-11-28)

These materially affect cost, portability, security, or customer experience. All recommendations
were accepted. D1 is reframed for the B2B-first buyer: installers are technical, so Docker on a VPS
stays primary, and one-click platform deploys are added after the MVP. D2 stays S3-only for v1.

| #   | Decision                    | Options                                                                                                   | Recommendation                                                                                                                                           |
| --- | --------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Primary deployment target   | (a) Docker Compose on a VPS; (b) Vercel + managed Postgres; (c) container PaaS                            | **(a)** primary and best-documented; (b) and (c) supported. Cheapest, fewest accounts, no processing limits.                                             |
| D2  | Object storage              | (a) S3-compatible only; (b) also a local-disk driver for single-server installs                           | **(a)** for v1. R2 recommended (no egress fees). Local disk removes one account but complicates backups, signed delivery, and scaling; revisit after v1. |
| D3  | Job execution               | (a) Postgres queue with worker + cron-tick modes; (b) pg-boss library; (c) hosted queue (Inngest, QStash) | **(a)**: small, inspectable, explicit states visible in admin, no extra account.                                                                         |
| D4  | Bulk downloads              | (a) pre-built split ZIP archives in the bucket; (b) on-the-fly streaming ZIP; (c) client-side ZIP         | **(a)**: works on every target, resumable, cheap repeat downloads. (b) is offered later as a fast path on Node hosts only if needed.                     |
| D5  | Variant formats             | (a) WebP + one JPEG; (b) AVIF + WebP + JPEG                                                               | **(a)**: AVIF roughly triples processing time and storage per photo for modest gains.                                                                    |
| D6  | Admin auth                  | (a) custom minimal session auth; (b) Better Auth / Auth.js                                                | **(a)**: tiny surface (password + sessions + invites), fully auditable, no adapter churn.                                                                |
| D7  | ORM                         | (a) Drizzle; (b) Prisma; (c) Kysely                                                                       | **(a)**: SQL-shaped, plain SQL migrations, no engine binary, works on serverless.                                                                        |
| D8  | Hosting model for galleries | (a) dedicated domain/subdomain only; (b) also subpath behind a reverse proxy                              | **(a)** for MVP; (b) documented later for advanced installers.                                                                                           |
