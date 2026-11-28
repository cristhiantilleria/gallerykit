# ADR-0009: Share links and proofing sessions are separate; tokens hashed

**Context.** "Anyone with the link can view" and "this specific client is choosing photos" have
different security and data needs.

**Decision.** `share_links` grant anonymous view (optional web downloads, optional password).
`proofing_sessions` identify a named client with favorites, comments, selection limit, download
policy, optional PIN. Both use 32-byte random tokens stored as SHA-256 hashes; both support
expiry, revocation, and rotation. Tokens are exchanged for per-gallery visitor sessions and
stripped from the URL.

**Alternatives.** One "link" type with flags (mixes identity with access; favorites from
anonymous visitors become ambiguous).

**Consequences.** Lost links cannot be re-displayed (only hashes are stored) — admins rotate to
get a new link. Two flows to test, but each is simpler.
