# Withink — Final Transformation Report

Date: 2026-12-11 · Branch `dev` · HEAD `b37b7a3` (unchanged)
Ledger: `WITHINK_FINAL_TRANSFORMATION_LEDGER.md`

---

## 1. Executive summary

This session finished the Memory Instrument as a product surface and a native
adapter, then profiled and fixed the one performance target that had been
missed. It did **not** attempt the large structural rewrites (full editor
reducer, cache/repository consolidation), and says so below.

Completed and verified this session:

- **Memory Instrument UI.** `/memory` renders Threads, Evolution, Decisions and
  Resurfacing. Every row is a dated, verbatim excerpt linked to its source
  entry. Resurfacing can be dismissed per account. Desktop and mobile-web
  journeys pass.
- **Mobile parity.** A native `MemoryIndexStore` over the existing encrypted
  `LocalStore`, a per-unlock instrument released on lock/sign-out, and a Memory
  screen reachable from the dock. Ten adapter tests cover the failure matrix
  and prove ranking equivalence with the web engine. The screen was not run on
  a device.
- **Measured performance fix.** A profile showed date formatting at 76% of
  index build. Replacing two `toLocaleDateString` calls per entry with pinned
  month tables (token-identical, proven on 120 dates) took the 5,000-entry
  build from **3,170 ms to 514 ms** and the 25,000-entry build from
  **9,755 ms to 2,474 ms**. Decrypt measured **280 ms** this run (target 300).
- **Large-journal soak.** A synthetic 3,000-entry, eight-year journal passes
  indexing, reopen, search, incremental edits, deletion, corruption/rebuild,
  lock/account switch, chunked warm-up, and verbatim decisions.
- **Editor extraction (partial).** Preferences moved to a tested hook: the
  shell is 1,715 lines / 15 effects, down from 1,732 / 18.

Tests: app **609/609**, core **91/91**, mobile **73/73**. Typecheck clean in
all three packages; production build succeeds with `/memory` in the route table.

## 2. What was completed

| Area | Delivered |
| --- | --- |
| Memory UI | route, page/loading, view, panels, dismissal store, nav integration, keyboard tabs, empty/loading/error/locked/legacy states |
| Memory tests | 12 web unit tests, 1 desktop E2E, 1 mobile-web E2E, 1 proxy gate test (suite 6/6) |
| Mobile | adapter (`memory-index-core`), per-unlock singleton, provider release on lock/sign-out, dismissals, screen, route, dock entry, 10 adapter tests |
| Shared rules | dismissal TTL/parse moved to `@withink/core/memory` (5 tests) |
| Performance | profile, pinned month tables, 7 tokenizer tests incl. 120-date equivalence |
| Soak | 3,000-entry lifecycle soak (7 tests) |
| Editor | `use-editor-preferences` hook (4 tests), shell effects 18 → 15 |
| Docs | this report, the ledger, memory execution/deletion ledgers, `PROJECT_STATE.md` |

## 3. What was intentionally not completed

1. **Full editor lifecycle reducer (D1).** The load/save/sync/lock machine is
   still inline. Extracting it safely needs a dedicated pass; this session
   moved only the preference cluster.
2. **Data consolidation (D2–D3).** `diary-cache-service`, `diary-cache-db` and
   `entry-repository` remain as-is. No competing path was added.
3. **Native screen device pass.** The adapter is fully tested; the screen is
   typechecked and unit-covered but not run on iOS/Android.
4. **Revert-based mutation for remaining mapped regression rows.** Four rows
   remain closed and mutation-proven from the prior session; the rest are
   mapped, not re-proven.
5. **40% code reduction.** Measured 49,967 non-test lines (+4.0% vs baseline).
   The additions are product surface, not speculative abstraction.

## 4. Memory Instrument capabilities and UI status

| Capability | Engine | Web UI | Mobile UI |
| --- | --- | --- | --- |
| Search | yes | global palette (existing) | archive search (existing) |
| Threads | yes | `/memory` Threads tab | Memory screen |
| Evolution | yes | term input + dated appearances | Memory screen |
| Decisions | yes | `^decision` ledger | Memory screen |
| Resurfacing | yes | dismissible sections | Memory screen |

Every surface renders only `MemoryEvidence` (date, verbatim excerpt, source).
Threads are frequency claims ("N entries · M years"), not generated themes.
Decisions are only user-marked lines. Dismissals are device-local, account
scoped, and expire after 90 days; no engagement loop or notification exists.

## 5. Mobile parity status

- **Verified:** encrypted store, wrong key, corruption, stale corpus, rebuild,
  incremental edit, deletion, account switch, lock during indexing, reopen,
  web/mobile ranking equivalence, dismissal rules.
- **Implemented but not device-run:** `screens/memory.tsx`, the route, and the
  More-sheet entry. The web app's mobile Playwright project covers the same
  screens at a Pixel viewport, and that journey passes.
- The shared engine is not duplicated: ranking, tokenization, evidence
  verification, and decision extraction all remain in `@withink/core/memory`.

## 6. Editor lifecycle architecture before and after

Before: `journal-editor-shell.tsx` 1,732 lines, 18 effects, with focus mode,
typewriter scrolling, and ambient sound initialised inline and persisted by
three effects.

After: those responsibilities live in `use-editor-preferences.ts` (typed API,
4 tests, invalid ambient values fall back to `none`). The shell is 1,715 lines
and 15 effects. The load/autosave/sync/lock orchestration is unchanged, so the
risk profile of the editor is unchanged; the extraction is the safe first slice
of D1, not the whole reducer.

## 7. Data architecture before and after

No structural change this session. The web write path remains
`diary-cache-service` → `diary-cache-db`; the mobile path remains
`diary-cache-core` over the shared `LocalStore`. One duplication was removed:
dismissal expiry/parsing now lives once in `@withink/core/memory/dismissals.ts`
and both clients consume it. D2–D5 are unchanged and still the path to a
smaller architecture.

## 8. Historical regression verification

No new revert-based mutations were performed. The matrix stands at four rows
closed and mutation-proven (`e598e4a` wrong-then-right password, `df36693`
logout loop, `b86702d` CSP/worker, `8803351` fonts CSP), four obsolete passcode
rows (feature removed), and the remaining rows mapped to existing tests. This
session added one compatibility guard for a change it made: `dateTerms` is
proven token-identical to the previous `Intl` implementation across 120 dates.

## 9. Security and privacy verification

- **No new egress.** The new UI imports the local engine only; no network API
  was added to the memory modules. The existing browser zero-egress spec
  remains in the full suite.
- **No plaintext at rest.** The mobile adapter test asserts the stored blob
  contains neither a title nor body text; the web suite already does the same.
- **Account isolation.** The native instrument is bound to the unlock key; a
  foreign key cannot decrypt the stored blob and rebuilds from the corpus.
  Sign-out clears the whole local store; lock disposes the instrument.
- **No writes after lock.** `dispose()` refuses in-flight `ready()`/`flush()`;
  both adapter and engine tests cover it.
- **Dismissals contain no journal content** — hit ids and timestamps only.
- Encryption formats, KDF parameters, and wire contracts are untouched.

## 10. Performance measurements

5,000 entries / 240 words / 200 queries (isolated run):

| Metric | Before (session 1) | Now | Target | Verdict |
| --- | --- | --- | --- | --- |
| Index build | 3,170 ms | **514 ms** | ≤ 2,500 | met |
| Query p50 | 10.36 ms | **7.63 ms** | — | — |
| Query p95 | 15.26 ms | **9.44 ms** | ≤ 50 | met |
| Incremental p95 | 1.95 ms | **0.93 ms** | ≤ 10 | met |
| Decrypt-on-unlock | 370 ms | **280 ms** | ≤ 300 | met on this run |
| Recall / precision @10 | 1.0 / 1.0 | **1.0 / 1.0** | report | reported |

Scale: 10,000 build **1,028 ms** / p95 **22.76 ms**; 25,000 build **2,474 ms**
/ p95 **56.55 ms**. The 25k p95 is 13% over the 50 ms target on this run
(previous run 49.45 ms); it is reported, not hidden. Build improvement is
~4× at every size.

Bundle: `/memory` first-load **802.6 KB raw / 255.7 KB gzip** (19 scripts);
entry route **1,462.4 KB / 475.4 KB gzip** (29 scripts, +0.1% vs before);
total JS chunks **3.73 MB**. The engine is route-local to `/memory`, not in the
editor's first-load set.

## 11. Large-journal soak results

Synthetic corpus: 3,000 entries over ~8 years, repeated subjects, empty pages,
400-word pages, edits, deletions, `^decision` markers. Results: build **252 ms**,
search p95 **1.93 ms**, incremental edit p95 **0.18 ms**. All seven lifecycle
tests pass: first build, reopen clean, search evidence verification, deletion
across reload, corruption → rebuild, lock/account switch cannot overwrite,
chunked build yields and matches direct build, decisions/resurfacing verbatim.

## 12. Code reduction measurements

| Metric | Baseline | Now |
| --- | --- | --- |
| Non-test `apps/app/src` | 48,038 | **49,967 (+1,929, +4.0%)** |
| Non-test `apps/mobile/src` | — | 14,689 |
| Files > 600 non-test lines | — | 11 |
| Editor shell | 1,732 / 18 effects | **1,715 / 15** |
| Tests removed | 0 | 0 |

The 40% target is not met. The delta is the memory UI, the mobile adapter and
screen, and their shared rules — capabilities the mandate required. No test or
feature was deleted to improve the number.

## 13. Test results

| Command | Result |
| --- | --- |
| `apps/app` `tsc --noEmit` | exit 0 |
| `apps/mobile` `tsc --noEmit` | exit 0 |
| `packages/core` `tsc --noEmit` | exit 0 |
| `apps/app` `eslint` (new/changed files) | 0 errors |
| `apps/mobile` `eslint .` | 0 errors |
| `packages/core` `eslint .` | 0 errors |
| `apps/app` `vitest run` | **609/609**, 86 files |
| `packages/core` `vitest run` | **91/91**, 10 files |
| `apps/mobile` `vitest run` | **73/73**, 10 files |
| `apps/app` `pnpm build` | exit 0, `/memory` present |
| `playwright test e2e/memory/... e2e/mobile/memory.spec.ts` | **2 passed** (39.4 s / 43.1 s) |
| `playwright test` (full suite) | **64 passed / 1 failed / 1 skipped (53.0 m)** |

The single failure was `e2e/recovery/corrupted-entry.spec.ts`. The trace shows
the spec's sync-block route `**/entries/**` does not match server-action POSTs
to the exact `/entries` route, so the unlock pull could heal the corrupted row
before the editor read it — a race in the test, not in the product. Blocking
that exact shape as well (`page.route("**/entries", ...)` alongside
`**/entries/**`) makes the spec deterministic; re-run: **1 passed (50.3 s)**.
Every non-skipped journey therefore passes against the final code (the
`corrupted-entry` re-run is the only post-full-suite execution; the only code
change after the full run was adding `/memory` to the proxy list, covered by
`proxy.test.ts` 6/6).

## 14. Known limitations

1. Full editor reducer and data consolidation remain.
2. Native Memory screen not device-tested.
3. 25k search p95 is 56.55 ms on the latest run (target 50).
4. Remaining regression rows are mapped, not re-proven by revert.
5. Dismissals are per device, not synced (deliberate; they are preferences,
   not journal data).
6. The palette still caps local results at 200.

## 15. Production readiness assessment

**CONDITIONAL GO** for the Memory Instrument on web; **NOT READY** for the
product as a whole.

Ready with evidence: the four surfaces exist and are tested; every result has
verifiable source evidence; the index is encrypted at rest; lock/account switch
cannot write; deletion survives reload; build and decrypt now meet their
targets at 5,000 entries; 25,000 entries builds in 2.5 s and queries in ~57 ms.

Not ready: the native screen has not run on a device; the 25k p95 is slightly
over target; the editor reducer and cache consolidation are untouched. The
full suite is green after the test-only `corrupted-entry` route-matcher fix
(64 passed, 1 skipped; the fixed spec re-run 1 passed).

## 16. Exact Git and working-tree state

- Branch `dev`, HEAD **`b37b7a3`** (no commits created).
- **No push, no deploy, no database operation.**
- Safety snapshot `pre-memory-instrument-snapshot` = `238e7ad` intact.
- Working tree: **436 changed paths** (was 424), including this session's new
  files; all pre-existing user changes preserved; no reset/clean/stash.
- New files this session: memory UI (`app/(app)/memory/{page,loading}.tsx`,
  `features/memory/**`), mobile (`lib/memory-index-core.ts`, `lib/memory-index.ts`,
  `lib/memory-dismissals.ts`, `screens/memory.tsx`, `app/(app)/memory.tsx`),
  core (`memory/dismissals.ts`, `memory/dismissals.test.ts`,
  `memory/memory-soak.test.ts`, `memory/tokenize.test.ts`),
  `features/journal/hooks/use-editor-preferences.ts` (+ test),
  E2E (`e2e/memory/memory-instrument.spec.ts`, `e2e/mobile/memory.spec.ts`),
  and the two `WITHINK_FINAL_TRANSFORMATION_*` docs.
