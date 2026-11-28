# ADR-0011: Themes as code modules with tokens and typed options

**Context.** Themes must change composition, typography, presentation and navigation — more
than color swaps — while staying secure and maintainable.

**Decision.** A theme is a shipped code module: semantic token set + layout components + a zod
options schema. Galleries choose a theme and options; brand settings override a validated token
subset. Buyers with source access may add themes in code, following a documented contract.

**Alternatives.** Token-only themes (too limited); user-uploaded templates/HTML (security risk,
upgrade breakage, support burden).

**Consequences.** Every theme must meet accessibility and performance budgets; three themes in
MVP keeps that tractable.
