# Deployment Compatibility and Infrastructure Costs

## Compatibility matrix

| Target                                                            | Status                   | Web              | Job runner                                                                                                       | Postgres                                              | Storage                          | TLS / domain                                      | Accounts needed                     | Notes                                                                                           |
| ----------------------------------------------------------------- | ------------------------ | ---------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------- | ------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Docker Compose on a VPS** (Hetzner, DigitalOcean, Linode, etc.) | **Primary, recommended** | `web` container  | `worker` container (mode A)                                                                                      | Bundled `postgres` container, or managed              | R2 / B2 / S3 / any S3-compatible | Bundled Caddy, automatic Let's Encrypt            | VPS + bucket (2)                    | Lowest cost, no processing limits. Buyer handles OS updates; backups scripted.                  |
| **Plain Node.js** (systemd/PM2 on a server)                       | Supported                | `pnpm start`     | `pnpm worker`                                                                                                    | Any Postgres 16+                                      | Any S3-compatible                | Buyer's reverse proxy (Caddy/nginx docs provided) | Server + bucket (2)                 | Same code as Docker; for installers who avoid containers.                                       |
| **Container PaaS** (Railway, Render, Fly.io, Coolify)             | Supported                | Web service      | Second service running the worker                                                                                | Platform Postgres                                     | Any S3-compatible                | Platform-managed                                  | Platform + bucket (2)               | Two services required. Documented with one example platform; others by analogy.                 |
| **Vercel**                                                        | Supported with limits    | Vercel functions | Mode B: Vercel Cron → `/api/jobs/tick` (protected by `CRON_SECRET`), plus an `after()` kick on upload completion | Neon / Supabase / any reachable Postgres (pooled URL) | Any S3-compatible                | Vercel-managed                                    | Vercel + Postgres host + bucket (3) | Requires a paid plan for commercial use and frequent cron. Slower processing for large batches. |
| **Vercel web + external worker**                                  | Supported                | Vercel           | Docker worker on a small VPS                                                                                     | Shared                                                | Shared                           | Vercel                                            | 3–4                                 | For high-volume studios that want Vercel for the web tier.                                      |
| Static hosting / edge-only runtimes                               | **Not supported**        | —                | —                                                                                                                | —                                                     | —                                | —                                                 | —                                   | Needs Node.js runtime (sharp, S3 SDK, argon2).                                                  |

Requirements common to all: Node.js 24 LTS runtime, outbound HTTPS to the bucket, a public HTTPS
URL (`APP_URL`), and bucket CORS allowing the app origin.

## Cost assumptions

Prices are **assumptions as of 2026-11 that must be re-verified before each release**; providers
change pricing. Figures are USD per month, excluding the photographer's domain (~$10–20/year).

| Item                                        | Assumed price                                                                |
| ------------------------------------------- | ---------------------------------------------------------------------------- |
| Small VPS (2 vCPU, 4 GB RAM, 40–80 GB disk) | $5–$15                                                                       |
| Cloudflare R2 storage                       | ~$0.015/GB-month, **no egress fees**, small free tier                        |
| Backblaze B2                                | ~$6–7/TB-month; free egress up to a multiple of stored data                  |
| AWS S3 Standard                             | ~$0.023/GB-month + ~$0.09/GB egress                                          |
| Managed Postgres (Neon/Supabase)            | Free tier sufficient for metadata at small scale; ~$19–25 paid               |
| Vercel Pro                                  | ~$20 per member; Hobby plan is non-commercial                                |
| Stripe                                      | Per-transaction fees only (e.g., ~2.9% + $0.30 for US cards); no monthly fee |
| SMTP (optional)                             | Free tiers usually suffice (a few hundred emails/month)                      |

Database size is small (metadata only): roughly 2–5 KB per photo including variants and jobs →
100,000 photos ≈ under 1 GB.

Storage per photo: original (assume 12 MB average) + derivatives (~1.5 MB total for five WebP
sizes + social JPEG) ≈ 13.5 MB.

### Scenarios

| Scenario                                       | Data    | Docker + R2                | Vercel + Neon + R2        | Docker + AWS S3              |
| ---------------------------------------------- | ------- | -------------------------- | ------------------------- | ---------------------------- |
| Starter: 25 galleries/yr × 400 photos          | ~135 GB | VPS $6 + R2 $2 ≈ **$8**    | $20 + $0 + $2 ≈ **$22**   | $6 + $3.10 storage + egress* |
| Busy: 60 galleries/yr × 800 photos, 3 yrs kept | ~1.9 TB | VPS $12 + R2 $29 ≈ **$41** | $20 + $19 + $29 ≈ **$68** | $12 + $44 + egress*          |

\*Egress dominates on AWS: each full 10 GB gallery download costs ~$0.90; 60 galleries × 3
downloads ≈ $160/year. Gallery browsing adds derivative egress. Hence the R2/B2 recommendation.

Processing cost is included in the VPS. On Vercel, processing consumes function CPU time; at the
Busy scenario (~48,000 photos/year, ~2 s each) that is ~27 CPU-hours/year — within typical plan
allowances but must be verified against current Vercel pricing in Phase 3.

## Operational requirements summary (for the sales page)

- Required: a server or platform that runs Node.js (or Docker), PostgreSQL, an S3-compatible
  bucket, a domain or subdomain.
- Optional: Stripe account (to sell), SMTP credentials (to send email).
- No GalleryKit account, subscription, or license server.
