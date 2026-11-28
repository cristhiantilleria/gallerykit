# ADR-0002: PostgreSQL as the only required datastore

**Context.** Sessions, rate limits, and jobs typically pull in Redis. Each extra service is one
more account, cost, and failure mode for a nontechnical owner.

**Decision.** PostgreSQL 16+ stores domain data, sessions, persistent rate-limit counters, job
queue, and audit log. No Redis, no SQLite option.

**Alternatives.** Redis/Upstash (extra account); SQLite (simplest single-box, but incompatible
with serverless targets and concurrent worker + web processes; supporting two databases doubles
testing).

**Consequences.** Rate limiting and job claiming cost a few queries per request/job — negligible
at studio scale. Serverless deployments need a pooled connection string. Cleanup jobs keep
counter and job tables small.
