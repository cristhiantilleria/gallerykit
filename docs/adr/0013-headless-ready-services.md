# ADR-0013: Transport-agnostic services for a future headless API

**Context.** A versioned headless API and embeds are planned after the MVP. Building the API now
is premature; making it impossible later is costly.

**Decision.** Services accept `(actor, validatedInput)` and return plain data or typed errors.
They never import Next.js APIs, read cookies, or receive `Request` objects. Actor resolution lives
in the presentation layer. Input schemas (zod) are shared and will become the API's contract.

**Alternatives.** Build `/api/v1` now (scope creep, unversioned surface to support); put logic in
server actions (couples logic to Next.js).

**Consequences.** Slight indirection in pages/actions. An import-boundary lint rule enforces it.
API tokens, versioning policy and OpenAPI docs are designed in the API phase.
