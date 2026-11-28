# Configuration reference

All installation-level configuration is environment variables, validated at start-up: the server
refuses to start and lists every missing or invalid variable. Studio settings (branding, selling,
download defaults, admins) are edited in the admin, not here.

| Variable                                    | Required    | Default         | Description                                                                                                                                       |
| ------------------------------------------- | ----------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_URL`                                   | **Yes**     | —               | Public URL, no trailing slash. `https://` in production. Used for links, cookies (`__Host-` prefix when https) and the CSRF origin check.         |
| `DATABASE_URL`                              | **Yes**     | —               | PostgreSQL 16+ connection string.                                                                                                                 |
| `DATABASE_POOL_MAX`                         | No          | `10`            | Connections per process. 1–3 on serverless; **1** with the PGlite dev database.                                                                   |
| `SESSION_SECRET`                            | **Yes**     | —               | ≥ 32 characters. Signs local-storage URLs and derives order receipt links. Changing it invalidates existing receipt links. `openssl rand -hex 32` |
| `GALLERYKIT_BOOTSTRAP_SECRET`               | First run   | —               | ≥ 16 characters. Required to create the owner at `/setup`. Remove after setup.                                                                    |
| `STORAGE_DRIVER`                            | No          | `s3`            | `s3` (production) or `local` (development/demo only; refused in production unless `DEMO_MODE=true`).                                              |
| `S3_ENDPOINT`                               | With s3     | AWS             | e.g. `https://<account>.r2.cloudflarestorage.com`. Omit for AWS S3.                                                                               |
| `S3_REGION`                                 | No          | `auto`          | Region (`auto` for R2).                                                                                                                           |
| `S3_BUCKET`                                 | With s3     | —               | Private bucket name.                                                                                                                              |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | With s3     | —               | Key scoped to the bucket.                                                                                                                         |
| `S3_FORCE_PATH_STYLE`                       | No          | `false`         | `true` for providers that need path-style URLs (some self-hosted S3 servers).                                                                     |
| `LOCAL_STORAGE_DIR`                         | No          | `.data/storage` | Directory for the local driver.                                                                                                                   |
| `JOB_RUNNER_MODE`                           | No          | `worker`        | `worker` (separate `pnpm worker` process), `embedded` (inside the web server), or `tick` (serverless cron).                                       |
| `JOB_CONCURRENCY`                           | No          | `2`             | Photos processed in parallel per runner (each needs ~0.5–1 GB RAM for large files).                                                               |
| `CRON_SECRET`                               | With tick   | —               | Bearer token for `/api/jobs/tick`.                                                                                                                |
| `MAX_UPLOAD_MB`                             | No          | `100`           | Largest accepted original.                                                                                                                        |
| `ARCHIVE_PART_MB`                           | No          | `2048`          | Maximum size of one ZIP part for bulk downloads.                                                                                                  |
| `STRIPE_SECRET_KEY`                         | No          | —               | Enables the option to sell. `sk_live_…` or `sk_test_…`.                                                                                           |
| `STRIPE_WEBHOOK_SECRET`                     | With Stripe | —               | `whsec_…` for `/api/webhooks/stripe`.                                                                                                             |
| `SMTP_URL`                                  | No          | —               | Enables email (`smtps://user:pass@host:465`).                                                                                                     |
| `EMAIL_FROM`                                | With SMTP   | —               | Sender, e.g. `"Lumen Studio <hello@example.com>"`.                                                                                                |
| `DEMO_MODE`                                 | No          | `false`         | Read-only admin with the demo sign-in shown on the login page.                                                                                    |

Development only: `DEV_DB_PORT` (PGlite dev server port, default 5433), `NEXT_DIST_DIR`.

Secrets are only read on the server. Nothing in this table reaches the browser.
