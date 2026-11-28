# ADR-0017: Order receipt links derived from SESSION_SECRET

**Status:** Accepted (2026-11-28).

**Context.** Buyers need a receipt link that downloads their purchase, emailed by the webhook
handler after payment. Tokens are stored only as hashes (ADR-0009), so the webhook can't recover a
random token created at checkout.

**Decision.** The receipt token is `HMAC-SHA256(SESSION_SECRET, "order-access:" + orderId)`; only its
SHA-256 hash is stored and it doubles as the order's download-grant credential.

**Alternatives.** Store the token encrypted (more key management); email at checkout before payment
(wrong timing); rely only on Stripe's receipt (no download link).

**Consequences.** Rotating `SESSION_SECRET` invalidates outstanding receipt links (documented in
OPERATIONS.md). Order ids are unguessable UUIDv7s, but the HMAC — not id secrecy — is what
protects the link.
