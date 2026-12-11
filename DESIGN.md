---
name: Withink — Meridian
description: A private observatory for the days of your life. Deep indigo night and porcelain daylight, moon-ivory ink, one star-gold accent, and plotted traces instead of dashboard cards. Your ordinary days are worth keeping.
colors:
  daylight-ground: "oklch(0.972 0.006 250)"
  daylight-surface: "oklch(0.995 0.002 250)"
  indigo-ink: "oklch(0.215 0.031 268)"
  indigo-muted: "oklch(0.455 0.022 260)"
  bronze-light: "oklch(0.46 0.1 78)"
  midnight-ground: "oklch(0.155 0.028 268)"
  midnight-surface: "oklch(0.198 0.028 268)"
  moon-ivory: "oklch(0.945 0.012 88)"
  mist: "oklch(0.7 0.02 258)"
  star-gold: "oklch(0.835 0.115 84)"
  aurora-cyan: "oklch(0.78 0.09 195)"
  night-border: "oklch(0.305 0.024 268)"
typography:
  display:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "clamp(2.75rem, 2rem + 4.4vw, 5rem)"
    fontWeight: 600
    lineHeight: 1.02
    letterSpacing: "-0.03em"
  hero:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "clamp(2.125rem, 1.7rem + 2.4vw, 3.5rem)"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.025em"
  journal:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "1.1875rem (user: 1–1.5rem)"
    fontWeight: 400
    lineHeight: "1.75 (user: 1.5–2)"
  ui:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.6
  readout:
    fontFamily: "Spline Sans Mono, monospace"
    fontSize: "0.6875rem"
    fontWeight: 500
    letterSpacing: "0.08em"
    textTransform: uppercase
rounded:
  control: "0.375rem"
  plate: "0.625rem"
  sheet: "0.875rem"
  chip: "9999px"
spacing:
  base: "4px scale"
  page-gutter: "20–40px (px-5, sm:px-6, lg:px-10)"
  content-max: "64rem (app), 72rem (marketing)"
  plate-pad: "var(--surface-pad), 24px comfortable / 16px compact"
  section-gap: "3–6rem"
components:
  plate:
    background: "{colors.daylight-surface} / {colors.midnight-surface}"
    border: "1px {colors.night-border}"
    rounded: "{rounded.plate}"
    shadow: "none at rest"
  button-primary:
    background: "{colors.indigo-ink} / {colors.moon-ivory}"
    text: "{colors.daylight-ground} / {colors.midnight-ground}"
    height: "40px (44px thumb CTAs)"
    rounded: "{rounded.control}"
  input:
    height: "44px"
    background: "transparent"
    border: "1px"
    focus: "2px accent ring"
  readout:
    role: "timestamps, counts, dates, plotted values; tabular numerals"
  meridian:
    role: "1px vertical rule with tick marks; timeline and margin guide"
---

# Design System: Meridian

## Overview

**Creative North Star: "A private observatory for the days of your life."**

Withink is a zero-knowledge diary. Its interface is an instrument for keeping a
daily record: deep indigo night, porcelain daylight, moon-ivory ink, one
star-gold accent, and aurora cyan reserved for measurement. Structure is drawn,
not decorated — hairline rules, tick marks, tabular numerals, plotted traces.
There is no paper, no grain, no notebook, no handwriting, and no card-grid
dashboard.

The world replaces the Field Ledger entirely. Product truth, encryption, API
contracts, autosave and data are unchanged.

## Colour

Two grounds, one ink, one accent. Mood is the only place where colour widens
into a scale (ember → slate → neutral → aurora → gold).

### Daylight
- Ground `oklch(0.972 0.006 250)` (cool porcelain), surface `oklch(0.995 0.002 250)`.
- Ink `oklch(0.215 0.031 268)`; muted `oklch(0.455 0.022 260)`; border `oklch(0.895 0.008 255)`.
- Accent `oklch(0.46 0.1 78)` (deep bronze-gold) — ≥4.5:1 on the ground.
- Data `oklch(0.45 0.085 210)`, success `oklch(0.46 0.09 155)`, danger `oklch(0.52 0.16 27)`.

### Midnight
- Ground `oklch(0.155 0.028 268)`, surface `oklch(0.198 0.028 268)`.
- Ink `oklch(0.945 0.012 88)`; muted `oklch(0.7 0.02 258)`; border `oklch(0.305 0.024 268)`.
- Accent `oklch(0.835 0.115 84)` (star gold) — high contrast on the ground.
- Data `oklch(0.78 0.09 195)`, success `oklch(0.78 0.09 155)`, danger `oklch(0.68 0.15 28)`.

### Skies (palettes)
Midnight (default), Aurora (teal/sage), Ember (warm charcoal/amber), Lunar
(graphite/pale blue), Dusk (plum/rose, Pro). Each has a full light and dark
variant and is carried by `[data-palette]`.

### Accents
Star Gold (free), Azure, Sage, Ember, Rose, Violet, Custom hue (Pro). Carried
by `[data-accent]`; gold always wins over a sky's own accent when selected.
Every accent pair is contrast-checked in both modes.

## Typography

Three voices, three jobs:

- **Literata** — display, page titles, and the journal itself. Warm, sturdy,
  screen-cut. Tight tracking at display sizes (-0.02 to -0.03em). One italic
  accent word per title at most.
- **Schibsted Grotesk** — interface: navigation, labels, forms, controls.
- **Spline Sans Mono** — instrument readouts: dates, counts, timestamps,
  plotted values. Tabular numerals, 0.08em tracking, uppercase.

Selectable journal faces (Pro): Spectral, Source Serif 4, Schibsted, Spline.
Selectable interface faces (Pro): Literata, Spline. Typography is orthogonal to
colour: any face can sit on any sky.

Scale: `text-display`, `text-hero`, `text-h1`, `text-h2`, `text-h3`,
`text-title`, `text-subtitle`, `text-body`, `text-body-small`, `text-caption`,
`text-label`, `text-helper`, `text-readout`, `text-journal`.

Rules: no kicker above a heading; metadata goes after the title, below a rule.
Body measure 62–72ch. Numbers are tabular.

## Layout

- **Meridian**: a 1px vertical hairline with tick marks. It rules the desktop
  register margin, entry timelines, and the margin of instrument blocks.
- **Instrument header**: title first, hairline, then a readout line
  (date / section / count).
- **Observation plate**: a flat surface on a 1px hairline. `rounded-lg`, no
  shadow at rest, never nested.
- **Stat readout**: a small mono label above a large tabular number. No
  hero-metric card wall.
- **Grid field**: `.observation-field` (app) and `.almanac-field` (docs) are
  structure, not texture; used behind hero and empty states.
- **Dock**: phones use a five-slot bottom dock (Today, Entries, lifted Write,
  Insights, More); desktops use the editorial register margin.
- **Register**: the desktop navigation is the page's margin, not a panel.
  232px expanded / 64px collapsed, hung on the page's own paper and separated
  from the journal by one right hairline — no card, no inset box, no shadow.
  Brand and date readout share the content column's 40px top baseline;
  destinations are numbered like a contents page (01–07), with Settings and
  Feedback quiet in a ruled footer. The current destination is full-strength
  ink with a gold hairline beneath its label and a gold index — no tick, fill
  or pill. Collapsed becomes a 64px instrument strip of icons with the same
  gold rule. The preference is a server-read cookie (`withink_rail`), so the
  first paint has the right width and the skeleton mirrors it exactly.

## Motion

One authored moment per screen: the meridian draws down and plotted nodes
settle in (`.meridian-draw`, `.settle-in`). UI motion uses one token scale —
`--motion-instant` 90ms (press/hover), `--motion-fast` 140ms (exits/toggles),
`--motion-base` 200ms (entering surfaces), `--motion-slow` 300ms (page settle
only) — with `--ease-standard` for enter/move and `--ease-exit` for leave.
Transform/opacity only; no springs or overshoot. The JS presets live in
`apps/app/src/lib/motion.ts`.

Route transitions are one system, not per-page classes: `RouteTransition`
(`features/app-shell/components/route-transition.tsx`) replays a single 200ms
fade-and-rise (6px, `--ease-standard`) on `[data-slot=route-canvas]` when the
pathname changes, before paint, without remounting server children. The
fullscreen editor swap is intentionally immediate because it owns a fixed
chrome layer and a per-date instance; returning from it settles like any other
destination. Tooltips, menus and the account popover share `.surface-in`
(140ms). The base layer's catch-all colour transition is limited to interactive
elements at `--motion-fast`, so layout containers never cross-fade under a
route swap.

Reduced motion is a first-class preference (`[data-reduce-motion="true"]`) and
also follows the device; it disables overlay animations outright rather than
playing a 0.001ms frame, and the route boundary reads both the attribute and
the media query synchronously so a flip before navigation is honoured.

## Personalization

A core product capability, persisted in localStorage and applied before first
paint:

- Light / dark / system.
- Five skies with live day/night previews.
- Accent presets plus a custom hue (OKLCH hue rotation, contrast-safe).
- Separate journal and interface typography.
- Interface size (87.5–112.5%), entry size, line height, reading width.
- Comfortable / compact density, reduced motion, reset.
- Plan gating is preserved (Plus/Pro); existing selections grandfather.

## Surfaces

- **Marketing** (`withink.me`): six-section editorial landing — split hero with
  a year plot, observation plate, product vignettes, privacy instrumentation,
  export file layout, plans. Real pricing and entitlements only. No fabricated
  testimonials.
- **Auth**: split editorial panel (wordmark, reading line, sky plot, encryption
  readouts) + a single form plate. No overflow clipping.
- **App**: editorial register / bottom dock, instrument headers, today's observation,
  entry timeline, flashbacks as the same sky returning, insights as plotted
  traces, settings as grouped sections with a live appearance gallery.
- **Editor**: a plain observation page at the user's reading width; quiet top
  row (date, save dot, word count, focus); minimal floating toolbar with an
  overflow menu; focus mode; tested writing stats.
- **Mobile (Expo)**: same skies, tokens and typography through
  `@withink/tokens/native`.

## Accessibility

WCAG 2.2 AA intent throughout: 4.5:1 body text in both modes, visible focus
rings, 44px phone targets, labelled icon buttons, status messages announced,
no colour-only selection (checkmarks), reduced-motion support, keyboard-operable
menus and sheets, and no hover-only affordances.

## Do not

- Reintroduce manila, ledger paper, notebook motifs, hand lettering or grain.
- Put an eyebrow above a heading.
- Use gradient text, decorative glass, coloured left borders, hard offset
  shadows, or icon+heading+text card grids as page structure.
- Hardcode colours; every surface reads the semantic tokens.
- Change encryption, key derivation, API contracts, schema, autosave or data
  paths.

## Files

- Tokens and themes: `packages/tokens/theme.css`, `packages/tokens/src/native.ts`
- App global styles: `apps/app/src/app/globals.css`
- Docs global styles: `apps/docs/src/app/globals.css`
- Appearance store: `apps/app/src/features/settings/appearance/`
- Shell: `apps/app/src/features/app-shell/components/`
