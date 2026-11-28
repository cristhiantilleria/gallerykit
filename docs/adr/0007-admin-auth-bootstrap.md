# ADR-0007: Minimal custom admin auth with bootstrap secret

**Context.** Admin users are 1–5 people. Public registration must not exist. First-run setup must
not be claimable by whoever finds the URL first.

**Decision.** Email + password (argon2id), DB-backed opaque sessions in `__Host-` cookies, invite-
only additional admins, rate-limited login, password reset by owner (and by email link when SMTP is
configured; a CLI reset command otherwise). `/setup` requires `GALLERYKIT_BOOTSTRAP_SECRET` and
closes permanently once an owner exists (unique partial index). TOTP 2FA is planned post-MVP.

**Alternatives.** Better Auth / Auth.js (larger surface, adapter and version churn, features we
don't need); magic links only (requires SMTP, which is optional).

**Consequences.** We own security-critical code; it must have thorough tests (session fixation,
timing, rate limits, cookie flags). Small enough to audit.
