# Architectural Decision Records

Format: Context → Decision → Alternatives → Consequences. Status values: Proposed, Accepted,
Superseded. Phase 0 ADRs were accepted by the product owner on 2026-11-28 ("build the MVP").
A shipped ADR is never edited in substance; supersede it with a new one.

| ADR                                            | Title                                                          | Status   |
| ---------------------------------------------- | -------------------------------------------------------------- | -------- |
| [0001](0001-modular-monolith.md)               | Modular monolith on Next.js with a worker entrypoint           | Accepted |
| [0002](0002-postgres-only-datastore.md)        | PostgreSQL as the only required datastore                      | Accepted |
| [0003](0003-s3-compatible-direct-uploads.md)   | S3-compatible storage with direct multipart uploads            | Accepted |
| [0004](0004-private-media-delivery.md)         | Private media via render-time signed URLs, no image optimizer  | Accepted |
| [0005](0005-postgres-job-queue.md)             | Postgres job queue with worker and cron-tick modes             | Accepted |
| [0006](0006-split-zip-archives.md)             | Bulk downloads as pre-built split ZIP archives                 | Accepted |
| [0007](0007-admin-auth-bootstrap.md)           | Minimal custom admin auth with bootstrap secret                | Accepted |
| [0008](0008-app-layer-authorization-no-rls.md) | Application-layer authorization; RLS not relied on             | Accepted |
| [0009](0009-share-links-vs-proofing.md)        | Share links and proofing sessions are separate; tokens hashed  | Accepted |
| [0010](0010-stripe-optional-fulfillment.md)    | Optional Stripe with server pricing and idempotent fulfillment | Accepted |
| [0011](0011-themes-as-code.md)                 | Themes as code modules with tokens and typed options           | Accepted |
| [0012](0012-drizzle-orm.md)                    | Drizzle ORM with committed SQL migrations                      | Accepted |
| [0013](0013-headless-ready-services.md)        | Transport-agnostic services for a future headless API          | Accepted |
| [0014](0014-modules-dual-enforcement.md)       | Optional modules enforced in presentation and services         | Accepted |
| [0015](0015-embedded-job-runner.md)            | "Embedded" job-runner mode                                     | Accepted |
| [0016](0016-pglite-development-database.md)    | PGlite for tests and local development                         | Accepted |
| [0017](0017-derived-order-receipt-tokens.md)   | Order receipt links derived from SESSION_SECRET                | Accepted |
