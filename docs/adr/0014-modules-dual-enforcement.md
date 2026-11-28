# ADR-0014: Optional modules enforced in presentation and services

**Context.** Commerce, Portfolio site, Embeds and API are optional. Gallery-only deployments must
not expose portfolio routes; disabled features must be unreachable, not merely hidden.

**Decision.** Module flags live in `settings.modules` (owner-editable in admin; Commerce also
requires Stripe env to be valid). Enforcement: (1) each optional module's route group layout
calls `requireModule()` → 404 when disabled, and navigation omits it; (2) every service
function of that module calls `assertModuleEnabled()` → `ModuleDisabledError`, which also covers
server actions, route handlers and jobs. Core is always on.

**Alternatives.** Build-time flags (forces rebuilds, bad for nontechnical owners); UI-only hiding
(insecure).

**Consequences.** Tests assert both layers for each module. Disabling a module never deletes its
data.
