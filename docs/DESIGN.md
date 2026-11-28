# Design Direction

Two design systems sharing one token architecture.

|           | Public (client-facing)                                      | Admin                                              |
| --------- | ----------------------------------------------------------- | -------------------------------------------------- |
| Goal      | Photographs first; the interface recedes                    | Fast, repeatable work across thousands of items    |
| Character | Editorial, immersive, quiet confidence, print-like          | Restrained, dense, predictable                     |
| Variation | Themes change composition, type, navigation, gallery layout | One fixed look; light and dark                     |
| Brand     | Photographer's brand only (white-label)                     | GalleryKit's neutral UI; studio logo in the header |

## Product design principles (in priority order)

1. **Obvious and easy.** Every screen has one clear next step. If a photographer has to wonder
   "what do I press now?", the screen has failed.
2. **Speak the photographer's language.** No system words in the UI ("visibility", "proofing
   session", "derivative"). Ask "Who can see this gallery?", offer "Only people with the link".
3. **Defaults work.** A gallery can be uploaded and shared without touching a setting.
4. **Always show what's happening.** "Uploading 412 of 1,200", "3 photos need attention",
   "Anna picked 48 of 50". Nothing waits silently.
5. **Problems come with the fix.** Every error says what happened and the one next thing to do.
6. **Clients learn nothing.** One link, no account, a heart to favorite, a download button.
7. **Photos first, controls second.**

Consequences for structure:

- The gallery page is the editor: drop files onto it, reorder in place, press **Share**.
- One **Share** dialog offers three plain choices — "A client who picks favorites" (proofing
  session), "Anyone with the link" (share link), "Everyone" (public). The underlying model is
  unchanged.
- Admin navigation: **Galleries, Clients, Settings** (+ Orders when selling is on). System health
  is a status indicator that only speaks up when something needs attention.
- First run is a guided checklist (logo, website link, first gallery, test share), not a form.

## Visual principles

1. **The photograph is the loudest element.** UI chrome uses neutral surfaces, thin rules, and
   type — not cards, gradients, glows, or drop shadows. Rounded corners default to 0–2 px in
   public themes.
2. **Typography carries the brand.** Hierarchy comes from scale, weight, and spacing, not color.
3. **Motion is functional.** Crossfades and position changes ≤ 200 ms; no parallax, no scroll-
   jacking, no autoplay. All motion disabled under `prefers-reduced-motion: reduce`.
4. **No generic dashboard look** in admin: no KPI tiles, no decorative charts, no colored icon
   circles. Tables, lists, and the photo grid are the product.
5. **WCAG 2.2 AA everywhere**, including brand overrides.

## Token architecture

Three tiers, implemented as CSS custom properties (no runtime CSS-in-JS):

1. **Reference tokens** — raw values: `--ref-gray-50…950`, `--ref-size-…`, font stacks.
2. **Semantic tokens** — what components use:
   - Color: `--color-surface`, `--color-surface-raised`, `--color-text`, `--color-text-muted`,
     `--color-accent`, `--color-on-accent`, `--color-border`, `--color-focus`,
     `--color-danger`, `--color-success`, `--color-photo-matte` (background behind images)
   - Type: `--font-display`, `--font-text`, `--font-label`, `--text-xs…3xl` (fluid `clamp()`
     scale), `--leading-tight|normal|loose`, `--tracking-label`
   - Space: `--space-1…12` (4 px base), `--gutter`, `--photo-gap`
   - Layout: `--measure` (text width), `--content-max`, `--header-height`
   - Border/elevation: `--border-hairline`, `--radius-ui`, `--radius-photo` (default 0),
     `--elevation-overlay` (only for menus/dialogs)
   - Motion: `--duration-fast|base`, `--ease-standard`; both resolve to `0ms` under reduced motion
3. **Theme / brand overrides** — a theme sets semantic tokens; the photographer's brand settings
   override a validated subset (accent, surface pair, font pairing).

Brand override validation: computed contrast of `text/surface`, `on-accent/accent`, and
`focus/surface` must meet AA (4.5:1 text, 3:1 UI). Failing choices are rejected with an
explanation and the closest passing alternative.

## Public themes (MVP ships three)

Themes are code modules (ADR-0011): a token set + layout components (`Cover`, `GalleryNav`,
`PhotoGrid`, `Viewer`, `Footer`) + a typed options schema (e.g., grid style, cover style).

| Theme         | Composition                                                                          | Typography                                       | Gallery presentation                                              | Navigation                                    |
| ------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------ | ----------------------------------------------------------------- | --------------------------------------------- |
| **Monograph** | Asymmetric editorial cover: large title set against a cropped hero, generous margins | Serif display, small-caps sans labels            | Justified rows with section titles as chapter openers             | Minimal top bar; sections as a numbered index |
| **Darkroom**  | Full-bleed hero, near-black matte, image-to-edge                                     | Neutral grotesk; monospace for metadata/captions | Uniform grid with large gaps, or single-column immersive sequence | Overlay navigation that hides on scroll       |
| **Plain**     | Centered, quiet, white matte; nearly invisible UI                                    | Single grotesk family                            | Masonry (preserves aspect ratios)                                 | Sticky section tabs                           |

Font candidates (self-hosted, OFL-licensed; final selection after visual review in Phase 4):
display serifs such as Newsreader or Source Serif 4; grotesks such as Inter or Instrument Sans;
mono such as IBM Plex Mono. No runtime calls to font CDNs (privacy, GDPR, white-label).

### Shared public patterns

- **Viewer (lightbox)**: full-viewport, matte background, keyboard (← → Esc, F favorite, D
  download), swipe on touch, focus trapped and restored, preloads neighbors, announces position
  ("Photo 12 of 840") via live region. URL reflects the open photo so it can be shared/back-
  buttoned.
- **Progressive loading**: blurred placeholder → responsive `srcset`; aspect ratio reserved to
  avoid layout shift; pages of ~100 photos with virtualization beyond ~1,000.
- **Proofing affordances**: favorite toggle and comment are visible but quiet (outline icon + label
  on focus/hover; always visible on touch); selection counter and limit in a persistent, unobtrusive
  bar; "Submit selections" is the only high-emphasis action.
- **Gallery-only mode root**: a branded landing (logo, studio name, return-to-website link,
  "Have a gallery link? Paste it here" field) instead of portfolio pages.
- **Mobile first**: single-hand navigation in the viewer; tap targets ≥ 44 px (exceeds the 24 px
  AA minimum).

## Admin design system

- **Type**: one grotesk family, tabular numerals for counts/sizes/money, 14 px base, compact
  line heights.
- **Color**: neutral grays, one accent for primary actions and focus, semantic danger/success.
  Light and dark modes (follows OS by default).
- **Layout**: top or left navigation (Galleries, Clients, Orders*, Settings; System reachable
  from the status indicator), content area with
  page header + primary action; detail views use a split layout (grid + inspector panel).
  *Orders appears only when the Commerce module is enabled.
- **Components**: Button (primary, secondary, quiet, danger), IconButton (always with accessible
  name + tooltip), TextField, Select, Combobox, Checkbox, Switch, Dialog, Sheet, Menu, Toast,
  Table, EmptyState, Banner (for health warnings), ProgressList (uploads), PhotoGrid with
  selection, Tabs, Badge for status only.
- **Efficiency for repetitive work**:
  - Multi-select in the photo grid: click, Shift-click range, ⌘/Ctrl-A, drag-to-reorder, arrow-key
    navigation, Space to toggle selection; bulk actions bar (hide, restrict, move to section,
    set cover, delete).
  - Command palette (⌘/Ctrl-K) for navigation and common actions.
  - Inline editing of captions/alt text with Enter to save, Esc to cancel, Tab to next photo.
  - Upload panel persists across admin navigation and shows per-file states.
  - Every destructive action is undoable for a short window or requires typed confirmation for
    irreversible ones (e.g., permanently delete a gallery).
- **States**: every list has designed empty, loading (skeleton matching final layout), error
  (what happened + what to do), and partial states (e.g., 3 photos failed processing → retry).

## Accessibility (WCAG 2.2 AA)

- Keyboard operable everywhere; visible focus indicator (2 px, ≥ 3:1) never removed; no keyboard
  traps except intentional, escapable dialog focus traps.
- Focus not obscured by sticky headers/bars (2.4.11).
- Target size ≥ 24 × 24 CSS px (2.5.8); drag-to-reorder has a non-drag alternative (move up/down,
  "Move to position…") per 2.5.7.
- Alt text: per-photo field, bulk "apply to selected"; fallback `"{Gallery title}, photo {n} of
{total}"` — never filenames.
- Contrast validated for all theme × brand combinations; captions over images use a scrim.
- Forms: labels, inline errors associated via `aria-describedby`, no CAPTCHA-style cognitive tests
  for authentication (3.3.8); password managers supported (no paste blocking).
- Automated checks (axe via Playwright) on key pages in CI from Phase 1; manual screen reader pass
  (VoiceOver + NVDA) before each release.

## Anti-patterns (rejected in review)

Rounded "card" grids around photos, gradient backgrounds, glassmorphism, oversized drop
shadows, icon-only buttons without labels, animated counters, confetti, hover-zoom on thumbnails,
watermark-like UI overlays, stock "SaaS hero" layouts, "Powered by" badges forced on clients.
