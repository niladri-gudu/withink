# Meridian — build spec for all surfaces

This is the working design system for the Withink redesign. `packages/tokens/theme.css`
is the source of truth for tokens; this file explains how to use them. Do not edit
`packages/tokens`, `packages/ui`, `apps/app/src/app/globals.css`,
`apps/docs/src/app/globals.css`, the root layouts, or `features/app-shell/components/*`
unless your assignment explicitly owns that file.

## The world

A private observatory for the days of your life. Deep indigo night, porcelain
daylight, moon-ivory ink, one star-gold accent, aurora cyan only for measurement.
The interface is an instrument: hairline rules, tick marks, tabular numerals,
plotted traces. It is not a notebook, not paper, not a generic SaaS dashboard.

## Tokens (use these names, never raw colours)

- `bg-background`, `text-foreground`, `bg-card`, `bg-secondary`, `bg-muted`
- `text-muted-foreground` (metadata only), `border-border`
- `bg-accent`, `text-accent`, `bg-accent-soft`, `text-accent-foreground`
- `text-data`, `text-success`, `text-warning`, `text-destructive`
- `bg-meridian`, `text-tick`, `border-grid`
- Mood: `text-mood-1…5`, `bg-mood-1-bg…5-bg`, `border-mood-1-border…5-border`

Radii: controls `rounded-md` (6px), plates `rounded-lg` (10px), large sheets
`rounded-xl` (14px). Pills only for chips.

## Type

- Display/reading: `font-serif` = Literata. Use `text-display`, `text-hero`,
  `text-h1`, `text-h2`, `text-h3`.
- Interface: `font-sans` = Schibsted Grotesk. Use `text-title`, `text-subtitle`,
  `text-body`, `text-body-small`, `text-caption`, `text-label`, `text-helper`.
- Journal body: `text-journal` (honours the user's size/leading/width).
- Instrument readout: `text-readout` (Spline mono, uppercase, tabular).
- `text-running-head` and `text-hand` are legacy aliases; they now render as a
  sans label and an italic serif respectively. Do not use them for new work.

### Type rules
- No eyebrow/kicker above a heading. Let the heading speak; put date/section
  metadata *after* the title, below a rule, as `text-readout`.
- Headings are Literata 600 with tight tracking (-0.02 to -0.03em). No italic
  display except one accent word in a page title or a pull quote.
- Body measure 62–72ch. Marketing display max 5rem. Numbers use tabular figures
  (`text-readout` or `font-variant-numeric: tabular-nums`).

## Layout idioms

- **Meridian rule**: a 1px vertical hairline with tick marks. Use it for
  timelines and as a margin guide. `bg-meridian` / `border-meridian`.
- **Observation plate**: a flat surface on a 1px hairline, `rounded-lg`,
  `bg-card`, no shadow at rest. Never nest plates.
- **Instrument header**: title first, then a hairline, then a readout line
  (`date / section / count`).
- **Stat readout**: a small `text-readout` label above a large tabular number;
  never a hero-metric card wall.
- **Grid field**: `.observation-field` (app) / `.almanac-field` (docs) behind a
  hero or empty state. It is structure, not texture.
- **Density**: use `--surface-pad` where a block needs to honour compact mode.

## Motion
- One authored moment per page. Durations 140–280ms, ease
  `cubic-bezier(0.22,1,0.36,1)`. Animate transform/opacity only.
- Honor `[data-reduce-motion="true"]` and `prefers-reduced-motion`; the token
  layer already disables transitions globally.
- Signature: the meridian draws down and plotted nodes settle in
  (`.meridian-draw`, `.settle-in`). Do not repeat it on every section.

## Browser surfaces
- Selection and caret already use the accent. Keep focus rings visible.
- Use real icons from `lucide-react`; never emoji. One consistent stroke.

## Voice
Calm, warm, precise, never gamified or pushy. "Observation", "entry", "reading",
"sky" are fine in moderation; do not over-metaphorise controls. Buttons name
their action. Errors name the problem and the recovery.

## Hard bans
- No beige/manila/paper textures, notebook motifs, hand lettering, or grain.
- No gradient text, decorative glass, colored left borders on cards, hard
  offset shadows, sparkline-in-a-card walls, or icon+heading+text card grids as
  page structure.
- No eyebrow above a heading. No section numbers unless the sequence matters.
- No fake data or mock production claims. Keep every existing behaviour,
  encryption guarantee, API contract, and autosave path intact.

## Verification
Run `pnpm --filter @withink/app typecheck` / `pnpm --filter @withink/docs typecheck`
for your app, and `pnpm --filter @withink/app lint` when feasible. Fix your own
errors; do not weaken types with `any` or disable checks.
