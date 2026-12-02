---
name: GalleryKit Sales Site (gallerykit.pics)
description: Issue one of a photography magazine. White coated stock, black ink, one cobalt spot ink.
colors:
  spot-cobalt: "#1f3dff"
  spot-cobalt-deep: "#142ad1"
  on-spot: "#ffffff"
  on-spot-muted: "rgb(255 255 255 / 0.84)"
  paper: "#ffffff"
  paper-2: "#f3f3f1"
  ink: "#0e0e0e"
  ink-2: "#4b4b4b"
  rule: "#0e0e0e"
  hair: "#dcdcd8"
typography:
  masthead:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "15vw"
    fontWeight: 900
    lineHeight: 0.78
    letterSpacing: "-0.04em"
    fontVariation: "'wdth' 125"
  display:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(3rem, 8.8vw, 9.5rem)"
    fontWeight: 900
    lineHeight: 0.86
    letterSpacing: "-0.04em"
    fontVariation: "'wdth' 125"
  headline:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(3rem, 7vw, 6rem)"
    fontWeight: 800
    lineHeight: 0.9
    letterSpacing: "-0.025em"
    fontVariation: "'wdth' 72"
  cover-line:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(2.5rem, 5vw, 5.6rem)"
    fontWeight: 800
    lineHeight: 0.92
    letterSpacing: "-0.02em"
    fontVariation: "'wdth' 78"
  title:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(1.5rem, 2.4vw, 2.2rem)"
    fontWeight: 800
    lineHeight: 1.02
    letterSpacing: "-0.01em"
    fontVariation: "'wdth' 78"
  numeral:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(4rem, 7vw, 6rem)"
    fontWeight: 900
    lineHeight: 0.9
    letterSpacing: "-0.04em"
    fontFeature: "'tnum', 'lnum'"
    fontVariation: "'wdth' 110"
  body:
    fontFamily: "Source Serif 4, Iowan Old Style, Georgia, serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.55
  dek:
    fontFamily: "Source Serif 4, Iowan Old Style, Georgia, serif"
    fontSize: "clamp(1.15rem, 1.5vw, 1.4rem)"
    fontWeight: 400
    lineHeight: 1.45
  caption:
    fontFamily: "Source Serif 4, Iowan Old Style, Georgia, serif"
    fontSize: "0.95rem"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1
    fontVariation: "'wdth' 88"
  button:
    fontFamily: "Archivo, Helvetica Neue, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.005em"
    fontVariation: "'wdth' 112"
  code:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "clamp(0.85rem, 1.05vw, 1rem)"
    fontWeight: 400
    lineHeight: 1.65
rounded:
  none: "0"
spacing:
  page-margin: "clamp(16px, 3.2vw, 48px)"
  gutter: "clamp(16px, 2vw, 32px)"
  section: "clamp(88px, 11vw, 176px)"
  spread: "clamp(96px, 12vw, 192px)"
  block: "clamp(40px, 5vw, 72px)"
components:
  button-spot:
    backgroundColor: "{colors.spot-cobalt}"
    textColor: "{colors.on-spot}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0 22px"
    height: "52px"
  button-spot-hover:
    backgroundColor: "{colors.spot-cobalt-deep}"
  button-paper:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.spot-cobalt}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0 22px"
    height: "52px"
  button-paper-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  button-outline-paper:
    textColor: "{colors.on-spot}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0 22px"
    height: "52px"
  button-outline-paper-hover:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.spot-cobalt}"
  button-ghost:
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0 22px"
    height: "52px"
  button-ghost-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  issue-line:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
    height: "52px"
  buy-link:
    backgroundColor: "{colors.spot-cobalt}"
    textColor: "{colors.on-spot}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "34px"
  price-box:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "20px 20px 16px"
    width: "320px"
  price-spread:
    backgroundColor: "{colors.spot-cobalt}"
    textColor: "{colors.on-spot}"
    typography: "{typography.display}"
  terminal:
    backgroundColor: "{colors.ink}"
    textColor: "#f1f1ee"
    typography: "{typography.code}"
    rounded: "{rounded.none}"
    padding: "clamp(22px, 3vw, 40px)"
  plate-caption:
    textColor: "{colors.ink-2}"
    typography: "{typography.caption}"
---

# Design System: GalleryKit Sales Site (gallerykit.pics)

Scope: the static marketing site in `site/` (`index.html`, `license.html`, `privacy.html`, one shared `styles.css`). This is a separate world from the product app's design system in `docs/DESIGN.md`; neither inherits from the other. Sidecar: `.impeccable/site-design.json`.

## Overview

**Creative North Star: "Issue One"**

The site is printed, not rendered: issue one of a modern photography magazine on bright white coated stock, black ink, and a single cobalt spot ink. Every surface reads as a page of that issue: a cover with a full-bleed photograph and the masthead printed over it, a table of contents, features that open on a photographic plate, numbered Fig. plates with caption lines, a full-bleed cobalt price spread, a letters page, a back cover, and a colophon. The joke the world owns is the cover price: the cover-price box with its barcode is where a magazine would sell a subscription, and here it says "No subscription. Pay once."

Density is editorial: big photographs and big condensed headlines separated by generous vertical rhythm, with reading text in a serif at comfortable measure. Structure comes from rules (black rules and pale hairlines), a 12-column grid, and type width, never from boxes, cards, or shadows. Archivo's width axis does the expressive work: fully expanded and black for the masthead and spread titles, condensed and heavy for headlines.

Photography is real and licensed, credited where it sits and again in the colophon. Product screens appear as Fig. plates and are real captures of GalleryKit with demo content.

**Key Characteristics:**

- One spot ink (cobalt) on white paper and black ink; no other hue.
- Archivo variable width (expanded 125 to condensed 72) against Source Serif 4 reading text.
- Zero radius everywhere; rules and hairlines instead of containers; no shadows.
- Full-bleed photography with print-style credits (vertical on the cover, flat under openers).
- Magazine furniture as components: issue line, masthead, cover lines, cover-price box with barcode, contents, Fig. plates, letters, back cover, colophon.

## Colors

A print palette: paper, two inks, one spot. The spot is the only chroma on the page.

### Primary

- **Cobalt Spot Ink** (`spot-cobalt`): the masthead printed over the cover photograph, the wordmark on legal pages, the full-bleed price spread background, the primary Buy button, the Buy link in the issue line, the GalleryKit row of the costs table, contents-row hover, text selection, and the focus ring.
- **Deep Cobalt** (`spot-cobalt-deep`): hover state of spot-filled buttons and the issue-line Buy link only.
- **On Spot** (`on-spot`) and **On Spot Muted** (`on-spot-muted`): text and rules on the cobalt spread; muted for deks, the "for" line, struck prices, and fine print. Edition list rules on the spread use white at 32% opacity.

### Neutral

- **Coated White** (`paper`): the page, the issue line, the cover-price box, paper buttons.
- **Proof Grey** (`paper-2`): the full-bleed plate band behind wide screenshots; the scrollbar track.
- **Black Ink** (`ink`): text, heavy 2px rules, the terminal block, ghost-button borders, the barcode.
- **Grey Ink** (`ink-2`): deks, nav links at rest, captions, table values, colophon text.
- **Rule** (`rule`): 1px structural rules (issue line, contents, facts, letters, colophon). Same value as ink; named separately because it is the rule role.
- **Hairline** (`hair`): pale 1px rules inside the price box and costs table, and the 1px frame around screenshot plates.

### Named Rules

**The One Spot Rule.** Cobalt is the only hue. It owns the masthead, the price spread, and the Buy action; everything else is ink on paper. A second accent color breaks the print.

**The Spread Rule.** Cobalt as a large field appears once: the full-bleed price spread. Elsewhere it is ink on paper (masthead, wordmark, buttons, one highlighted table row).

## Typography

**Display Font:** Archivo variable, width axis 62 to 125 (with Helvetica Neue, Arial)
**Body Font:** Source Serif 4 variable, optical size, roman and italic (with Iowan Old Style, Georgia)
**Code Font:** system monospace (ui-monospace, SF Mono, Menlo, Consolas)

**Character:** A grotesque that changes width the way a magazine art director would set it, expanded black for the nameplate and condensed heavy for cover lines and headlines, against a calm, optically sized book serif for everything meant to be read.

### Hierarchy

- **Masthead** (900, 15vw, line-height 0.78, wdth 125, -0.04em, cobalt): the GalleryKit nameplate across the full cover width. One per page.
- **Display** (900, clamp(3rem, 8.8vw, 9.5rem) / 0.86, wdth 125, -0.04em): the price-spread title and the back-cover title (to clamp(3.4rem, 10vw, 9.5rem)).
- **Headline** (800, clamp(3rem, 7vw, 6rem) / 0.9, wdth 72, -0.025em): feature heads; a small variant clamp(2.4rem, 5vw, 4.4rem) for Letters and secondary features.
- **Cover line** (800, clamp(2.5rem, 5vw, 5.6rem) / 0.92, wdth 78): the single dominant cover line. Secondary cover lines are Archivo 600 at wdth 92 with 900-weight tabular numerals at wdth 112.
- **Title** (800, clamp(1.5rem, 2.4vw, 2.2rem) / 1.02, wdth 78 to 85): contents rows, "In this issue", sub-heads (wdth 82), edition names (wdth 85). Facts terms and letter questions step down to 1.1 to 1.15rem at wdth 90.
- **Numeral** (900, clamp(4rem, 7vw, 6rem) / 0.9, wdth 110, tabular lining): edition prices. Price-box amounts are 800 at 1.35rem, also tabular lining.
- **Body** (Source Serif 4, 400, 1.125rem / 1.55; 1.0625rem under 720px): reading text. Deks run clamp(1.15rem, 1.5vw, 1.4rem) / 1.45; lead paragraphs clamp(1.4rem, 2vw, 1.85rem) / 1.3.
- **Caption** (Source Serif 4, 0.95rem / 1.45, ink-2, max 62ch): Fig. captions, led by "Fig. N" in Archivo 800 0.85rem in ink.
- **Label** (Archivo 600, 0.875rem, wdth 88): the issue line and nav. Photo credits are Archivo 500, 0.75rem, +0.02em.
- **Button** (Archivo 700, 1rem, wdth 112, -0.005em).

### Named Rules

**The Width Axis Rule.** Hierarchy is set with width as much as size: expanded (wdth 110 to 125) is reserved for the nameplate, spread titles, and prices; headlines and titles are condensed (wdth 72 to 90). Never set a headline in the expanded cut.

**The Reading Serif Rule.** Anything read as a sentence (deks, body, captions, letters, fine print) is Source Serif 4. Archivo is for things that are seen: names, heads, numbers, labels, buttons.

**The Tabular Price Rule.** Every price and cover numeral uses tabular lining figures. Struck-through original prices are lighter (500) and muted, never removed.

## Layout

A 12-column grid with `page-margin` outside and `gutter` between columns. Sections re-declare the 12-column grid and children align to it through `subgrid` (feature heads, spreads, install grid, editions). Recurring column splits: headline 1 to 7 with dek 9 to 12; contents title 1 to 3 with list 4 to 12; phone plate 2 to 4 with text column 6 to 12; terminal 1 to 7 with facts 9 to 12; letters title 1 to 3 with two text columns 5 to 12.

Vertical rhythm is by section: `section` spacing before features, letters and the brand plate; `spread` spacing before the price spread; `block` spacing between plates within a feature. Reading measure is capped (captions 62ch, column 44rem, colophon 70ch, back note 34ch).

Full-bleed elements break out of the page margin with a negative margin equal to it: the feature opener photograph, the proof-grey plate band, and the cover and back-cover photographs.

**Responsive.** At 1100px and below: the issue-line nav hides (the Buy link stays), heads and deks go full width, contents become two columns, terminal and facts stack with facts in two columns, letters stack. At 720px and below: body steps down to 1.0625rem; the cover becomes auto-height, secondary cover lines hide, the cover-price box drops out of the photo into flow below it, and the vertical credit turns horizontal; contents, facts, trio plates, letters and editions go single column; the costs table becomes stacked rows; edition and back-cover buttons go full width; the price title wraps at 10.5vw; the back-cover credit hides because the colophon carries it.

**Motion.** Two entrance moves, both print metaphors, on one easing (`cubic-bezier(0.16, 1, 0.3, 1)`): the cover photograph "develops" (1.6s from scale 1.05 with lowered contrast) and the cover-price box "lifts" 14px into place (1.2s, 0.3s delay). Buttons and contents heads transition color in 0.18s; buttons press 1px on active. All of it is off under `prefers-reduced-motion`, including smooth scrolling.

## Elevation & Depth

Flat. There are no shadows anywhere. Depth comes from the printed page itself: things sit on the photograph (masthead, cover lines, price box, credits) or on the cobalt spread, and sections are separated by rules and whitespace. The only layering is the cover-price box over the cover photograph, and it is a solid white panel, not a floating card.

### Named Rules

**The Printed Page Rule.** Nothing casts a shadow. If something must stand apart, give it paper (white panel), ink (terminal), or spot (spread), and a rule.

## Shapes

Square everywhere: zero radius on buttons, panels, plates and photographs. Rules carry the structure in two weights: 2px black for openings (top of a feature head, first contents row, top cover-line rules, the GalleryKit costs row, the first edition, the Letters head) and 1px for row separators; pale 1px hairlines for quiet internal division and for framing screenshot plates. The only drawn ornament is the cover-price barcode.

### Named Rules

**The Rule Not Box Rule.** Group content with a rule above it, not a border around it. Cards and boxed containers do not exist in this world.

## Components

### Buttons

Heavy, square, wide-set type; the Buy action is always cobalt or sits on cobalt.

- **Shape:** square (0 radius), 52px minimum height, 0 22px padding, 2px border slot.
- **Spot:** cobalt fill, white text; deepens to Deep Cobalt on hover. The primary Buy on paper surfaces (cover-price box, back cover).
- **Paper:** white fill, cobalt text; inverts to ink on hover. The primary Buy on the cobalt spread.
- **Outline paper:** transparent with white text and 2px white border; fills white with cobalt text on hover. The secondary Buy on the spread.
- **Ghost:** 2px ink border, ink text, white at 60% behind it so it reads over a photograph; fills ink on hover. Secondary action on the back cover.
- **Hover / Focus:** 0.18s color transitions, 1px press on active. Focus is a 2px cobalt outline offset 3px; on the cobalt spread the outline turns white.

### Navigation

**Issue line.** A sticky 52px white strip with a 1px rule beneath. Left, the folio ("Issue 01 · December 2026 · Client galleries") in Archivo 600 wdth 88; right, section links in ink-2 that turn ink and underline on hover, then a compact 34px cobalt Buy link (wdth 112, 700). Section links hide at 1100px; the folio and Buy remain. Legal pages use a 56px top bar with the cobalt expanded wordmark instead.

### Cover (signature)

A full-viewport photograph (clamp(640px, 100svh − 52px, 1040px)) with the cobalt masthead printed across the top, one condensed cover line, secondary cover lines with big numerals over 2px ink rules, a vertical photo credit on the right edge, and the cover-price box bottom right.

### Cover-price box (signature)

A 320px white panel: a condensed 800 head ("No subscription. Pay once."), a definition list of editions with serif labels and tabular prices separated by hairlines, a full-width spot button, and an ink barcode at the foot. It is the primary Buy on first view.

### Contents

"In this issue" title with a ruled list: each row is a condensed head plus a serif dek in a 5:4 split, 1px rules (2px on the first row); the head turns cobalt on hover.

### Feature head and plates

A 2px ink rule over a condensed headline and a serif dek. Product screenshots are **Fig. plates**: framed with a hairline, captioned below in serif with a bold "Fig. N" lead. Wide plates may sit on a proof-grey full-bleed band. Each feature may open on a full-bleed photographic **opener** with a flat right-aligned credit beneath.

### Terminal and facts

An ink block with near-white monospace text and dim grey comments (`#f1f1ee`, `#9d9d98`), square, padded clamp(22px, 3vw, 40px). Beside it, a facts list: condensed term, serif description in ink-2, 1px rule above each.

### Costs table

Rows with hairlines above; condensed 600 row heads, ink-2 values; the GalleryKit row sits under a 2px ink rule and is set in cobalt 800 at 1.35rem. Stacks into rows under 720px.

### Price spread (signature)

Full-bleed cobalt section: an expanded black-weight title, a muted dek, two editions in six-column halves headed by 2px then 1px white rules, edition name, a huge expanded tabular price (struck founding price muted and raised), an italic founding note, a ruled feature list, and a Paper or Outline-paper button; fine print beneath.

### Letters

The FAQ as a letters page: small headline over a 2px rule, questions and answers flowing in two CSS columns, each letter under a 1px rule, never split across columns.

### Back cover and colophon

A full-bleed photograph with an expanded display title, a short serif note, and Spot plus Ghost buttons. The colophon follows under a 1px rule: typefaces, every photographer credited, the screens' provenance, and footer links.

## Do's and Don'ts

### Do:

- **Do** keep cobalt (`spot-cobalt`) as the only hue, and use it as a field only on the price spread.
- **Do** set heads condensed (wdth 72 to 90) and reserve expanded widths (110 to 125) for the masthead, wordmark, spread and back-cover titles, and prices.
- **Do** set every sentence in Source Serif 4 and every price in tabular lining figures.
- **Do** separate content with a 2px ink rule at openings and 1px rules or hairlines between rows.
- **Do** use only real, licensed photography: credit it on the plate (vertical on the cover, flat under openers) and again in the colophon, and ship a provenance sidecar (`site/img/<file>.json`) for every raster.
- **Do** show the product as Fig. plates: real GalleryKit captures with demo content, hairline-framed, with a "Fig. N" caption.
- **Do** keep entrance motion to the cover develop and price-box lift on the shared easing, and disable it under reduced motion.

### Don't:

- **Don't** round any corner (radius is 0 everywhere).
- **Don't** add shadows, cards, or boxed containers; the price box and terminal are solid panels, not cards.
- **Don't** introduce a second accent color or tint cobalt into gradients.
- **Don't** put kickers or eyebrow labels above headlines; the issue-line folio is the only small label furniture and it lives in the nav.
- **Don't** use stock illustration, AI-generated imagery, or uncredited photographs.
- **Don't** set the masthead or display titles in the condensed cut, or reading text in Archivo.
