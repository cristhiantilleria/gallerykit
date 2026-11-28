# ADR-0012: Drizzle ORM with committed SQL migrations

**Context.** Buyers own their database and must be able to inspect, back up and upgrade it.

**Decision.** Drizzle schema in TypeScript; generated SQL migration files committed and reviewed;
migrations run by `pnpm db:migrate` (and automatically by the Docker entrypoint, with a lock).
Shipped migrations are immutable.

**Alternatives.** Prisma (engine binaries, heavier serverless story); Kysely (excellent, but no
schema-to-migration tooling); raw SQL (more boilerplate for types).

**Consequences.** Upgrades are "pull, install, migrate, restart". Destructive migrations require a
two-release expand/contract pattern and changelog notice.
