# ADR-0010: Optional Stripe with server pricing and idempotent fulfillment

**Context.** Photographers may sell downloads. Payment handling must never trust the client.

**Decision.** Commerce is an optional module using the photographer's own Stripe account.
Checkout Sessions are created server-side from DB products and the policy-checked cart; prices,
currency and quantities come from the DB. The webhook handler reads the raw body, verifies the
signature, inserts the event id into `stripe_events` (duplicate → no-op), and in one transaction
marks the order paid and creates download grants. The success page only shows status; it never
fulfills.

**Alternatives.** Payment Links (no per-order linkage to photos); fulfilling on redirect (spoofable).

**Consequences.** Orders may show "processing" briefly until the webhook arrives; the System page
shows last webhook received. Refunds revoke grants via `charge.refunded` events.
