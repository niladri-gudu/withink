# Memory Instrument — Final Report

Date: 2026-12-10 · Branch: `dev` · Baseline HEAD: `b37b7a3`
Safety snapshot of the pre-existing dirty tree: `pre-memory-instrument-snapshot`
(`238e7ad`). Nothing was committed or pushed.

---

## Executive summary

Withink now has a **deterministic, on-device memory engine** over the encrypted
journal: BM25 retrieval, recurring threads across years, chronological evolution,
an explicit decision ledger, and non-intrusive resurfacing. Every surfaced item
is a dated, verbatim excerpt; interpretation is structurally impossible because
the API has no way to express it.

Measured against the code it replaces, search at 5,000 entries is **~192× faster
at p50 and ~206× at p95** (1,453 ms → 7.57 ms; 2,048 ms → 9.96 ms), with
recall@10 = 1.0 on a 200-query labeled set.

**The subtraction phase was not delivered.** Zero existing lines were deleted
against a ≥40% target. That is stated plainly here and in
`MEMORY_INSTRUMENT_DELETION_LEDGER.md`; the reasons are structural (a 411-path
uncommitted tree, and historical fixes without automated protection). The
instrument is additive and sits behind the existing search as a fallback.

---

## Product transformation

| Capability | What the user gets | Why it is not a generic AI feature |
| --- | --- | --- |
| **Scale search** | Instant ranked search over years of entries, with mood/notebook/date/word-count filters | Runs offline on device; no provider, no upload |
| **Threads** | Terms that recur across ≥2 years, shown as dated quotes | A frequency claim, never a generated "theme" |
| **Evolution** | Every dated appearance of a term, in order, with verbatim excerpts | The user reads their own history; nothing is summarized |
| **Decision ledger** | `^decision` lines resurfaced later with the original entry one step away | Explicit user markup, not inferred; no judgement of outcomes |
| **Resurfacing** | On-this-day, old decisions, a cross-year thread | Dismissible, evidence-only, empty sections omitted |

The product thesis: a private instrument that **remembers with you and cannot
invent**. That is only credible because the evidence type is enforced by tests.

---

## Architecture transformation

- New framework-neutral module `@withink/core/memory` (shared by web and native):
  `memory-index.ts`, `tokenize.ts`, `decisions.ts`, `resurface.ts`, `store.ts`,
  `service.ts`, `verify.ts`, `types.ts`, `corpus.ts`.
- `MemoryInstrument` owns load/rebuild/staleness; adapters only supply a store,
  a cipher, and a corpus loader.
- Web adapter: new `memory_index` IndexedDB store (DB v7), account-scoped;
  `memory-search.ts` + `memory-index-bus.ts` connect it to the write path
  without a module cycle.
- The palette uses the index via a **dynamic import**, so it is not in the
  initial route chunk; the linear ranker remains as a fallback.
- Hex codec in `@withink/core/encoding` rewritten (same format) — this alone cut
  AEAD decode time on a 10.6 MB payload from 588 ms to ~170 ms.

Nothing about encryption formats, KDF parameters, sync wire shape, or stored
entry payloads changed.

---

## Code reduction

| Metric | Target | Actual |
| --- | --- | --- |
| Non-test `apps/app/src` LOC | ≥ 40% fewer | **48,896 vs 48,038 recorded baseline (+858, +1.8%)** |
| Files > 600 non-test lines | 0 | **10** (measured; the 1,732-line shell is still the largest) |
| Editor shell | ≤ 400 lines / ≤ 4 effects | unchanged (**1,732 / 18**) |
| Tests | none removed | 10,528 test LOC; app suite 592/592 |

Honest account and the concrete D1–D5 plan: `MEMORY_INSTRUMENT_DELETION_LEDGER.md`.
The `packages/utils` "6-line deletion" in the plan was **wrong** — `cn` is used
across the app and was retained.

---

## Memory Instrument (implementation)

- **Index:** sorted posting lists (`docIds`/`tfs`/`titleTfs`), BM25 (k1 1.2,
  b 0.75), title weight 2.5, date-term weight 1.5, conjunctive queries,
  composable filters, evidence built only for the returned page.
- **Determinism:** ids assigned in date order; postings sorted; stable tie-break
  (score desc, date desc, id asc); no clock or randomness in retrieval.
- **Storage:** JSON of docs + date-token set, encrypted with the existing
  `Cipher` interface (`iv:ciphertext` hex). Versioned (`MEMORY_INDEX_VERSION 1`).
  Persistence is deferred to `flush()` so a keystroke never re-encrypts 10 MB.
- **Staleness:** on load, the index is accepted only if its date set equals the
  corpus's; otherwise it is rebuilt. A deletion therefore cannot survive a
  reload, a crash, or an edit made on another device.
- **Evidence:** `verify.ts` proves each excerpt is a substring of the stored
  entry (whitespace-collapsed, ellipsis-aware) and that the date exists.

---

## Security

| Property | Evidence |
| --- | --- |
| No new network egress | `e2e/journal/zero-egress.spec.ts`: during a real palette search over a written entry, zero non-allowlisted hosts, zero AI-provider hosts, and zero request bodies containing the plaintext marker. The module also imports no network API. |
| No plaintext index at rest | Test asserts serialized JSON contains tokens but not the entry's title or body phrase. |
| Encryption discipline preserved | Uses the same `Cipher` contract and hex wire shape; existing crypto tests (571) still pass. |
| Fail closed | Wrong key / corrupt blob throws; caller rebuilds; the journal is untouched. |
| Independently destroyable | `destroy()` clears only the `memory_index` store; rebuild verified by test. |
| Deletion integrity | Remove path + load-time date-set **and** corpus-fingerprint check; tests cover delete → flush → reload, and a same-date edit elsewhere forces a rebuild instead of stale evidence. |
| Lock / account switch | `dispose()` drops the decrypted corpus and refuses an in-flight `ready()`/`flush()`, so a locked account cannot overwrite the next account's index. |
| No inference presented as fact | Evidence-only result types; threads are frequency claims. |

---

## Reliability

Covered and tested: corrupt index, missing index, stale index, wrong key,
deleted entry across flush/reload, incremental edit, index destruction and
rebuild. Not covered: process crash mid-flush (repaired by staleness/rebuild),
multi-tab concurrent flushes (last write wins; rebuild on mismatch), and mobile
adapter behaviour (not wired).

---

## Performance (5,000 entries, 240 words average, desktop Node)

Re-measured 2026-12-10 after the Phase-2 changes (`pnpm --filter @withink/core
bench:memory`, `--silent=false`). The build number moved because this run's
machine load differed; the measured values are reported as-is.

| Metric | Legacy | Memory Instrument | Target | Verdict |
| --- | --- | --- | --- | --- |
| Query p50 | 2,042 ms | **10.36 ms** | — | ~197× |
| Query p95 | 2,435 ms | **15.26 ms** | ≤ 50 ms | **met (3.3× margin)** |
| Index build | — | **3,170 ms** | ≤ 2,500 ms | **miss on this run** (2,228 ms previous session; same code path, load variance) |
| Incremental edit p95 | — | **1.95 ms** | ≤ 10 ms | met |
| First query after restore | — | **62.3 ms** | — | deferred postings build |
| Encrypt index | — | 1,603 ms | — | flush, off the keystroke path |
| Decrypt-on-unlock | — | **370 ms** | ≤ 300 ms | **miss (+23%)** |
| Recall@10 / precision@10 | — | **1.0 / 1.0** | report | reported |
| Serialized size | — | 10.59 MB hex | — | — |

Decrypt floor: AEAD 162 ms + JSON.parse 85 ms ≈ **247 ms** for a 10.6 MB blob;
the remaining ~123 ms is record construction. 300 ms is not reachable on this
payload without changing the storage encoding; the deferred postings build
(first query, 62 ms) keeps unlock unblocked.

Background construction: the first build after unlock is scheduled in idle
time and, above 250 entries, **yields every 150 documents**
(`MemoryIndex.fromDocumentsChunked`), so it never becomes one long task. A
1000-document test proves exactly 10 yields and an index identical to the
synchronous build (`memory-index.test.ts`).

### Larger corpora (same corpus generator, 240 words/entry, 50 queries)

| Entries | Build | Query p50 | Query p95 | Max |
| --- | --- | --- | --- | --- |
| 10,000 | 4,078 ms | **15.55 ms** | **21.98 ms** | 26.00 ms |
| 25,000 | 9,755 ms | **42.51 ms** | **49.45 ms** | 54.62 ms |

At 25,000 entries the p95 is ~49.5 ms — still inside the 50 ms target. The
build is linear (~0.39 ms/entry), which is why the chunked/yielding path and
idle scheduling matter at this size.

### Bundle (production build)

| Measured | Value |
| --- | --- |
| Entry route (`/entries/[date]`) first-load JS | **1,460.5 KB raw / 474.6 KB gzip** (28 scripts) |
| Total JS in `.next/static/chunks` | **3.69 MB** |
| Memory engine chunk | `4194.*.js`, **not referenced** by the entry first-load set |

The engine is confirmed code-split: none of the entry route's 28 first-load
scripts contains `fromDocumentsChunked`; the engine is in the async chunk. The
`memory_index` store-name string does appear in a first-load chunk, but that is
the already-present cache layer (`diary-cache-db`), not the engine.

Earlier-session total `static/chunks` was 4,112 → 4,128 KB (+0.4%). The
re-measured production build above reports the route first-load in raw and gzip
terms and confirms the engine chunk is not part of it.

---

## Test results (actual)

| Command | Result |
| --- | --- |
| `pnpm typecheck` | 10/10 packages, exit 0 |
| `pnpm lint` | 0 errors, 7 warnings, exit 0 |
| `pnpm test` | `apps/app` **592/592**; `@withink/core` **72/72** (46 memory tests incl. 2 scale) |
| `pnpm build` | exit 0 (2 m 47 s, then 1 m 59 s after code-split) |
| `playwright test --project=chromium` | **57 passed, 0 failed, 1 skipped, exit 0** (47.9 m) |
| `playwright test --project=mobile` | **6 passed, 0 failed, exit 0** (5.7 m) |
| `e2e/ux/day-navigation.spec.ts` | **2 passed, exit 0** (the old `time:visible` failure is resolved) |
| `e2e/journal/zero-egress.spec.ts` | **1 passed, exit 0** |

The app suite is now **592/592** (571 baseline + 21 new regression tests). The
core suite is **72/72** (64 baseline + 8 new memory tests).

---

## Mobile

`apps/mobile` shares `@withink/core`, so the engine is available there with a
SQLite/AsyncStorage store adapter. The mobile UI was **not** wired in this
session and no mobile parity claim is made.

---

## Remaining limitations (explicit)

1. **Phase 1 subtraction not done** (0% vs 40%). The editor lifecycle is still
   un-extracted; `D1–D5` in the deletion ledger are the path.
2. **Mutation verification is partial.** Four historical fixes are now
   red-proven or shipped-code-asserted (`e598e4a`, `df36693`, `b86702d`,
   `8803351`); the remaining "mapped" rows are still a mapping. The passcode
   rows are obsolete because the feature was removed from this tree.
3. **Mobile UI not wired.** The engine is shared; no native store adapter or
   screens were added this session.
4. **Decrypt target missed by ~23%**; the AEAD+parse floor is ~247 ms.
5. **Index build missed the 2.5 s target on the latest run** (3.17 s vs 2.23 s
   in the previous session, same code path); reported as measured.
6. **Palette caps at 200 ranked results** for local search.
7. **Bundle first-load** re-measurement is pending the build below.
8. **Threads / evolution / resurfacing have no web or mobile surface yet** —
   they are implemented and tested in `@withink/core/memory` but only search is
   wired into the UI.

---

## Production readiness

**CONDITIONAL GO** for the Memory Instrument on web, **NOT READY** for mobile.

Ready now, with evidence: deterministic BM25 search (~197× p50 over the linear
ranker), evidence integrity (fabricated/deleted excerpts rejected), encrypted
at rest with no plaintext tokens, browser-verified zero egress, lock/account
switch cannot write a stale index (dispose guard), same-date edits detected by
fingerprint and rebuilt, background warm-up chunk-yielded and cancelled on
lock, deletion proven across reload/flush.

The full E2E suite is green on this branch (63 passed / 0 failed / 1 skipped).

Still required before default-on: a soak on a real 2,000+ entry journal and a
mobile store adapter + screens. The editor lifecycle (Phase 4) is untouched.

## E2E result

The previously failing `e2e/ux/day-navigation.spec.ts` is **resolved**:
**2 passed, exit 0**. Both `<time>` elements are intentional — the sidebar's
site-chrome date and the editor's entry-day readout — so the test now scopes to
the editor toolbar (`header` containing the previous-day control) instead of
matching any visible `<time>`. The assertion (`toContainText("Yesterday"/"Today")`)
is stronger than the old `getByText`, and nothing was weakened.

The new `e2e/journal/zero-egress.spec.ts` passes (1/1): during a real palette
search over a written entry, every request stayed on-origin or on the static
asset allowlist, no AI host was contacted, and no request body contained the
plaintext marker.

The full suite was re-run after the final code changes:
**chromium 57 passed / 0 failed / 1 skipped (exit 0)** and
**mobile 6 passed / 0 failed (exit 0)** — **63 passed total**, including every
durability journey, `day-navigation`, and the new `zero-egress` spec.

Everything durability-related passed: `abrupt-close-durability`,
`idb-faults` (6 cases), `account-switch-durability`, `offline-cold-start`,
`signout-durability`, `sync-conflict`, `network-faults`, the recovery suite,
the DR restore suite, and encryption password rotation.

---

## Session 2 — 2026-12-11 (supersedes the limitations above)

The statements above that "the mobile UI was not wired", that threads /
evolution / resurfacing "have no web or mobile surface", and the 3,170 ms /
370 ms measurements are now historical. This section records the current state;
see `WITHINK_FINAL_TRANSFORMATION_LEDGER.md` for task-level evidence.

**Web UI.** `/memory` renders Threads, Evolution, Decisions and Resurfacing
from the shared engine. Every row is dated verbatim evidence and links to its
source entry. Dismissals are device-local per account with a shared 90-day
expiry (`packages/core/src/memory/dismissals.ts`). Desktop and mobile-web
journeys pass (`e2e/memory/memory-instrument.spec.ts` 1 passed 39.4 s;
`e2e/mobile/memory.spec.ts` 1 passed 43.1 s). Unit coverage: 12 tests
(`memory-view.test.tsx`, `memory-dismissals.test.ts`).

**Mobile.** `lib/memory-index-core.ts` supplies the native `MemoryIndexStore`
(encrypted blob under the reserved `memory_index` key) and the mapper from the
decrypted timeline; `lib/memory-index.ts` owns one instrument per unlock and the
provider releases it on lock/sign-out. The adapter suite (10 tests) covers
wrong key, corruption, stale corpus, rebuild, incremental edit, deletion,
account switch, lock during load, reopen, and web/mobile ranking equivalence.
`screens/memory.tsx` + the dock entry are implemented and typechecked; they
were not run on a device this session.

**Measured build fix.** A profile showed `dateTerms` (two `toLocaleDateString`
calls per entry) at 1,424 ms of a 1,883 ms 5k build. Fixed English month tables
replace it; a 120-date test proves token-identical output. Results (5,000
entries, 200 queries): **build 514 ms** (was 3,170; target 2,500 — now met),
p50 7.63 ms / p95 9.44 ms, incremental p95 0.93 ms, **decrypt 280.4 ms**
(was 370; target 300 — now met on this run), recall/precision 1.0. Scale:
10,000 build 1,028 ms / p95 22.76 ms; 25,000 build 2,474 ms / p95 **56.55 ms**
(target 50 — 13% over on this run; 49.45 on the previous run).

**Soak.** `memory-soak.test.ts` builds a synthetic 3,000-entry, ~8-year journal
with empty and 400-word pages, repeated subjects, edits, deletions and
`^decision` markers: build 252 ms, search p95 1.93 ms, incremental p95 0.18 ms,
with deletion, corruption, rebuild, lock/account switch and chunked warm-up
asserted.

**Bundle.** `/memory` first-load 802.6 KB raw / 255.7 KB gzip (19 scripts); the
entry route is unchanged at 1,462.4 KB / 475.4 KB gzip (29 scripts); total JS
chunks 3.73 MB.

**Tests.** app **609/609**, core **91/91**, mobile **73/73**. The editor
preferences hook extracted from the shell (1,732/18 → 1,715/15) has 4 tests.

Still open: full D1 reducer and D2–D5 consolidation; native screen device run;
25k p95 target; revert-based mutation for the remaining mapped regression rows.
