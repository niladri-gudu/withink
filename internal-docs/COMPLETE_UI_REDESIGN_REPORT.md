# Withink V2 — Complete UI Redesign Report

**Date:** 2026-12-05
**Scope:** desktop navigation, application-wide route transitions, entries-list rhythm
**Branch / HEAD:** `dev` / `b37b7a30a9d1dd2a6a0f6db96efa1f9cf902cfd2` (unchanged)
**Commit / push / deploy:** none

Overall status: **PASS**, with the limitations listed in §16.

---

## 1. Why the previous implementation was insufficient

The previous pass reported PASS because typecheck, lint, tests, the build and a
screenshot journey all succeeded. Those checks could not see the actual defect.
The audit found three concrete causes:

1. **The page entrances never ran.** `animate-in fade-in duration-300` appeared
   in 27 call sites across 17 `apps/app` files and `packages/ui/src/tooltip.tsx`,
   but no `animate-in`, `fade-in-0`, `zoom-in-95` or `slide-in-*` utility is
   defined anywhere in the repository: there is no `tw-animate-css` or
   `tailwindcss-animate` dependency and no `@utility` declaration. The classes
   were inert no-ops. Pages appeared instantly; only the few `motion/react`
   leaves (entries rows, editor header, save pill) moved.
2. **There was no route transition at all.** No `template.tsx`, no keyed
   wrapper, no Next `viewTransition` flag. The `::view-transition-old/new`
   rules in `theme.css` were dead CSS: the only `startViewTransition` calls are
   the theme toggle's.
3. **The global base layer animated the wrong things.** A single rule applied a
   200ms colour/background/border/shadow transition to `div`, `span`, `p`,
   `main`, `nav`, headings and more. Route swaps therefore produced faint
   200ms washes on containers while the content itself changed instantly — the
   "some things animate, navigation feels laggy" impression.

The sidebar was also still the rejected pattern: an inset bordered card with a
2px gold active tick, a soft `accent-soft` wash, and a hierarchy led by
"Sections" / "Library" labels.

## 2. Initial sidebar audit

Measured from source (see §17 for files):

| Property | Value |
|---|---|
| Outer inset | 12px on every side (`p-3`) |
| Surface | `bg-sidebar`, `rounded-lg`, 1px border, no shadow |
| Width | 236px expanded / 68px collapsed; `--sidebar-width` 260 / 92 |
| Content measure | `max-w-5xl` (1024px) centred inside the remaining flex area |
| Row | 36px min height, 13px label, 16px icon, gold 2px tick at `left-0` |
| Active fill | `bg-accent-soft/50` (≈5% gold over the rail) |
| Collapsed | the same rows with labels hidden, icons centred |

**Why it read as glued and disconnected.** At 1440 the rail's right edge was at
x≈248 and the page text at x≈378 (a 130px dead gutter). The gutter was not
designed; it was the centring remainder, so it grew with the viewport: 118px at
1440, ~358px at 1920. The rail's surface (`--sidebar` 0.958) differed from the
page (`--background` 0.972) by only ~1.4% lightness, so it read as a stripe of
the page rather than an object. Nothing in the rail aligned to the content's
top baseline or its hairline grid.

**Active state.** Two gold signals on one row — a 2px tick at the extreme left
edge and a warm-tinted fill on a cool porcelain surface — with hover using a
neutral grey. The active state belonged to a different colour system than
hover.

## 3. Three explored sidebar directions

| | A — Editorial register | B — Floating shelf | C — Plate index |
|---|---|---|---|
| Concept | Navigation as the page's margin: type-led, one hairline, contents numbering | A separated navigation surface with deliberate proportion/placement | Navigation becomes a horizontal index band; ⌘K is the primary mover |
| Identity fit | 5 | 3 | 4 |
| Usability | 4 | 4 | 2 |
| Hierarchy | 4 | 4 | 3 |
| Content connection | 5 | 3 | 4 |
| Collapsed quality | 4 | 4 | 2 |
| Accessibility | 4 | 4 | 3 |
| **Total /30** | **26** | **22** | **18** |

## 4. Final selected design and rationale

**Direction A, "the register".** It directly answers the two rejected
properties: there is no panel to glue to the edge, and the active state is
typographic rather than a decoration. It also removes the variable void by
making the composition intentional (see §6).

Rejected decisions from the previous pass, all removed:

- gold vertical tick — gone;
- soft gold active fill — gone;
- group-label-led hierarchy — the register numbers and type weights carry it;
- generic rounded nav rows — rows are type, numbers and a rule.

## 5. Before/after sidebar screenshots

| State | Before | After |
|---|---|---|
| Expanded / active | `screenshots/ui-consistency/desktop-dashboard-expanded.png` | `screenshots/ui-redesign/desktop-dashboard-expanded.png` |
| Hover | (not captured) | `screenshots/ui-redesign/desktop-sidebar-hover.png` |
| Collapsed | `screenshots/ui-consistency/desktop-dashboard-collapsed.png` | `screenshots/ui-redesign/desktop-dashboard-collapsed.png` |
| Collapsed after reload | `…-collapsed-reload.png` | `…-collapsed-reload.png` |
| Account footer/menu | (not captured) | `screenshots/ui-redesign/desktop-account-menu.png` |
| Ultrawide | (not captured) | `screenshots/ui-redesign/responsive-1920-dashboard.png` |
| Dark | (not captured) | `screenshots/ui-redesign/desktop-dashboard-dark.png` |

In the after images the rail is on the page's own paper with one right
hairline; labels align with the wordmark; the current destination is full ink
with a gold hairline under its label; the destination index turns gold.

## 6. Expanded and collapsed behavior

**Expanded (232px).**

- Top padding 40px shares the content column's `md:py-10` baseline.
- Brand `withink.` (Literata, 22px) with the collapse control opposite.
- Date readout in Spline Mono, preceded by a 16px rule.
- Search is a ruled index entry (icon, label, ⌘K/Ctrl K), not a nav row.
- Destinations: Today 01, Entries 02, Flashbacks 03, Insights 04; a 24px
  rule; a quiet "Library" readout; Notebooks 05, Letters 06, Media 07.
- Active: full-strength ink, weight 500, gold 1px rule under the label, gold
  index. Hover: ink darkens and a muted 1px rule appears. No fill, no tick.
- Footer: Settings and Feedback as smaller icon+text rows; a hairline; the
  account row (avatar, name, email, chevron) opening the popover.
- Collapsed → 64px: icons 18px in 40px targets, active gold rule beneath the
  icon, tooltips for every destination, slightly different vertical rhythm.
- Width animates with `transition-[width]` at the token duration; the skeleton
  mirrors the same geometry, so the first paint does not shift.

**Composition.** The shell is capped at 1600px and centred. At 1280 the rail is
at the viewport edge; at 1440 the container is the viewport; at 1920 the pair
centres with a 160px margin (rail edge x=392, content x=608). The previous
358px void at 1920 is now a deliberate margin. The fixed editor toolbar and
save pill read `--shell-inset` so they stay aligned inside the cap.

## 7. Animation architecture

- **Route (one owner):** `features/app-shell/components/route-transition.tsx`.
  A client boundary wraps the non-fullscreen `{children}`. On a `pathname`
  change it replays one Web Animations transition on
  `[data-slot="route-canvas"]`: opacity 0→1 with a 6px rise,
  `MOTION.base` (200ms), `EASE_STANDARD_CSS` (derived from the tuple in
  `lib/motion.ts`). It runs in a layout effect (pre-paint) and adds no `key`,
  so server children, streamed Suspense state and the editor's per-date
  instance are never remounted. The document's first canvas is exempt
  (hydration already revealed it); a fresh canvas after the fullscreen editor
  still animates.
- **Surfaces:** `.surface-in` in `theme.css` (140ms, `--ease-standard`), using
  the `scale`/`translate` properties so it never fights Radix's placement
  transform. Applied to tooltips and the account popover. Dialogs and sheets
  keep the existing overlay keyframes (200ms in / 140ms out).
- **Micro:** interactive elements inherit a `--motion-fast` colour/opacity
  transition from the base layer; no container does.
- **No double animation:** the 27 inert entrance classes were removed; loading
  skeletons are static (`PageLoadingShell` never animates); the entries list
  uses `initial={false}` so a mounted page does not animate its rows again.
- **Reduced motion:** the effect checks `data-reduce-motion` and
  `matchMedia("(prefers-reduced-motion: reduce)")` synchronously at navigation
  time, and skips the animation outright (no near-zero duration). CSS overlay
  and surface animations are disabled by the existing media/attribute rules.

## 8. Route-transition matrix

| Journey | Result | Mechanism / evidence |
|---|---|---|
| Dashboard → Journal editor | Intentionally immediate | the shell swaps to the fullscreen branch; the editor owns fixed chrome and a per-date instance |
| Editor → Insights | **Animated** | captured `desktop-insights.png` after leaving the editor |
| Dashboard → Settings | **Animated** | opacity sampled: `1,1,0,0,0.598,…,1` |
| Settings section → section | Intentionally immediate | in-page hash + disclosure, no route change |
| Dashboard → Insights | **Animated** | sampled in `e2e/ux/route-transition.spec.ts` |
| Dashboard → Letters | Animated | same boundary; not separately sampled |
| Search → selected entry | Surface animates; editor immediate | dialog overlay transition; destination is the editor route |
| Entry → previous/next day | Intentionally immediate | same route with `key={date}`; the editor's own motion runs |
| Login → authenticated app | Intentionally immediate | document load/hydration; the first canvas is exempt |
| Registration → onboarding | Intentionally immediate | client gate surface swap, not a route |
| Onboarding → first entry | Intentionally immediate | editor route |
| Mobile navigation → destination | Animated | same boundary; mobile captures inspected |
| Browser back / forward | **Animated** | opacity sampled: `1,0,0.344,…,1` both directions |

## 9. Actual transition verification evidence

Sampled computed opacity of `[data-slot=route-canvas]` every ~16ms across real
clicks (not class-name inspection):

```
[route-settle]    1,1,0,0,0.598311,0.867004,0.926859,0.961476,0.98103,
                  0.996906,0.999191,0.99991,1,1,…            (≈220ms)
[reduced-motion]  1,1,1,1,1,… (all 1)                         (skipped)
[back]            1,0,0.343638,0.598211,0.765286,…,1         (≈220ms)
[forward]         1,0,0.343638,0.765286,…,1                  (≈220ms)
```

Collapsed before reload and after reload are **byte-identical PNGs**
(`569df50b…`), i.e. the cookie-seeded width produces no first-paint shift.

## 10. Rendering and hydration changes

- Kept the server-seeded `withink_rail` cookie and `initialSidebarCollapsed`
  path; the skeleton now mirrors the register exactly (232/64, edge-hung,
  hairline, same paddings).
- Added `suppressHydrationWarning` to the rail's client-local date so a
  timezone-boundary render cannot warn.
- Removed the inert entrance classes from 17 files (dashboard, entries shell,
  settings, insights, media, feedback, flashbacks, editor skeleton, gate/auth
  surfaces). Skeletons remain the only cold-load affordance.
- Limited the base-layer colour transition to interactive elements at
  `--motion-fast`.
- No server/client boundary was added around server children; `RouteTransition`
  wraps them without remounting or keying.
- No change to encryption, recovery, sync, auth, database, entitlements, plans
  or billing.

## 11. Entries-list spacing root cause

Three independent vertical systems stacked on the same seam, plus an ad-hoc
gap:

1. `EntriesControls` root owns `border-b` (`entries-controls.tsx`).
2. `EntriesPageShell` wrapped the timeline in `pt-2` (8px).
3. `EntriesTimeline` root used `space-y-6` (24px) and began with a second
   1px hairline (`bg-border h-px`) — 9px below the controls' border.
4. Empty/error states drew **another** `border-t` ~25px below that.
5. Month headings used `pt-7` (28px) and rows `py-5` (40px between rules),
   producing a 32px gap above the list, a 48px gap above month labels, and a
   41px row rhythm — three different values for one hierarchy.

The meridian also used hand-tuned negative offsets tied to `--spacing`,
`gap-x-4` and `py-5`; the node was ~2px off the rule's centreline.

**Fix (at the layout level, no negative margins):**

- delete the `pt-2` wrapper;
- the controls' hairline is the single seam; the fetching sweep is absolutely
  positioned on that line (`-top-px`) instead of drawing a second rule;
- delete the timeline's top hairline and `space-y-6`;
- empty states draw no `border-t`;
- month headings `pt-8 pb-3`; pagination `mt-8`;
- the meridian is positioned from the date column's edge
  (`left-[calc(100%+0.5rem)]`) and the node is centred with
  `-translate-x-1/2`, removing the spacing assumptions;
- `EntriesFolio` changed from a rounded card to a hairline block so the two
  desktop columns share one surface language.

## 12. Entries before/after screenshots

| | Before | After |
|---|---|---|
| Desktop, empty | `ui-consistency/desktop-entries.png` | `ui-redesign/responsive-1024-entries.png`, `responsive-1920-entries.png` |
| Desktop, populated | (not captured) | `ui-redesign/desktop-entries-populated.png`, `desktop-entries-1280.png` |
| Mobile | (empty only) | `ui-redesign/mobile-entries-390.png`, `mobile-entries-375.png` |
| 430 | (not captured) | `ui-redesign/responsive-430-entries.png` |

The after images show one rule at the controls seam, a 32px drop to the month
readout, and a consistent 40px row rhythm.

## 13. Mobile verification

Captured at 375×812, 390×844 and 430×900: masthead, five-slot dock with the
lifted Write action, More sheet, entries and dashboard. The desktop register is
`md:hidden`-ed away and the mobile information architecture is unchanged.
Safe-area padding and 44px touch targets are retained. The More sheet and its
footer are unchanged except for sharing the app's surface motion.

## 14. Accessibility and reduced-motion results

- **axe** (`e2e/ux/a11y-axe.spec.ts`): 4 passed (4.2m). 0 serious/critical
  violations on marketing, `register`, `login`, dashboard, search dialog and
  delete-account dialog. The first audit caught eleven **serious** contrast
  failures from the new rail's 10px indices, the Ctrl K hint and quiet footer
  text; those were raised to the full `--muted-foreground` token and the
  dashboard now reports **0** violations.
- Below the serious gate and not investigated further: editor 4, settings 1,
  diary-password-setup 1, recovery-key 1 (all pre-existing surfaces; the
  helper asserts serious/critical only).
- **Focus** (`e2e/ux/a11y.spec.ts`): passed.
- Navigation semantics retained: `<aside aria-label="Journal navigation">`,
  `<nav aria-label="Sections">`, `aria-current="page"`, labels on every
  collapsed icon link, focus rings, Escape closes the account menu.
- Reduced motion: OS and in-app both skip the route settle (verified all-1
  samples) and disable overlay/surface animations via CSS.

## 15. Test results

| Check | Command | Result |
|---|---|---|
| Typecheck | `pnpm --filter @withink/app typecheck` | **PASS** |
| Lint | `pnpm --filter @withink/app lint` | **PASS** — 0 errors, 7 pre-existing warnings |
| Unit | `pnpm --filter @withink/app exec vitest run` | **PASS** — 79 files, 571/571 |
| Production build | `pnpm --filter @withink/app build` | **PASS** |
| Route transition (new) | `playwright test e2e/ux/route-transition.spec.ts` | **PASS** — 52.7s |
| Visual capture journey | temporary spec, 1440/1280/390/375 | **PASS** — 1.3m, 15 images |
| Responsive/dark capture | temporary spec, 430/768/1024/1920 + dark | **PASS** — 11 images |
| axe | `a11y-axe.spec.ts` | **PASS** — 4 tests, 0 serious |
| Focus | `a11y.spec.ts` | **PASS** |
| Full Playwright suite | — | **NOT RUN** (focused specs only) |
| Docs build | — | **NOT RUN** |
| Physical devices | — | **NOT RUN** |

## 16. Known limitations

- **No exit animation.** The outgoing page is replaced instantly; the entrance
  is the authored moment. Adding an exit would require keeping two trees alive
  and delaying navigation, which conflicts with the brief.
- **The fullscreen editor swap is immediate** (documented in §8). Returning
  from it settles.
- **768px is the tightest width.** The rail stays 232px and the page content
  compresses; nothing overflows, but the dashboard's stat row wraps. A
  breakpoint-specific rail width is a possible follow-up.
- **The 1600px cap** reduces the editor's maximum width on ultrawide displays
  (intentional, to keep the composition), with `--shell-inset` keeping fixed
  chrome aligned.
- Non-serious axe findings on the editor/settings/gate screens were not
  investigated (below the existing serious gate).
- The theme toggle's View Transition still checks only the OS preference, not
  the in-app reduced-motion switch. Pre-existing and outside this scope.
- Entries rhythm is verified visually and structurally; there is no automated
  pixel/gap assertion for it.

## 17. Files changed

**New**

- `apps/app/src/features/app-shell/components/route-transition.tsx`
- `apps/app/e2e/ux/route-transition.spec.ts`
- `internal-docs/screenshots/ui-redesign/` (26 images)
- this report

**Modified (behavioural)**

- `packages/tokens/theme.css` — narrowed base transition; `.surface-in`
- `packages/ui/src/tooltip.tsx` — inert classes → `surface-in`
- `packages/ui/src/brand-loader.tsx` — removed the last inert boot-loader classes
- `apps/app/src/lib/motion.ts` — `EASE_STANDARD_CSS`
- `apps/app/src/features/app-shell/components/sidebar.tsx` — rebuilt as the register
- `apps/app/src/features/app-shell/components/app-shell.tsx` — register widths, `--shell-inset`, 1600px cap, `RouteTransition`
- `apps/app/src/features/app-shell/components/app-shell-skeleton.tsx` — mirrors the register and the cap
- `apps/app/src/features/journal/components/entries-timeline.tsx` — single seam, explicit rhythm, meridian math
- `apps/app/src/features/journal/components/entries-page-shell.tsx` — removed `pt-2`
- `apps/app/src/features/journal/components/entries-folio.tsx` — hairline block
- `apps/app/src/app/(app)/entries/loading.tsx` — matching folio
- `apps/app/src/features/journal/components/editor/editor-toolbar-dock.tsx` — `--shell-inset` offset
- `apps/app/src/features/journal/components/journal-editor-shell.tsx` — save pill `--shell-inset`
- 17 files: removed inert `animate-in`/`fade-in`/`zoom-in`/`duration-*` tokens

**Docs**

- `DESIGN.md` — Register and route-settle contracts
- `internal-docs/PROJECT_STATE.md` — 2026-12-05 milestone

## 18. Git integrity

- HEAD remains `b37b7a30a9d1dd2a6a0f6db96efa1f9cf902cfd2`.
- No commit, push, checkout, reset, stash, clean or revert was performed.
- All pre-existing uncommitted work is preserved; this pass only added and
  edited the files listed in §17.
- No crypto, recovery, sync, authentication, database, entitlement, plan or
  pricing logic was modified.
