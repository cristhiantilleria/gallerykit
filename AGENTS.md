# AGENTS.md

Rules for anyone (human or coding agent) changing this repository. Read this file and
`docs/ROADMAP.md` before starting work.

## What GalleryKit is

Commercial, self-hosted software that photographers buy and run on their own infrastructure.
It is not a demo or a disposable MVP. Buyers own the database, the storage bucket, the domain,
and their customer relationships. Nothing may phone home.

## Approved stack (do not replace silently)

Accepted 2026-11-28 (see `docs/ARCHITECTURE.md` § Decisions).

- TypeScript (strict), Node.js LTS (24.x), pnpm with committed lockfile
- Next.js App Router (single application), Server Components by default
- PostgreSQL as the only required datastore (data, sessions, jobs, rate limits)
- Drizzle ORM with SQL migration files committed to the repo
- S3-compatible object storage via the AWS SDK v3 S3 client
- sharp (libvips) for image processing, run by the job runner
- Optional: Stripe (sales), SMTP (email)
- Tests: Vitest (unit/integration on PGlite), Playwright (end-to-end + axe)
- Node scripts outside Next.js run with `--conditions=react-server` so `server-only` imports work

Adding a runtime dependency requires a one-line justification in the PR/progress log and an
entry in `THIRD_PARTY_NOTICES.md` (created in Phase 1).

## Source layout (established in Phase 1)

```
src/
  app/                 Next.js routes only: pages, layouts, route handlers, server actions.
                       Thin. Parse input, call a service, render or redirect.
  ui/public/           Public design system and themes
  ui/admin/            Admin design system
  server/
    services/          Business logic (galleries, photos, sharing, proofing, orders, ...)
    policy/            Authorization policies. The only place access decisions are made.
    db/                Drizzle schema, migrations, query helpers
    jobs/              Job definitions and the job runner
    auth/              Admin sessions, visitor access grants, bootstrap
  integrations/        storage/ (s3, local), stripe/, email/ — adapters
  web/                 Next.js glue: cookies, actor resolution, action/route wrappers, CSRF
  shared/              Isomorphic constants and pure helpers (themes, colors) — no secrets
  worker.ts            Worker entrypoint (same codebase, separate process)
scripts/               migrate, dev-db (PGlite), seed-demo, reset-password
tests/unit/            Vitest against PGlite + local storage (services end to end)
tests/e2e/             Playwright journeys with axe accessibility checks
```

Dependency direction: `app` → `web` → `services` → (`policy`, `db`, `integrations`). Services never
import from `app`, `web`, `ui` or `next/*` (enforced by ESLint). Client Components never import from `server/` or `integrations/`.
Files under `server/` and `integrations/` start with `import "server-only"`.

## Non-negotiable rules

1. **Authorization lives in `server/policy`.** Every page, server action, route handler, and job
   that reads or mutates protected data calls a policy function. No inline ad-hoc checks.
2. **The server is authoritative** for prices, permissions, download rights, and object
   ownership. Never trust client-provided values for these.
3. **No secrets in client bundles.** Only variables explicitly prefixed `NEXT_PUBLIC_` reach the
   browser, and none of them may be secrets. Env is validated at startup.
4. **Private media never goes through shared caches** or the Next.js image optimizer.
5. **Optional integrations are optional.** The app must build, start, and pass tests with
   Stripe and SMTP unconfigured.
6. **No telemetry, no license checks, no calls to creator infrastructure.**
7. **Never suppress errors to get green.** No `@ts-ignore`, `eslint-disable` without a written
   reason, `.skip`ped tests, or `any` to silence the compiler.
8. **No destructive operations** (dropping data, deleting buckets, rewriting migrations that have
   shipped) without explicit authorization. Shipped migrations are immutable; add new ones.

## Workflow per phase

Before: read the repo and docs, list relevant ADRs, define scope and acceptance criteria, state
assumptions and risks. During: keep changes in scope; complete workflows, not placeholders;
update tests and docs with the code. Before declaring done, run:

```
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:e2e
pnpm db:migrate && pnpm db:check   # against a clean database (CI uses real PostgreSQL)
```

Then update `docs/ROADMAP.md`, `docs/PROGRESS.md`, and ADRs, and write the phase completion
report (summary, files, decisions, commands, real results, manual checklist, limitations, next
scope). Report anything not verified as **unverified**. By default, stop and wait for
authorization before the next phase (the product owner waived this for the MVP build on
2026-11-28; interrupt only for breaking decisions).

Local development: `pnpm db:dev` (PGlite) needs `DATABASE_POOL_MAX=1` and
`JOB_RUNNER_MODE=embedded`, as in `.env.example`.

## Conventions

- IDs: UUIDv7 generated in the app. Public-facing identifiers (slugs, order numbers) are separate.
- Timestamps: `timestamptz`, UTC. Money: integer minor units + ISO currency code.
- Tokens: 32 random bytes, base64url; store only SHA-256 hashes. Passwords: argon2id.
- Errors shown to visitors never leak whether a gallery exists when access is denied (use 404).
- Every mutation by an admin or visitor that matters for support writes an `audit_log` row.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
