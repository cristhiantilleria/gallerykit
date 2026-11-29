# Roadmap

Each phase ends with the completion report defined in `AGENTS.md`, and work stops until the next
phase is authorized. **GalleryKit 1.0.0 was released on 2026-11-29.** The MVP is **standalone gallery deployment** (Phases 1–8), built on 2026-11-28 in one continuous pass at the owner's request; see PROGRESS.md for what was verified and what wasn't. Portfolio site,
embeds, and the headless API follow.

| Phase | Name                                    | Outcome                                                                                                                                                            | Status                                                                                                                         |
| ----- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| 0     | Architecture and product definition     | Docs, ADRs, data model, media strategy, deployment matrix                                                                                                          | **Complete — approved 2026-11-28**                                                                                             |
| 1     | Foundation                              | Running app skeleton: config, DB, migrations, setup, admin auth, policy core, modules, health, design tokens, CI                                                   | **Built (MVP) — see PROGRESS**                                                                                                 |
| 2     | Storage and uploads                     | Storage adapter, bucket health/CORS check, direct multipart uploads with progress/cancel/retry/resume                                                              | **Built (MVP) — see PROGRESS**                                                                                                 |
| 3     | Processing pipeline                     | Job runner (worker + tick), `photo.process`, variants, cleanup, admin job status                                                                                   | **Built (MVP) — see PROGRESS**                                                                                                 |
| 4     | Galleries and public delivery           | Gallery/section/photo admin, three themes, viewer, signed delivery, branding, gallery-only landing                                                                 | **Built (MVP) — see PROGRESS**                                                                                                 |
| 5     | Sharing and proofing                    | Share links, proofing sessions, favorites, comments, submit, restrictions, optional email                                                                          | **Built (MVP) — see PROGRESS**                                                                                                 |
| 6     | Downloads                               | Per-photo downloads, split ZIP archives, download grants                                                                                                           | **Built (MVP) — see PROGRESS**                                                                                                 |
| 7     | Commerce module                         | Products, Stripe Checkout, webhook fulfillment, orders admin, refunds                                                                                              | **Built (MVP) — see PROGRESS**                                                                                                 |
| 8     | Commercial readiness (MVP release)      | Docker Compose + Caddy, install/upgrade/backup/restore/troubleshooting/domain guides, demo mode, CHANGELOG, LICENSE, notices, v1.0.0                               | **Built (MVP) — see PROGRESS**                                                                                                 |
| 9     | B2B launch                              | Agency install script, versioned Docker images, multi-install CLI (health/upgrade), white-label admin login, agency guide and license; 3–5 design-partner agencies | **Released in 1.0.0** (releases, install.sh, gk, fleet.sh, agency guide; install + upgrade tested in CI). Design partners next |
| 10    | Deploy buttons and updates              | One-click deploy templates, in-app update mechanism with safe migrations, automatic backups + restore                                                              | Planned                                                                                                                        |
| 11    | Direct-to-photographer track (optional) | Importer from hosted gallery services, marketing site, self-serve checkout                                                                                         | Only if B2B validates demand                                                                                                   |
| 12    | Portfolio site module                   | Optional home, public gallery index, pages                                                                                                                         | Later                                                                                                                          |
| 13    | Embeds                                  | Embeddable gallery widget for existing sites                                                                                                                       | Later                                                                                                                          |
| 14    | Headless API                            | Versioned, token-authenticated, documented API                                                                                                                     | Later                                                                                                                          |

## Phase 1 — Foundation: scope

In scope:

- Repository scaffold per `AGENTS.md` layout; pnpm, Node 24 LTS pin (`.nvmrc`, `engines`),
  TypeScript strict, ESLint (incl. import-boundary rules), Prettier, Vitest, Playwright.
- Env validation (server/public split) with readable startup errors; `.env.example` documented.
- Drizzle setup; migrations for Phase 1 tables only: `settings`, `admin_users`, `admin_invites`,
  `admin_sessions`, `rate_limits`, `audit_log`.
- `/setup` with bootstrap secret → owner creation; setup closed afterwards.
- Admin login/logout, session management, invite admin, CLI password reset (`pnpm gk:reset-password`).
- `server/policy` core (Actor type, `can`/`assert`, admin roles) and module enforcement
  (`requireModule` / `assertModuleEnabled`) with Commerce/Portfolio flags present but no features.
- Postgres rate limiter applied to setup and login.
- Security headers + CSP; CSRF origin check helper for route handlers.
- `GET /api/health`; admin **System** page showing DB + migration status (other checks added in
  their phases).
- Admin shell (sidebar, header, light/dark), admin design tokens, base components needed for the
  above screens; public token architecture skeleton; gallery-only branded root landing.
- Local dev: `docker-compose.dev.yml` with Postgres (and an S3-compatible server reserved for
  Phase 2); documented alternative using a native Postgres install.
- CI workflow running format, lint, typecheck, unit, build, migrations on a clean DB, e2e.

Out of scope: storage, uploads, galleries, any public gallery UI, email sending, Stripe.

## Phase 1 — Acceptance criteria

Each criterion must be demonstrated by an automated test unless marked _manual_.

**Build & tooling**

1. `pnpm install --frozen-lockfile && pnpm build` succeeds on a clean clone with Node 24.
2. `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e` all pass with
   zero suppressed errors (no `@ts-ignore`, no skipped tests).
3. A lint rule fails the build if `src/server/**` or `src/integrations/**` is imported from a
   Client Component, or if services import `next/*`.
4. The production build output contains no server env values (test greps the client bundle for
   `SESSION_SECRET`/`DATABASE_URL` values set during build).

**Configuration** 5. Starting with a missing or malformed required env var exits non-zero with a message naming each
offending variable. 6. The app builds and starts with all optional integrations unset.

**Database** 7. `pnpm db:migrate` on an empty database creates the schema; re-running is a no-op. 8. Migrations are plain SQL files in the repo, and `pnpm db:check` reports no drift between
schema and migrations.

**Setup & auth** 9. `/setup` returns 404 when no bootstrap secret is provided or it is wrong; wrong attempts are
rate-limited (≥ 5 attempts/15 min per IP returns 429). 10. With the correct secret, an owner is created; afterwards `/setup` returns 404 permanently even
with the correct secret. Concurrent setup attempts create exactly one owner. 11. Login sets a `__Host-` cookie that is `HttpOnly`, `Secure` (in production), `SameSite=Lax`;
the session token is stored only as a hash. 12. Login is rate-limited per IP and per email; error messages do not reveal whether an email
exists; failed and successful logins write audit entries. 13. Sessions expire (idle and absolute), logout revokes server-side, and session id rotates on
login. 14. There is no route that creates an admin without an invite token or the owner session. 15. Admin role cannot access owner-only actions (manage admins, module toggles) at page, server
action, and route-handler level.

**Policy & modules** 16. Policy unit tests cover every action defined in Phase 1 for each actor kind
(anonymous, admin, owner, system). 17. With the Portfolio module disabled, its placeholder route returns 404 and a direct call to
its service function throws `ModuleDisabledError`; enabling it flips both. 18. Commerce cannot be enabled unless Stripe env vars are present and valid in format.

**Security headers** 19. All responses include CSP, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors
    'none'`; admin and authenticated responses are `Cache-Control: private, no-store`. 20. Mutating route handlers reject requests with a foreign or missing `Origin` (403).

**Health & UI** 21. `GET /api/health` returns 200 with `{status:"ok"}` when the DB is reachable and 503 otherwise,
without exposing details. 22. The System page shows DB connectivity and applied migration version. 23. Setup, login, admin shell, and System page pass automated axe checks (no serious/critical
violations) and are fully keyboard operable. 24. _Manual_: screens verified at 375 px and 1440 px widths, light and dark mode; reduced-motion
respected.

**Documentation** 25. README quick start reproduces a running local instance in ≤ 10 commands; `.env.example`
documents every variable as required/optional; PROGRESS and ROADMAP updated; ADRs moved to
Accepted (or amended) as implemented.

## Phase 1 — Risks and blockers

- **Local Docker/Postgres not installed** on the current development machine. Decision: tests and
  local development use PGlite (PostgreSQL compiled to WebAssembly) via `pnpm db:dev` (a local
  Postgres-protocol socket server), so no system install is needed. Verification against a native
  PostgreSQL server is done in CI (service container) and is reported as unverified locally.
- Local Node is 26.x; the project pins 24 LTS. Use a version manager (fnm/nvm/Volta) or CI will
  be the source of truth.
- Next.js version is pinned at Phase 1 start to the latest stable major; CSP-with-nonces and server
  action origin checks must be confirmed against that version's docs.
- argon2 native bindings must be verified on macOS arm64, Linux x64/arm64 (Docker), and Vercel.
