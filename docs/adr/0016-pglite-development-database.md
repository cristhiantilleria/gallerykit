# ADR-0016: PGlite for tests and local development

**Status:** Accepted (2026-11-28).

**Context.** Phase 1 needed PostgreSQL to verify migrations and run tests, but the development
machine had neither Docker nor PostgreSQL, and requiring them raises the bar for contributors.

**Decision.** Tests run every service against PGlite (PostgreSQL compiled to WebAssembly)
in-process, applying the real migrations. `pnpm db:dev` serves PGlite over the Postgres wire
protocol for local development. Production always uses real PostgreSQL; CI also runs migrations
against a real PostgreSQL service.

**Consequences.** `pnpm install && pnpm test` works anywhere Node runs. The dev server must use one
connection (`DATABASE_POOL_MAX=1`, `JOB_RUNNER_MODE=embedded`). Behaviour that differs between
PGlite and server PostgreSQL (connection-level concurrency) is only exercised in CI.
