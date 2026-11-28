# ADR-0004: Private media via render-time signed URLs, no image optimizer

**Context.** Private gallery images must not leak through shared caches or optimization
endpoints. Grids show hundreds of images; per-image auth redirects would mean hundreds of
function invocations per page on serverless.

**Decision.** Pre-generate variants (MEDIA.md). After the policy check at page/chunk render, the
server signs short-lived GET URLs per variant, with expiries rounded to fixed windows so URLs are
cache-stable. Originals are delivered via an authorized redirect to a 10-minute signed URL.
The Next.js image optimizer is not used for gallery media.

**Alternatives.** Proxy all bytes through the app (bandwidth cost, Vercel egress, slow);
`next/image` optimizer (shared cache, per-transform billing, private-content risk); public bucket
with obscure keys (no revocation).

**Consequences.** Signed URLs are bearer tokens until expiry (≤ 2 h previews, 10 min originals):
documented residual risk. Revocation removes page access immediately but not already-issued
URLs. Public galleries could later use a CDN path for better caching.
