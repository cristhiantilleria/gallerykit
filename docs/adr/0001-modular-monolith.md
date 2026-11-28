# ADR-0001: Modular monolith on Next.js with a worker entrypoint

**Context.** Buyers self-host on modest infrastructure and must be able to operate and upgrade it.
The product needs SSR pages, admin UI, uploads coordination, webhooks, and background processing.

**Decision.** One TypeScript package. One Next.js App Router app for all HTTP. A `worker`
entrypoint from the same codebase runs jobs. Internal boundaries (presentation / services /
policy / db / integrations) are enforced by directory conventions and lint import rules.

**Alternatives.** Separate API server + SPA (two deployables, duplicated auth); microservices
(operationally unjustifiable for one studio); monorepo with packages (tooling overhead without
multiple consumers yet).

**Consequences.** Single version to deploy and upgrade. Next.js major upgrades are the biggest
maintenance cost; mitigated by keeping business logic out of Next.js-specific code (ADR-0013).
