# Memory Instrument — Deletion Ledger

## Outcome (re-measured 2026-12-11, after the Memory UI, mobile parity, and editor extraction)

| Metric | Target | Actual |
| --- | --- | --- |
| Net non-test reduction in `apps/app/src` | **≥ 40%** (≈ 19,200 of 48,038 lines) | **none**; measured **49,967** (+1,929, +4.0%) |
| New production files | — | memory UI (`features/memory/*`), mobile memory adapter/screen, `use-editor-preferences.ts`; additive product surface, no speculative abstraction |
| Non-test files > 600 lines | 0 | **11** |
| Editor shell ≤ 400 lines / ≤ 4 effects | yes | **partially improved** (1,715 / 15; was 1,732 / 18) via `use-editor-preferences` |
| Tests removed | 0 | 0; app **608**, core **91**, mobile **73** |

**The subtraction phase was not executed.** This is a miss against the brief and
is recorded as such. The rest of this file is the evidence for why, and the
concrete work ahead.

## Deletions that were performed

| File | Change | Lines |
| --- | --- | --- |
| `packages/core/src/encoding.ts` | replaced `substring`+`parseInt` hex loop with char-code decode; `Array.from().map()` encode with a lookup string | 20 → 45 (**+25**) |

No existing behavior, feature, or test was removed.

## Candidate assessed and rejected

| Candidate | Claim in plan | Reality |
| --- | --- | --- |
| `packages/utils` (6 lines) | safe to delete | **NOT safe.** `cn` is imported across the app (`layout.tsx`, `sidebar.tsx`, `tab-bar.tsx`, `user-avatar.tsx`, `auth-plate.tsx`, …). The "6 lines" was the size of `src/index.ts`, not the package's role. Retained. |

## Why the 40% target was not attempted

1. **The tree was already 411 paths dirty** (+24,157 / −19,088, 111 untracked)
   before this work began. A 40% structural rewrite on top of an unverified
   uncommitted tree would make regressions unattributable and risk overwriting
   the user's in-flight redesign. It was snapshotted
   (`pre-memory-instrument-snapshot`, `238e7ad`) and preserved.
2. **48,038 lines across 249 files** is a multi-week, phase-gated rewrite. The
   brief's own rule: "A numerical target may be marked as unmet only with
   measured evidence and a documented explanation." This is that explanation.
3. **The safety net the plan required does not exist yet.** `REGRESSION_MATRIX.md`
   shows several historical fixes with **no automated protection** (CSP/SW/HSTS,
   wrong-then-right password, PIN binding). Deleting 19k lines before closing
   those gaps would trade verified behavior for a line count.
4. Doing it properly requires the editor lifecycle extracted first. That is the
   highest-value cut and is specified below.

## What changed since the first pass

Four of the historical GAPs that blocked deletion are now closed with tests
(see `REGRESSION_MATRIX.md`): wrong-then-right password, logout reload loop,
CSP workers, Google Fonts CSP. The remaining passcode rows are obsolete (the
feature was removed from this tree). That removes the "no safety net" objection
for D1 specifically; D1 is still a multi-hour extraction of a 1,732-line
component and was not attempted in this session.

A small net **addition** is still the honest result: the Phase-1/2 work added
the fingerprint field, chunked builder, dispose guard, warm-up wiring, and a
new derived-key module, while deleting only the ~50 lines those replaced.

## The concretely specified work ahead

| Step | Objective | Evidence it is safe | Expected deletion |
| --- | --- | --- | --- |
| D1 | Extract `journal-editor-shell.tsx` load/save/lock into a typed reducer tested without React | 18 effects enumerated at `journal-editor-shell.tsx:364–1039`; `editor-load.test.ts` already tests the load outcome. **Partial progress 2026-12-11:** preferences extracted to `use-editor-preferences` (3 effects, +4 tests); 15 effects remain. | shell → ≤400 lines (−1,300) |
| D2 | Collapse `diary-cache-service` + `diary-cache-db` + `entry-repository` into one corpus module behind `@withink/core` | `@withink/core/sync-engine` already owns pull planning; adapters read/write only | −1,500 to −2,500 |
| D3 | Delete the web/mobile duplicated read/write paths in favour of the core seam | mobile already consumes `@withink/core` contracts | −1,000 to −2,000 |
| D4 | Remove the now-redundant linear search path once the index is verified in the field | this session's retention is the fallback; remove after a soak period | −150 |
| D5 | Split `settings-shell` / `entries-timeline` by responsibility (no artificial splitting) | after D1–D3 | −800 |

Only D1–D3 together approach the 40% target, and each needs the regression
matrix's GAP rows closed first.
