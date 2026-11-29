# ADR-0018: Two-step sign-in with authenticator apps

**Status:** Accepted (2026-11-28).

**Context.** Admin accounts can reach every client's private photos. ADR-0007 deferred 2FA past the
MVP; it needs no product decision and no third-party service.

**Decision.** Optional per-admin TOTP (RFC 6238: SHA-1, 30 s, 6 digits, ±1 step) implemented with
Node's crypto, plus 10 single-use recovery codes (stored as SHA-256 hashes). Seeds are sealed with
AES-256-GCM using a key derived from `SESSION_SECRET` (HKDF). A correct password creates a
5-minute, 5-attempt login challenge (HttpOnly cookie); the session is created only after the
second step. Used time-steps are recorded so a code can't be replayed. `pnpm gk:reset-password`
also turns two-step sign-in off, for lost phones without recovery codes.

**Alternatives.** WebAuthn/passkeys (stronger, but harder to support for nontechnical users and
needs more UI); email codes (needs SMTP, which is optional); a third-party auth service (contrary
to the no-dependency principle).

**Consequences.** Rotating `SESSION_SECRET` makes sealed seeds unreadable: admins with two-step
sign-in must then use a recovery code or the CLI reset. An owner-enforced "require for everyone"
policy is a possible follow-up. Passkeys can be added later beside TOTP.
