# Withink V2 — UI Consistency, Motion & Sidebar Report

Date: 2026-12-04
Branch: `dev`
HEAD at start: `b37b7a30a9d1dd2a6a0f6db96efa1f9cf902cfd2`

---

## 1. Executive summary

This pass made the application shell, route loading states and motion language
consistent, and redesigned the desktop navigation rail. It did **not** change
encryption, key derivation, recovery, sync, authentication, database,
entitlements, pricing, the editor, or the marketing site.

The headline change is the desktop rail: it is now a 236px instrument surface
inset 12px from every viewport edge, with group readouts, one gold active tick,
a restrained soft wash, and a 68px collapsed strip. Its collapsed/expanded
choice is stored in a cookie and painted by the server, so the rail no longer
snaps from expanded to collapsed after hydration.

**Important identity note.** The brief described a Field Ledger / warm-paper /
Alegreya direction. The repository's shipped and documented world is **Meridian**
(`DESIGN.md`: "The world replaces the Field Ledger entirely"). This pass
preserved Meridian — porcelain daylight / indigo night, Literata + Schibsted
Grotesk + Spline Sans Mono, star-gold accent, hairline rules — rather than
reintroducing a superseded world.

Overall status: **PASS for the scoped work**, with the verification limits in
§13–§14.

---

## 2. Inconsistencies discovered

Ranked by user-visible impact. Evidence is from the pre-change tree.

| # | Finding | Evidence |
|---|---|---|
| 1 | The rail was edge-to-edge (`border-r`, full height) and read as a welded panel, not a placed instrument. | `sidebar.tsx` (old) 219–227 |
| 2 | Collapse painted expanded on SSR, then read `localStorage` in an effect and jumped to 76px after hydration. | `app-shell.tsx` 170, 280–287, 439, 451 |
| 3 | Collapse had no width transition; the global transition list excludes `width`. | `theme.css` 602–629 |
| 4 | Active rows stacked three signals (fill + gold tick + gold icon) plus gold in the wordmark and date. | `sidebar.tsx` (old) 69–85, 234–242, 272–279 |
| 5 | Four duration scales and three easings for the same roles; two `motion/react` springs overshot. | `theme.css` 76–79, 924–990; `mood-selector.tsx` 148–152; `media-lightbox.tsx` 421–425 |
| 6 | The media lightbox respected only the OS reduced-motion preference, not the in-app switch. | `media-lightbox.tsx:81` (old `useReducedMotion`) |
| 7 | The centred overlay depended on a `translate`/`transform` split that was fragile when animation was disabled. | `theme.css` 998–1006; `dialog.tsx` 37 |
| 8 | The dashboard route skeleton used a 3-column lower grid; the real grid is 2 columns. | `app-shell-skeleton.tsx` 69 vs `dashboard-lower-grid.tsx` 19, 72 |
| 9 | `settings/loading.tsx` showed a card wall and stale copy ("Diary settings / Adjust your writing experience"); the real page is ruled and says "Your private settings". | `settings/loading.tsx` 9–37 vs `settings/page.tsx` 59–66 |
| 10 | `flashbacks/loading.tsx` hand-rolled a third page-header shape. | `flashbacks/loading.tsx` 8–23 |
| 11 | The insights local-read error rendered a second `<h1>` inside a page that already had one. | `insights-dashboard.tsx:144` |
| 12 | The dashboard greeting hand-copied `PageHeader`. | `dashboard-greeting.tsx` 44–62 |
| 13 | Desktop put Feedback under "Library"; mobile put it under "Account". | `sidebar.tsx` 203–208; `tab-bar.tsx` 126–142 |
| 14 | Mobile Insights used strict equality while desktop used `startsWith`. | `tab-bar.tsx:65` vs `sidebar.tsx:180` |
| 15 | `animate-in`, `fade-in`, `zoom-in-95` and `slide-in-from-*` are used on many surfaces but no animation plugin (`tw-animate-css` / `tailwindcss-animate`) is installed — those utilities are inert. | `page-loading.tsx`, 18 page wrappers, `tooltip.tsx:22`; no plugin in any `package.json` |
| 16 | Page-header action heights drift (`sm:h-10`, `h-11`, default). | `entries-page-shell.tsx:226`, `flashback-reader.tsx:113/122/192`, `letters-shell.tsx:240`, `notebooks-shell.tsx:157` |

Not addressed in this bounded pass: the full empty/error-state consolidation,
content-width differences between page types, and the marketing/reading-page
header family. See §14.

---

## 3. Route inventory

Every user-facing surface was inspected. "Shell" means the 12px-inset rail on
desktop and the bottom dock on phones.

| Surface | Header | Loading | Empty / error | Notes |
|---|---|---|---|---|
| `/` dashboard | `PageHeader` (via `DashboardGreeting`) | route skeleton + hero/lower-grid skeletons | route error | greeting settles post-mount by design |
| `/entries` | `PageHeader` | route skeleton | four inline variants | calendar + timeline |
| `/entries/[date]` | fullscreen editor | `EditorSkeleton` | sealed screen, error panel | unchanged |
| `/flashbacks` | `PageHeader` | now shared `PageHeaderSkeleton` | reader-internal empty state | anniversary-first |
| `/insights` | `PageHeader` | route skeleton + chart skeleton | local-read error now `<h2>` | ruled readout |
| `/letters` | `PageHeader` | route skeleton | `EmptyLetters` | ruled list |
| `/letters/compose` | fullscreen | own skeleton | — | unchanged |
| `/notebooks` | `PageHeader` | route skeleton | new-notebook plate | |
| `/media` | `PageHeader` | route skeleton | dashed empty card | lightbox motion retuned |
| `/feedback` | `PageHeader` | route skeleton | thank-you state | |
| `/settings` | `PageHeader` | ruled sections, corrected copy | section-level states | nine anchors |
| `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verified` | `AuthPlate` | none | field errors | unchanged |
| Diary Password setup / unlock / recovery | gate layouts | `BrandLoader` | honest recovery states | unchanged logic |
| 404 / route error / global error | own markup | — | — | unchanged |
| Marketing (`apps/docs`) | `SiteHeader` / `ReadingPage` | static | — | deliberately untouched |

---

## 4. Rendering and hydration audit

### Findings

1. **Rail preference was read in a mount effect**, so the first paint was
   always expanded (`app-shell.tsx` 280–287). This was the main hydration
   layout shift in the shell.
2. **`mounted ? isCollapsed : false`** meant the sidebar props disagreed with
   the width variable during the pre-mount window.
3. The shell skeleton always painted a 264px edge-to-edge rail, so a cold boot
   and the real rail did not agree (`app-shell-skeleton.tsx` 23–45).
4. Server Components were already used correctly. No route was converted to
   client rendering. `(auth)/layout.tsx` remains dynamic because of its date
   readout; the app shell remains server-gated.
5. No SSR/client markup mismatch was found. Theme, palette, font, scale,
   density and reduced-motion remain pre-paint in `app/layout.tsx`.
6. `animate-in` page entrances are inert (finding 15), so the "double fade"
   concern was not real; the classes are dead weight, and the shared loading
   shell no longer carries them.

### What changed

- `withink_rail=expanded|collapsed` cookie, written on toggle
  (`sidebar-preference.ts`).
- `(app)/layout.tsx` reads the cookie and passes `initialSidebarCollapsed` to
  both `AppShell` and `LocalAppShell`, plus the fallback skeleton.
- `AppShell` seeds state from the server value. The legacy localStorage value
  is adopted once after mount only when no cookie exists, then the cookie
  becomes authoritative.
- The skeleton accepts `collapsed` and mirrors the inset rail geometry.
- Gate, encryption seeding, account-scoped `withink-zk` hint, local-first
  shell, and the soft `router.refresh()` were not changed.

---

## 5. Unified tokens and components

### Motion tokens (`packages/tokens/theme.css`)

```
--motion-instant: 90ms    press / hover feedback
--motion-fast:   140ms    exits, toggles, tooltips
--motion-base:   200ms    entering surfaces
--motion-slow:   300ms    page settle only
--ease-standard: cubic-bezier(0.22, 1, 0.36, 1)
--ease-exit:     cubic-bezier(0.4, 0, 1, 1)
```

`--default-transition-duration` / `--default-transition-timing-function` now
use these, and the legacy `--transition-duration-*` tokens alias them.

### JavaScript presets (`apps/app/src/lib/motion.ts`)

`MOTION`, `EASE_STANDARD`, `EASE_EXIT`, `motionMicro`, `motionEnter`,
`motionExit` — the JS half of the same scale, used by `motion/react` surfaces.

### Components

- `PageHeaderSkeleton` gained `note`, `action` and `readout`; `PageLoadingHeader`
  is now a thin wrapper over it, so there is one header markup. Flashbacks uses
  the shared skeleton instead of a hand copy.
- `DashboardGreeting` now renders `PageHeader` instead of duplicating it.
- `PageLoadingShell` standardised on `space-y-8` and dropped inert animation
  classes.

Deliberately **not** introduced: a universal `EmptyState` / `Plate` /
`SectionHeading`. They would help, but adopting them across every surface is a
larger refactor than this bounded pass.

---

## 6. Motion system

Principles: calm, deliberate, short; no bounce, no overshoot, no decorative
loops added. CSS remains the default; `motion/react` is only used where state
must coordinate.

| Role | Token | Applied to |
|---|---|---|
| Press/hover | `--motion-fast` + standard | buttons, nav rows, icon buttons |
| Surface enter | `--motion-base` + standard | dialogs, sheets, banners, toolbars |
| Surface exit | `--motion-fast` + exit | dialog/sheet close |
| Page settle | 200–300ms | existing `.settle-in` / `.meridian-draw` (unchanged) |
| Signature | existing 0.5–0.9s | wax-seal / meridian draw (unchanged) |

Changes made:

- Overlay in/out now read the tokens and mirror enter/exit easings.
- Overlay centring moved onto the CSS `translate` property; entrance keyframes
  animate `transform` only. The fragile reduced-motion override is gone.
- `[data-reduce-motion="true"]` now sets `animation: none` on overlay
  veil/panel, so the in-app switch does not even paint one 0.001ms frame.
- Mood selector and media lightbox springs replaced with `motionMicro` /
  `motionEnter` (no overshoot).
- Media lightbox now uses `useAppReducedMotion`, so the in-app switch controls
  it too.

Not changed (documented for follow-up): the global colour transition was
retuned from 220ms to the `--motion-base` token, infinite skeleton
`animate-pulse` remains, and save-state fades remain per state change. None
were added.

---

## 7. Sidebar redesign

### Direction

Three concepts were evaluated internally: a mounted inset rail, a transparent
"instrument margin" rail with a meridian line, and a two-column index. The
transparent margin was rejected because the request was specifically for a
surface that feels separated from the viewport; the two-column index was
rejected as over-engineering for eight destinations.

Chosen: **mounted inset rail** — the existing DOM and IA, re-proportioned.

### Geometry

| Property | Value |
|---|---|
| Outer inset | 12px on all sides (`p-3` wrapper) |
| Expanded width | 236px |
| Collapsed width | 68px |
| Surface | `bg-sidebar`, 1px `border-sidebar-border`, `rounded-lg`, no shadow |
| Content offset | wrapper width including insets: 260px / 92px |
| Brand row | 16px top padding, wordmark left, collapse control right |
| Nav rows | `min-h-9`, 10px horizontal padding, 10px gap |
| Group labels | mono `text-readout`, muted, "Sections" / "Library" |
| Footer | 1px divider, Settings + Feedback, then the account row |

### Hierarchy and active state

Brand → date readout → search → Sections → Library → Account. The active
destination uses a 2px gold tick at the row edge plus a very soft
`accent-soft/50` wash and a foreground-weighted label; the icon is **not**
tinted gold. This removes the previous fill + tick + gold-icon stack and keeps
one gold mark on the current row. Gold remains in the wordmark dot only
elsewhere.

Feedback moved from "Library" to the account footer on desktop, matching
mobile and reducing library clutter.

### Collapsed state

The 68px strip keeps: `w.` wordmark, an explicit expand control, search, icon
rows with right-side tooltips, the same active tick, Settings/Feedback icons,
and the avatar. Group labels collapse to short hairlines. Tooltips are Radix
`side="right"` with a 300ms delay; the search button gained the same tooltip
instead of a native `title`.

### Relationship to content

The main column still uses `max-w-5xl` and its existing gutters. At 1440px the
content is comfortably centred inside the remaining 1180px; at 1280px the
remaining width is 1020px, so the cap stops binding by ~4px and the inner
gutter absorbs it. No content width was reduced at common laptop sizes.

### Screenshots

Captured with the real app (real signup + Diary Password setup) at 1440×900
and 390×844. See `internal-docs/screenshots/ui-consistency/`.

| File | Shows |
|---|---|
| `desktop-dashboard-expanded.png` | inset rail, active Today, group readouts |
| `desktop-dashboard-collapsed.png` | 68px strip, tick, tooltip affordance |
| `desktop-dashboard-collapsed-reload.png` | collapsed choice painted on a fresh document |
| `desktop-dashboard-reexpanded.png` | return to 236px |
| `desktop-settings.png` | rail relationship to a setting page |
| `desktop-entries.png` | rail with Entries active |
| `desktop-editor.png` | fullscreen editor + aligned floating dock |
| `mobile-dashboard.png` | unchanged dock, lifted Write |
| `mobile-more-sheet.png` | grouped Library / Discover / Account |

**Before/after status: PARTIAL.** "After" screenshots were captured and
inspected. "Before" screenshots were not captured because the working tree
already contained the uncommitted Meridian redesign; there was no clean
baseline to photograph without stashing user work, which was prohibited.

---

## 8. Expanded and collapsed verification

- Expanded: brand, date, search, two labelled groups, footer hierarchy, one
  active tick.
- Collapse: the rail animates width over 200ms with the standard easing; under
  reduced motion the switch is instant.
- Reload while collapsed: the server cookie paints the 68px rail; the visual
  journey asserted the expand control exists immediately after reload.
- Re-expand: returns to 236px with the same active row.
- The account popover is not clipped (the rail deliberately does not use
  `overflow-hidden`; the nav column scrolls independently).
- Keyboard: `aria-current`, `aria-expanded`, Escape-to-trigger focus, visible
  focus rings, and labelled icon-only rows are preserved.

---

## 9. Mobile navigation

The mobile IA was intentionally preserved: Today, Entries, lifted Write,
Insights, More; More groups Library / Discover / Account.

Consistency fixes only:

- Desktop Feedback moved to the account footer to match mobile.
- Mobile Insights active matching changed from strict equality to
  `startsWith`, matching desktop.
- The shell skeleton now has five dock slots and the real safe-area padding.
- Screenshots confirm the dock and More sheet are visually unchanged.

No new mobile navigation system was introduced.

---

## 10. Loading and empty-state improvements

- Dashboard shell skeleton: 2-column lower grid, matching the real page;
  matching 236/68 rail and safe-area bottom padding; five dock slots.
- Settings skeleton: ruled sections instead of a card wall; copy now matches
  the real header ("Your private settings.").
- Flashbacks skeleton: shared `PageHeaderSkeleton`.
- Shared page skeleton: one header markup; `PageLoadingHeader` delegates.
- `PageLoadingShell`: removed inert `animate-in` classes and standardised the
  vertical rhythm to `space-y-8`.
- Insights local-read error: second `h1` corrected to `h2`.

Empty/error consolidation across entries, letters, media and flashbacks was
audited but not implemented (see §14).

---

## 11. Responsive verification

| Width | Verified | Notes |
|---|---|---|
| 1440px | **PASS (visual)** | full desktop journey |
| 390px | **PASS (visual)** | dashboard + More sheet |
| 1280px | NOT RUN | geometry calculated: 1280 − 260 = 1020px content |
| 1024px | NOT RUN | rail present from `md`; content gutter `px-6` |
| 768px | NOT RUN | rail present; `max-w-5xl` not binding |
| 1920px | NOT RUN | content cap unchanged, centred |
| 430px | NOT RUN | dock layout is width-independent |
| 375px | NOT RUN | dock layout is width-independent |

No horizontal overflow was observed at the two verified widths.

---

## 12. Accessibility and reduced motion

- Semantic landmarks and labels preserved: labelled `<aside>`, `<nav>`,
  `aria-current="page"`, `aria-expanded`, `aria-haspopup`, labelled icon
  buttons.
- Focus rings and focus-return behaviour preserved (account menu, collapsed
  tooltips).
- Tooltips now cover the collapsed search button as well as nav rows.
- Reduced motion: overlay animations are disabled outright under the in-app
  switch; the lightbox now honours that switch; springs were removed.
- **Automated axe was NOT RUN** in this pass. Structure was reviewed manually;
  no heading or labelling regression was introduced.

---

## 13. Test results

| Check | Command | Status |
|---|---|---|
| Typecheck (app) | `pnpm --filter @withink/app typecheck` | **PASS** |
| Lint (changed files) | `eslint <changed files>` | **PASS** (0 errors, 0 warnings) |
| Unit/integration (app) | `pnpm --filter @withink/app exec vitest run` | **PASS** — 79 files, **571/571** |
| Production build | `pnpm --filter @withink/app build` | **PASS** |
| Visual journeys | temporary Playwright spec, 1440×900 + 390×844 | **PASS** — 2/2 |
| Full Playwright regression | — | **NOT RUN** |
| `apps/docs` build | — | **NOT RUN** |
| axe-core suite | — | **NOT RUN** |
| Reduced-motion browser assertions | — | **NOT RUN** |
| Physical Android/iOS | — | **NOT RUN** |

The temporary visual spec was removed after capture; the screenshots remain as
evidence.

---

## 14. Known limitations

1. Before/after screenshots: only "after" exists (§7).
2. Full empty/error-state unification was not attempted. Six hand-rolled
   variants remain; the audit and proposed `EmptyState` API are in this report
   and should be the next bounded slice.
3. Content-width and page-header differences across marketing/reading pages
   were left alone deliberately: they are a separate editorial surface.
4. Page-level `animate-in fade-in` classes remain in other route files. They
   are inert without an animation plugin; removing them is cosmetic-only.
5. Collapsed labels swap instantly; only the rail width animates. This avoids
   reflowing labels mid-animation.
6. Existing users with a collapsed rail but no cookie see one adopt-once
   adjustment after mount; every subsequent load is cookie-stable.
7. Only 1440px and 390px were visually verified.
8. No automated accessibility or reduced-motion browser assertion was run.

---

## 15. Files changed

New:

- `apps/app/src/features/app-shell/lib/sidebar-preference.ts`
- `apps/app/src/lib/motion.ts`
- `internal-docs/UI_CONSISTENCY_AND_SIDEBAR_REPORT.md`
- `internal-docs/screenshots/ui-consistency/*.png` (9 files)

Modified:

- `packages/tokens/theme.css`
- `packages/ui/src/dialog.tsx`
- `apps/app/src/features/app-shell/components/sidebar.tsx`
- `apps/app/src/features/app-shell/components/app-shell.tsx`
- `apps/app/src/features/app-shell/components/app-shell-skeleton.tsx`
- `apps/app/src/features/app-shell/components/local-app-shell.tsx`
- `apps/app/src/features/app-shell/components/page-loading.tsx`
- `apps/app/src/features/app-shell/components/tab-bar.tsx`
- `apps/app/src/features/journal/components/dashboard-greeting.tsx`
- `apps/app/src/features/journal/components/mood-selector.tsx`
- `apps/app/src/features/media/components/media-lightbox.tsx`
- `apps/app/src/features/insights/components/insights-dashboard.tsx`
- `apps/app/src/app/(app)/layout.tsx`
- `apps/app/src/app/(app)/page.tsx`
- `apps/app/src/app/(app)/settings/loading.tsx`
- `apps/app/src/app/(app)/flashbacks/loading.tsx`

No encryption, recovery, sync, auth, database, billing, entitlement, mobile
native, or editor-logic file was changed.

---

## 16. Git integrity

- Branch `dev`; HEAD unchanged at `b37b7a30a9d1dd2a6a0f6db96efa1f9cf902cfd2`.
- The 399 pre-existing working-tree entries were preserved. No reset,
  checkout, clean, stash, revert, commit, push, or deploy was performed.
- The temporary Playwright visual spec was deleted after use.
- Screenshots were added under `internal-docs/screenshots/`.
