# ADR-0005: Postgres job queue with worker and cron-tick modes

**Context.** Processing and archive builds need persistent states, bounded retries, idempotency,
and must run on both long-running hosts and Vercel.

**Decision.** A `jobs` table claimed with `FOR UPDATE SKIP LOCKED` and leases. Two runner modes
share the same code: **worker** (long-running loop, concurrency N, schedules periodic jobs) and
**tick** (`POST /api/jobs/tick`, authenticated by `CRON_SECRET`, runs jobs until a time budget is
spent; invoked by Vercel Cron and kicked via `after()` when uploads complete). Every job type is
designed to finish within one tick budget (e.g., split archives). Jobs carry idempotency keys;
handlers are safe to re-run.

**Alternatives.** pg-boss (good, but its own schema/semantics, less visible state for the admin
UI); hosted queues like Inngest/QStash (extra account, external dependency); BullMQ (needs Redis).

**Consequences.** ~300 lines of runner code to own and test (claiming, leases, backoff, dead
letter). Throughput on Vercel is lower; documented. The admin System page shows backlog, failures
and runner heartbeat with a retry button.
