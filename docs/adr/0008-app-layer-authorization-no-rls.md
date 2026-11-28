# ADR-0008: Application-layer authorization; RLS not relied on

**Context.** The directives ask for gallery- and photo-level authorization and an explicit
statement of the database trust model and RLS limitations.

**Decision.** All authorization decisions are made in `server/policy` and applied by services
(including SQL listing predicates). The browser never connects to the database. RLS is not used
as a security boundary.

**Alternatives.** Postgres RLS with per-request `SET` of the actor (adds complexity; a bug in
setting context fails open or closed globally; duplicates logic in SQL); Supabase client-side
access with RLS (exposes the DB to browsers; contrary to the architecture).

**Consequences.** `DATABASE_URL` is a full-trust credential. Policy code must be exhaustively
unit-tested, and integration tests cover every route for unauthorized access. Supabase users must
disable the Data API or lock all tables (documented hard requirement).
