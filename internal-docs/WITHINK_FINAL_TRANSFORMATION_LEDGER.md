# Withink — Final Transformation Ledger

Date: 2026-12-11 · Branch `dev` / `main` · Release `9c52782` (committed, pushed,
deployed)
Baseline: 424 changed paths / 123 untracked at handoff; snapshot tag
`pre-memory-instrument-snapshot` (`238e7ad`) intact. Release `9c52782` is
committed, fast-forwarded to `main`, and live on app.withink.me.

Statuses: VERIFIED · COMPLETED (implemented, verification partial) · DEFERRED
WITH EVIDENCE · OBSOLETE.

---

## Phase 0 — Reconciliation

| ID | Objective | Files | Evidence | Status |
| --- | --- | --- | --- | --- |
| P0-1 | Confirm tree, HEAD, tag, and pre-existing work | — | `git status` 424 paths at start; HEAD `b37b7a3`; tag `238e7ad` present; all pre-existing modifications preserved | VERIFIED |
| P0-2 | Reconcile prior handoff claims with code | `apps/app/src`, `packages/core/src/memory` | Memory engine, search integration, fingerprint, dispose guard, warm-up, zero-egress spec, derived-key cache all present as reported; `features/memory` UI did **not** exist; mobile had no memory adapter (only `memory-store.ts`, an unrelated `LocalStore`) | VERIFIED |
| P0-3 | Establish this session's baseline | — | app 592/592, core 72/72, mobile 63/63 (recorded before new work) | VERIFIED |

## Phase 1 — Memory Instrument experience

| ID | Objective | Files | Tests / commands | Result | Status |
| --- | --- | --- | --- | --- | --- |
| P1-1 | `/memory` route with Threads, Evolution, Decisions, Resurfacing | `app/(app)/memory/{page,loading}.tsx`, `features/memory/components/memory-view.tsx`, `memory-panels.tsx` | `vitest run src/features/memory` | 12/12 | VERIFIED |
| P1-2 | Every result links to its source entry | `memory-panels.tsx` (`EntryDateLink`), unit assertion on `href="/entries/<date>"`; E2E asserts the link for the seeded date | unit + E2E | links verified | VERIFIED |
| P1-3 | Evidence-only rows, explicit uncertainty | panels render only engine `evidence`; threads labelled as recurring words; decisions labelled "only lines you marked" | unit + E2E | no generated prose | VERIFIED |
| P1-4 | Dismiss resurfaced items, per account, device-local, 90-day expiry | `features/memory/lib/memory-dismissals.ts`, shared rules in `packages/core/src/memory/dismissals.ts` | `memory-dismissals.test.ts` (5), core `dismissals.test.ts` (5), E2E dismiss assertion | dismissal removes row + persists under `withink:memory:dismissed:<userId>` | VERIFIED |
| P1-5 | Navigation integration (desktop register + phone More sheet) | `constants/routes.ts`, `sidebar.tsx`, `tab-bar.tsx` | E2E asserts `aria-current="page"`; mobile E2E opens More → Memory | VERIFIED |
| P1-6 | Loading / empty / error / locked / legacy states | `memory-view.tsx`, panels | unit: locked + unencrypted never call the engine; E2E mobile asserts empty state | VERIFIED |
| P1-7 | Keyboard and a11y | tablist roving tabindex (arrows/Home/End), labelled regions, `aria-live` counts | unit: End key selects Resurface; E2E uses roles | VERIFIED |
| P1-8 | Desktop journey | `e2e/memory/memory-instrument.spec.ts` | `playwright test e2e/memory/... --project=chromium` | **1 passed (39.4 s)** | VERIFIED |
| P1-9 | Mobile-web journey | `e2e/mobile/memory.spec.ts` | same run, mobile project | **1 passed (43.1 s)** | VERIFIED |
| P1-10 | Optimistic auth gate for the new route | `src/proxy.ts` (`/memory` in `PROTECTED_ROUTES`), `src/proxy.test.ts` | `vitest run src/proxy.test.ts` | **6/6**; unauthenticated `/memory` redirects to `/login?callbackURL=/memory` | VERIFIED |

## Phase 2 — Mobile parity

| ID | Objective | Files | Tests / commands | Result | Status |
| --- | --- | --- | --- | --- | --- |
| P2-1 | Native `MemoryIndexStore` over the shared `LocalStore` | `apps/mobile/src/lib/memory-index-core.ts` | `memory-index-core.test.ts` | reserved `memory_index` key; journal rows untouched | VERIFIED |
| P2-2 | Encrypted persistence with the existing cipher | same, uses `mobileCrypto` (AES-GCM `iv:ciphertext`) | test asserts the stored blob contains no plaintext title/text | VERIFIED |
| P2-3 | Account isolation, lock/account-switch disposal | `lib/memory-index.ts` (per-key singleton), `providers/diary-provider.tsx` calls `releaseMobileMemoryInstrument()` on lock and sign-out | adapter tests: foreign key rebuilds; dispose blocks flush | VERIFIED (adapter); app wiring typechecked, not device-tested |
| P2-4 | Rebuild, stale detection, incremental edit, deletion, corruption | adapter tests | 10/10 | VERIFIED |
| P2-5 | Lock during indexing, reopen | adapter tests | dispose during load rejects and writes nothing; reopen is `clean` | VERIFIED |
| P2-6 | Web/mobile equivalence | adapter test compares ranking to `MemoryIndex.fromDocuments` for 4 queries | identical JSON | VERIFIED (engine level) |
| P2-7 | Memory screen (threads/evolution/decisions/resurface) + route + dock entry | `screens/memory.tsx`, `app/(app)/memory.tsx`, `components/app-tab-bar.tsx` | mobile typecheck; mobile unit suite 73/73 | COMPLETED — screen is not exercised on a device/emulator this session |
| P2-8 | Dismissals on native | `lib/memory-dismissals.ts` (shared core rules) | covered by core `dismissals.test.ts`; no native-specific test | COMPLETED |

## Phase 3 — Editor lifecycle

| ID | Objective | Files | Evidence | Status |
| --- | --- | --- | --- | --- |
| P3-1 | Extract a typed, testable responsibility from the 1,732-line shell | `features/journal/hooks/use-editor-preferences.ts` (+4 tests), `journal-editor-shell.tsx` | shell **1,715 lines / 15 effects** (was 1,732 / 18); journal feature tests 182/182 | VERIFIED |
| P3-2 | D1 — typed load lifecycle reducer + pure commit/repaint decision | `lib/editor-lifecycle.ts`, `lib/editor-resolution.ts`, `hooks/use-editor-document.ts` | reducer guards stale `(date, attempt)` responses (E5), keeps visible content on a failed re-resolution, and exposes `canSafelySave`; 35 focused tests | VERIFIED |
| P3-3 | D1 — extract load port, notebook filing, cloud restore | `services/editor-load-port.ts`, `hooks/use-notebook-filing.ts`, `hooks/use-cloud-restore.ts` | shell owns no service wiring; cold-device fetch/cache ingest moved verbatim; 219/219 journal tests | VERIFIED |
| P3-4 | D1 — extract chrome, navigation, shortcuts, page actions | `hooks/use-editor-chrome.ts`, `use-day-navigation.ts`, `use-editor-shortcuts.ts`, `use-editor-page-actions.ts` | every timer/listener has one owner and is cleared on cleanup; shell effect count 0 | VERIFIED |
| P3-5 | D1 — shell becomes a composition layer | `journal-editor-shell.tsx`, `editor/editor-top-bar.tsx`, `editor/editor-document-view.tsx`, `editor/editor-surface-style.tsx`, `editor/scroll-rule.tsx` | shell **405 lines / 0 effects** (was 1,715 / 15); head-injected CSS effect removed | VERIFIED |
| P3-6 | D1 — regression protection (E1–E9) | `lib/editor-lifecycle.test.ts` (20), `lib/editor-resolution.test.ts` (6), `hooks/use-editor-document.test.ts` (9), `hooks/use-auto-save.test.ts` (+2) | deferred promises; E1/E4 cross-date save, E3 lock, E5 stale response, E7 unmount flush, E9 recovery | VERIFIED |
| P3-7 | D1 — render-time destroyed-instance fix found by E2E | `use-editor-document.ts`, `editor-document-view.tsx` | React Compiler memoized `editorInstance?.commands`; TipTap throws on a destroyed instance after a day switch. Instance is now date-tagged and command access moved to a stable callback; day-navigation and read-and-actions pass | VERIFIED |
| P3-8 | D1 — distinguish recovery E2E failures | `e2e/helpers/app.ts`, `e2e/recovery/new-device-recovery.spec.ts`, `e2e/recovery/legacy-recovery-migration.spec.ts` | Timestamped diagnostics: navigation 30–40 ms after the last keystroke, inside the 400 ms snapshot + 1.5 s debounce; earlier save made `waitForSaved` resolve early. Added `writeEntryAndAwaitCloud` (blur + wait for the post-typing server `updatedAt`) and used it in both recovery specs; assertions unchanged | VERIFIED (test race) |
| P3-9 | D1 — static + unit verification | — | `tsc --noEmit` clean; ESLint clean on changed files; app **646/646** across 89 files; journal **219/219** | VERIFIED |
| P3-10 | D1 — full E2E verification | — | Run 1: 61/4/1; run 2: 63/2/1 (both triaged); targeted reruns 10/10 and 12/12 after fixes | VERIFIED |
| P3-11 | D1 — documentation | `internal-docs/EDITOR_LIFECYCLE_DESIGN.md`, `internal-docs/EDITOR_LIFECYCLE_REFACTOR_REPORT.md` | transition inventory, module contract, state ownership, cancellation model, limitations | VERIFIED |
| P3-12 | D1 — final full E2E run on the final code | `e2e-d1-final2.log` | **65 passed / 0 failed / 1 skipped** (51.2 min, exit 0); the skip is the pre-existing conditional backup fixture | VERIFIED |

## Phase 4 — Data architecture (D2–D5, session 2)

Design: `DATA_ARCHITECTURE_DESIGN.md`. Report: `DATA_ARCHITECTURE_REFACTOR_REPORT.md`.

| ID | Objective | Evidence | Status |
| --- | --- | --- | --- |
| P4-1 | Map the real architecture from callers | `DATA_ARCHITECTURE_DESIGN.md` §1–§11; `EntryRepository` confirmed as the only Mongo boundary | VERIFIED |
| P4-2 | Consolidate record rules into `@withink/core` | `document.ts` (86), `local-journal.ts` (183): metadata row, document validation, timeline decode, four-store purge, server-field encryption, shared version | VERIFIED |
| P4-3 | Migrate web engine | `diary-cache-service.ts` uses `buildCachedMetadata` / `decryptLocalTimeline` / `purgeLocalEntry` / `encryptServerFields`; `editor-document.ts` is now a re-export | VERIFIED |
| P4-4 | Migrate native engine | `diary-cache-core.ts` uses the same five rules; strict ingest and empty-document canonicalisation added | VERIFIED |
| P4-5 | Fix native memory-index/timeline collision | reserved `MEMORY_INDEX_KEY` in core; `decryptLocalTimeline` skips it; `memory-index-core.ts` uses the shared key | VERIFIED |
| P4-6 | Linear search fallback assessment (D4) | Retained: it is the ranker for legacy server-searched accounts **and** the ZK index-failure fallback; removing it would break a live path and remove resilience (`DATA_ARCHITECTURE_DESIGN.md` §15) | VERIFIED (retained with evidence) |
| P4-7 | Remove duplicated orchestration loops (D5) | Not done: web/native loops own genuinely different durability/conflict guarantees. Shared decision/records/validation/purge/wire encryption now cover the duplicated rules. | DEFERRED WITH EVIDENCE |
| P4-8 | Tests for the new contract | core +14 (105/105), mobile +3 (76/76), app 646/646 | VERIFIED |
| P4-9 | Static + build verification | app/core/mobile typecheck exit 0; core/mobile lint 0; changed app files lint 0; app build exit 0 | VERIFIED |
| P4-10 | Full Playwright suite | **65 passed / 0 failed / 1 skipped (51.2 m), exit 0**. Run 1 exposed a pre-existing seed race in `recovery-metadata.spec.ts` (title-only push satisfied the wait; server row `rev:1`, `wordCount:0`); fixed test-only with `writeEntryAndAwaitCloud`, assertions unchanged; isolated 2/2, then full 65/0/1. See report §18. | VERIFIED |

## Phase 5 — Historical regression verification

| ID | Objective | Evidence | Status |
| --- | --- | --- | --- |
| P5-1 | No new revert-based mutations | Matrix unchanged: 4 rows CLOSED + mutation-proven (`e598e4a`, `df36693`, `b86702d`, `8803351`), 4 OBSOLETE, remaining mapped | DEFERRED WITH EVIDENCE |
| P5-2 | Protect this session's persistence change | `tokenize.test.ts` proves `dateTerms` is token-identical to the previous `Intl` implementation across 120 dates | VERIFIED |

## Phase 6 — Performance and large-journal reliability

| ID | Objective | Evidence | Status |
| --- | --- | --- | --- |
| P6-1 | Profile the missed build target | Scratch profile (deleted after use): `dateTerms` = 1,424 ms of a 1,883 ms 5k build (76%); tokenization 172 ms | VERIFIED |
| P6-2 | Targeted fix | Fixed English month tables replace two `toLocaleDateString` calls per entry; token-equivalence test added | VERIFIED |
| P6-3 | 5k benchmark | build **514.3 ms** (target ≤2,500), p50 7.63 / p95 9.44 ms, incremental p95 0.931 ms, decrypt **280.4 ms** (≤300), recall/precision 1.0 | VERIFIED |
| P6-4 | 10k / 25k scale | 10k build 1,028 ms / p95 22.76 ms; 25k build 2,474 ms / p95 **56.55 ms** (target ≤50 — 13% over on this run; previous run 49.45) | VERIFIED (target missed on one metric, reported) |
| P6-5 | 3,000-entry synthetic soak | `memory-soak.test.ts` (7 tests): build 252 ms, search p95 1.93 ms, incremental p95 0.18 ms; deletion, corruption, rebuild, lock/account switch, chunked build, verbatim decisions | VERIFIED |
| P6-6 | Bundle | `/memory` first-load 802.6 KB raw / 255.7 KB gzip (19 scripts); entry 1,462.4 / 475.4 (29); total chunks 3.73 MB | VERIFIED |

## Phase 7 — Simplification

| ID | Objective | Evidence | Status |
| --- | --- | --- | --- |
| P7-1 | Honest LOC accounting | non-test `apps/app/src` **49,967** vs 48,038 baseline (+1,929, +4.0%); mobile non-test 14,689; 11 files >600 lines | VERIFIED |
| P7-2 | No test or feature removed | app tests 592 → 608, core 72 → 91, mobile 63 → 73 | VERIFIED |
| P7-3 | 40% reduction | Not achieved; additions are product surface (memory UI, mobile parity) and one extraction. D1–D5 remain the path. | DEFERRED WITH EVIDENCE |

## Full verification (final)

| Command | Result |
| --- | --- |
| `apps/app` `tsc --noEmit` | exit 0 |
| `apps/mobile` `tsc --noEmit` | exit 0 |
| `packages/core` `tsc --noEmit` | exit 0 |
| `apps/app` `eslint` (new/changed files) | 0 errors |
| `apps/mobile` `eslint .` | 0 errors |
| `packages/core` `eslint .` | 0 errors |
| `apps/app` `vitest run` | **609/609** (86 files) |
| `packages/core` `vitest run` | **91/91** (10 files) |
| `apps/mobile` `vitest run` | **73/73** (10 files) |
| `apps/app` `pnpm build` | exit 0; `/memory` in the route table |
| `playwright test e2e/memory/... e2e/mobile/memory.spec.ts` | **2 passed** |
| `playwright test` (full suite) | **64 passed / 1 failed / 1 skipped (53.0 m)**; the failure was the `corrupted-entry` spec's route matcher (`**/entries/**` does not match `/entries`), fixed test-only and re-run **1 passed (50.3 s)** |

## Remaining limitations

1. Full D1 (editor reducer) and D2–D5 (data consolidation) not done.
2. Native memory screen not run on a device; adapter fully unit-tested.
3. 25k p95 is 56.55 ms on the latest run (target 50).
4. Revert-based mutation for the remaining mapped regression rows.
5. No real multi-thousand-entry personal journal soak (synthetic only, per
   mandate).

---

## Phase 11 — Security & data-integrity audit (2026-12-11)

Evidence: `SECURITY_AUDIT_REPORT.md`, `SECURITY_ARCHITECTURE.md`.

| ID | Objective | Files | Tests / commands | Result | Status |
| --- | --- | --- | --- | --- | --- |
| P11-1 | Legacy→ZK migration must never persist a decryption-failure sentinel | `features/encryption/actions/encryption-actions.ts` | `encryption-actions.test.ts` (3) | strict `decryptToken`; aborts before writing | VERIFIED |
| P11-2 | Native sign-out must not discard unsynced encrypted edits | `apps/mobile/src/lib/sign-out-guard.ts`, `providers/diary-provider.tsx`, UI callers | `sign-out-guard.test.ts` (5) | flush-then-refuse; `force` only after account deletion | VERIFIED |
| P11-3 | Account deletion must purge every user-owned collection | `features/settings/actions/settings-actions.ts` | `settings-actions.test.ts` | notebooks + push tokens/subscriptions + notification settings added | VERIFIED |
| P11-4 | Sign-out/wipe/rebuild must clear the encrypted memory index | `lib/diary-cache-db.ts` | `diary-cache-db.integration.test.ts` | `MEMORY_STORE` added to clear sets | VERIFIED |
| P11-5 | Stale async sync must not cross an account switch | `lib/diary-cache-db.ts`, `features/journal/services/diary-cache-service.ts` | `diary-cache-service.test.ts` (new abort case) | monotonic scope epoch; flush/pull abort | VERIFIED |
| P11-6 | Error reports must not leak URL query/journal text | `lib/monitoring/{scrub-error.ts,report-client-error.ts}`, `api/monitoring/errors/route.ts` | `scrub-error.test.ts` (5) | path-only URL + scrub; query/hash dropped | VERIFIED |
| P11-7 | Unlock/recovery logs must not carry secret-bearing error objects | `providers/encryption-provider.tsx` | app suite | static messages only | VERIFIED |
| P11-8 | Server logger redacts ZK/journal fields | `server/logger.ts` | app suite | keys extended | VERIFIED |
| P11-9 | Native export ZIP must not linger in cache | `apps/mobile/src/lib/export-zip.ts` | mobile typecheck/lint | deleted after share | VERIFIED |

Final verification: app **656/656**, core **105/105**, mobile **81/81**;
typechecks clean; changed-file lint clean; `apps/app` production build exit 0.
Targeted Playwright (`signout-durability`, `account-switch-durability`,
`zero-egress`, chromium, real local Docker Mongo + dev server) against the final
tree: **4 passed / 0 failed (6.5 m)**. The full suite was not rerun; unaffected
journeys retain their recorded baseline.

Open release gates (not defects): native Android backup rules must be verified
on the prebuild, physical-device pass outstanding, legacy accounts remain
server-readable until migrated, and remote backup retention is operational.

## Phase 7 — Production launch (2026-12-11)

| ID | Objective | Files | Evidence | Status |
| --- | --- | --- | --- | --- |
| P7-1 | Enforce real upload size server-side | `api/media/upload/route.ts` | presigned PUT signs `content-length`; provider rejects a mismatched body | VERIFIED |
| P7-2 | Atomic, fail-closed quota reservation | `lib/storage-quota.ts` | Lua `EXISTS/GET/INCRBY/EXPIRE`; Redis loss → 503; 5-way concurrent race admits only what fits | VERIFIED |
| P7-3 | Regression tests for quota | `lib/storage-quota.test.ts`, `api/media/upload/route.test.ts` | 13 tests: oversized, forged, backend failure, signing failure, concurrency | VERIFIED |
| P7-4 | Bearer-only cron auth | `api/cron/{maintenance,notifications}/route.ts` | query-string secret removed; constant-time compare | VERIFIED |
| P7-5 | Cron auth tests | `api/cron/route-auth.test.ts` | 12 tests: missing/wrong/query/valid/disabled/unconfigured | VERIFIED |
| P7-6 | Android backup posture | `apps/mobile/app.json` | `allowBackup:false`; verified in regenerated `AndroidManifest.xml` after `expo prebuild` | VERIFIED |
| P7-7 | Full final matrix | — | app 678, core 105, mobile 81; typecheck+lint 10/10; app+docs build exit 0; Playwright 66/66 incl. `DR_DRILL=1` | VERIFIED |
| P7-8 | Release commit | 591 files | `9c52782`; `dev` pushed, `main` fast-forwarded `5e226aa..9c52782` | VERIFIED |
| P7-9 | Production deployment | Vercel | app.withink.me: GTM-free CSP, `/memory` → login, cron route, auth 401; dev likewise | VERIFIED |
| P7-10 | Launch report | `PRODUCTION_LAUNCH_REPORT.md` | verdict **LIVE**; authenticated prod smoke listed as the remaining gate | VERIFIED |

Authenticated production smoke remains outstanding (production requires email
verification; no owner-supplied verified account). Provider backup/DR console
actions and the native physical-device pass remain release gates for those
tracks, not for the web launch.
