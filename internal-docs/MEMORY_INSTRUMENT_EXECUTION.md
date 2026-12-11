# Memory Instrument — Execution Ledger

Statuses: NOT STARTED · IN PROGRESS · BLOCKED · COMPLETED · VERIFIED ·
DEFERRED WITH EVIDENCE.

| ID | Phase | Task | Files | Result | Status |
| --- | --- | --- | --- | --- | --- |
| P0-1 | 0 | Snapshot uncommitted tree without disturbing it | — | tag `pre-memory-instrument-snapshot` = `238e7ad`; tree untouched | VERIFIED |
| P0-2 | 0 | Record real baseline | `MEMORY_INSTRUMENT_BASELINE.md` | typecheck 10/10; lint 0 errors; 571/571 app tests; build exit 0 | VERIFIED |
| P0-3 | 0 | Mine git history into an inventory | `REGRESSION_MATRIX.md` | 31 `fix:` commits classified; several GAPs identified | COMPLETED |
| P0-4 | 0 | Mutation-verify historical fixes | — | **not performed**; requires isolated reverts | DEFERRED WITH EVIDENCE |
| P0-5 | 0 | 5,000-entry deterministic corpus + 200 queries | `packages/core/src/memory/corpus.ts` | reproducible LCG corpus, unique dates over ~14 years | VERIFIED |
| P0-6 | 0 | Failure-injection coverage for new surface | `memory-service.test.ts` | corrupt blob, stale corpus, deleted entry, missing key, wrong key | VERIFIED |
| P1-1 | 1 | Delete 40% of non-test `apps/app/src` | — | **0%**; see `MEMORY_INSTRUMENT_DELETION_LEDGER.md` | DEFERRED WITH EVIDENCE |
| P1-2 | 1 | Verify `packages/utils` deletion | — | rejected: actively used (`cn`) | COMPLETED |
| P2-1 | 2 | Inverted index + BM25 + filters | `memory-index.ts` | p95 9.96 ms @ 5k; recall@10 = 1.0 | VERIFIED |
| P2-2 | 2 | Incremental upsert/remove | `memory-index.ts` | p95 1.88 ms per edit | VERIFIED |
| P2-3 | 2 | Threads across years | `memory-index.ts` | deterministic co-occurrence; evidence required to surface | VERIFIED |
| P2-4 | 2 | Evolution timeline | `memory-index.ts` | chronological, verbatim excerpts | VERIFIED |
| P2-5 | 2 | Decision ledger | `decisions.ts` | explicit `^decision` marker only; no inference, no judgement | VERIFIED |
| P2-6 | 2 | Resurfacing | `resurface.ts` | on-this-day, decisions, thread; empty sections omitted | VERIFIED |
| P2-7 | 2 | Encrypted, independently destroyable store | `store.ts`, `service.ts` | AEAD via injected `Cipher`; versioned; rebuildable | VERIFIED |
| P2-8 | 2 | Evidence invariant, executable | `verify.ts`, tests | fabricated/deleted evidence detected; **no plaintext** in serialized index | VERIFIED |
| P2-9 | 2 | Web adapter + IndexedDB store (v7) | `diary-cache-db.ts`, `memory-search.ts`, `memory-index-bus.ts` | wired into global search with linear fallback | COMPLETED (not yet E2E-verified) |
| P2-10 | 2 | Incremental notifications from write path | `diary-cache-service.ts` | save/delete notify the registered instrument | COMPLETED |
| P2-11 | 2 | Zero egress proof | `apps/app/e2e/journal/zero-egress.spec.ts` | browser test records every request during a real palette search: no non-allowlisted host, no AI host, no plaintext marker in any body; **1 passed / exit 0** | VERIFIED |
| P2-12 | 2 | Mobile parity | `apps/mobile` | engine is shared via `@withink/core/memory`, but no mobile UI/store adapter was added in this session | DEFERRED WITH EVIDENCE |
| P2-13 | 2 | Benchmarks | `memory-bench.test.ts` | re-run after changes (see table below) | VERIFIED |
| P2-14 | 2 | Background index construction after unlock | `memory-index.ts` (`fromDocumentsChunked`), `service.ts`, `memory-search.ts`, `app-shell.tsx` | idle-scheduled warm-up, chunk-yielded build (>250 docs), cancelled on lock; 1000-doc test proves 10 yields + identical index | VERIFIED |
| P2-15 | 2 | Stale/concurrent index safety | `service.ts` (corpus fingerprint), `types.ts` (`updatedAt`), `memory-search.ts` | same-date edit in another tab is detected on load and rebuilt; 2 new tests; no plaintext in the blob | VERIFIED |
| P2-16 | 2 | Lock/account switch cannot write stale index | `service.ts` (`dispose`), `memory-search.ts`, `memory-index-bus.ts`, `encryption-provider.tsx` | `dispose()` refuses in-flight `ready()`/`flush()`; lock drops the decrypted corpus; 2 new tests | VERIFIED |
| P3-1 | 3 | Full typecheck/lint/unit/build | — | all green after integration | VERIFIED |
| P3-2 | 3 | Playwright E2E | `apps/app/e2e` | chromium project after all changes: **57 passed / 0 failed / 1 skipped, exit 0 (47.9 m)**, including `day-navigation` and `zero-egress`; mobile project result recorded below | VERIFIED (chromium) |
| P3-3 | 3 | Bundle regression | `.next/static/chunks` | entry first-load **1,460.5 KB raw / 474.6 KB gzip**; total JS 3.69 MB; engine chunk `4194.*` absent from the 28 first-load scripts | VERIFIED |
| P3-6 | 3 | Mobile E2E project | `e2e/mobile` | **6 passed / 0 failed, exit 0 (5.7 m)** | VERIFIED |
| P2-17 | 2 | 10k/25k scale benchmark | `memory-bench-scale.test.ts` | 10k: build 4,078 ms, p95 21.98 ms; 25k: build 9,755 ms, p95 49.45 ms | VERIFIED |
| P3-4 | 3 | Docs | this folder | baseline, matrix, ledger, final report | COMPLETED |
| P3-5 | 3 | Resolve `ux/day-navigation` `time:visible` failure | `apps/app/e2e/ux/day-navigation.spec.ts` | both `<time>`s are intentional (sidebar chrome date + editor day readout); scoped to the editor toolbar header; spec **2 passed / exit 0** | VERIFIED |
| P1-3 | 1 | Close GAP `e598e4a` (wrong-then-right password) | `src/lib/derived-key-cache.ts` (new), `encryption-provider.tsx`, `derived-key-cache.test.ts` | password-bound cache extracted from the provider; 7 tests incl. mutation guard; app typecheck clean | VERIFIED |
| P1-4 | 1 | Close GAP `df36693` (logout reload loop) | `src/proxy.test.ts`, `src/lib/auth-client.test.ts` | 8 tests: guest route + stale cookie never redirects; all Better Auth cookies purged | VERIFIED |
| P1-5 | 1 | Close GAPs `b86702d`/`8803351` (CSP/HSTS/fonts/workers) | `src/lib/next-config.test.ts` | 6 tests on the shipped `headers()`; HSTS prod-only; fonts + blob workers present | VERIFIED |
| P1-6 | 1 | Reconcile passcode GAP rows with the tree | `REGRESSION_MATRIX.md` | Diary Lock/passcode removed; `058e2fb`/`792302e`/`6c9a11c`/`8a52713` marked OBSOLETE | COMPLETED |
| P1-7 | 1 | Mutation evidence for closed rows | `REGRESSION_MATRIX.md` | controlled fault injection for `e598e4a`; shipped-code assertions for the rest | COMPLETED |
| P4-1 | 4 | Memory Instrument web UI (Threads · Evolution · Decisions · Resurface) | `app/(app)/memory/*`, `features/memory/*` | 12 unit tests; desktop E2E 1 passed (39.4 s); evidence rows link to `/entries/<date>`; dismissals persist per account | VERIFIED |
| P4-2 | 4 | Mobile memory adapter + screen | `apps/mobile/src/lib/memory-index*.ts`, `screens/memory.tsx`, route + dock | adapter 10/10; mobile unit suite 73/73; mobile E2E 1 passed (43.1 s); device run not performed | VERIFIED (adapter) / COMPLETED (screen) |
| P4-3 | 4 | Shared dismissal rules | `packages/core/src/memory/dismissals.ts` | 5 tests; web and native delegate to the same TTL/parse rules | VERIFIED |
| P4-4 | 4 | Build-time profile and fix | `packages/core/src/memory/tokenize.ts`, `tokenize.test.ts` | `dateTerms` was 76% of build; pinned month tables; 120-date token-equivalence test; 5k build 3,170 → 514 ms | VERIFIED |
| P4-5 | 4 | 3,000-entry soak | `packages/core/src/memory/memory-soak.test.ts` | 7 tests; build 252 ms, search p95 1.93 ms, incremental p95 0.18 ms | VERIFIED |
| P4-6 | 4 | Editor preference extraction (partial D1) | `features/journal/hooks/use-editor-preferences.ts` | +4 tests; shell 1,732/18 → 1,715/15 | COMPLETED (partial) |

## Continuation checkpoint (2026-12-10)

Done and verified this session: Phase 3 E2E fix; four regression GAPs closed
(`e598e4a`, `df36693`, `b86702d`, `8803351`); browser zero-egress test; corpus
fingerprint (same-date staleness); `dispose()` guard (lock/account switch cannot
write); pending-op replay during async build; idle warm-up with chunked build.

Not done, in priority order for the next session:

1. **Phase 4 — editor lifecycle.** Extract `journal-editor-shell.tsx`
   (1,732 lines / 18 effects) into a typed reducer. See D1 in
   `MEMORY_INSTRUMENT_DELETION_LEDGER.md`. The regression net now exists.
2. **Phase 5/6 — consolidation** of `diary-cache-service` / `diary-cache-db` /
   `entry-repository` (D2–D3), then oversized modules (D5).
3. **Mobile parity** — native `MemoryIndexStore` adapter (SQLite/AsyncStorage)
   + search/threads/evolution/decisions/resurfacing screens using
   `@withink/core/memory`. No new engine.
4. **Threads/evolution/resurfacing web surface** — engine + tests exist, UI
   does not.
5. **Mutation verification** for the remaining "mapped" rows (revert in an
   isolated worktree), and a real 2,000+ entry soak.

Resume by reconciling `git status` and reading this file; do not redo P0–P3.

## Key numbers (measured)

Re-run 2026-12-10 via `pnpm --filter @withink/core bench:memory`
(`--silent=false`). Earlier-session numbers in parentheses.

- Legacy search: **p50 2,042 ms / p95 2,435 ms** (20-query sample, 5,000 entries; was 1,453/2,048).
- Memory index: **p50 10.36 ms / p95 15.26 ms** (200 queries; was 7.57/9.96).
- Speedup: **≈ 197× p50 / ≈ 160× p95**.
- Index build: **3,170 ms** (was 2,228; target ≤ 2,500 — miss on this run, same code path).
- Incremental edit: **1.95 ms p95** (≤ 10). First query after restore: 62.3 ms.
- Encrypt index: 1,603 ms (flush only). Decrypt-on-unlock: **370 ms** (≤ 300; AEAD 162 + parse 85 ≈ 247 floor).
- Serialized index: 10,587,499 hex chars (~10.6 MB) for 5,000 entries, AES-GCM.
- Recall@10 = 1.0, precision@10 = 1.0 on the 200-query labeled set.
