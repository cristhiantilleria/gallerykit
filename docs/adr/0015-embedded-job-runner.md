# ADR-0015: "Embedded" job-runner mode

**Status:** Accepted (2026-11-28, during implementation).

**Context.** ADR-0005 defined two runner modes (worker, tick). Small single-server installs and the
PGlite development database both benefit from a single process: PGlite serves one Postgres session,
and a second process interleaves statements with the first.

**Decision.** Add `JOB_RUNNER_MODE=embedded`: the web server starts the same worker loop from
`instrumentation.ts`. Docker Compose still uses a separate worker by default; `.env.example` uses
embedded for local development.

**Consequences.** Simplest possible deployment (one process). Heavy processing shares CPU with
page rendering, so busy studios should use `worker`. No new code paths: it reuses `runWorker`.
