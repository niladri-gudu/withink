# Withink — Data Architecture Refactor Report (D2–D5)

Date: 2026-12-11 · Branch `dev` · HEAD `b37b7a3` (unchanged)
Design: `DATA_ARCHITECTURE_DESIGN.md` · Ledger: `WITHINK_FINAL_TRANSFORMATION_LEDGER.md`

Status vocabulary: **VERIFIED** · **COMPLETED WITH PARTIAL VERIFICATION** ·
**DEFERRED WITH EVIDENCE** · **OBSOLETE**.

---

## 1. Executive summary

This session consolidated the journal data architecture around **one shared
record contract**, without changing encryption, the sync wire contract, or the
server's data model.

- The record-level rules that must be identical on web and native — the
  encrypted metadata row, document validation, the timeline decode, the date
  purge set, and the server-facing ciphertext fields — now live once in
  `@withink/core`.
- The web engine and the native engine both consume those rules. Their
  platform-specific orchestration remains isolated (IndexedDB atomic
  transaction/conflict store vs. SQLite sequential writes), because forcing
  those into one abstraction would hide real durability differences.
- Two genuine parity defects were found and fixed: the native client could
  persist an empty `{}` document, and it swallowed content-field decryption
  failures and wrote a partial/blank document. It now refuses both, exactly
  like the web client.
- The native Memory Instrument's derived index row is no longer fed to the
  journal timeline decoder.
- The linear search fallback was assessed and **retained with evidence**:
  it is live for legacy accounts and is legitimate resilience.

No server repository, encryption format, KDF parameter, or wire schema was
changed. No commit, push, deploy, or production database operation was
performed.

### Status summary

| Item | Status |
| --- | --- |
| Shared record contract (`document.ts`, `local-journal.ts`) | **VERIFIED** |
| Web engine migration | **VERIFIED** |
| Native engine migration + empty-document/strict-ingest parity | **VERIFIED** |
| Native memory-index/timeline isolation | **VERIFIED** |
| Linear search fallback (D4) | **VERIFIED — retained with evidence** |
| Merge pull/push execution loops (D5) | **DEFERRED WITH EVIDENCE** |
| Native cold-open corrupt-row distinction | **DEFERRED WITH EVIDENCE** (pre-existing screen/load gap, unchanged) |
| “Collapse `entry-repository` into one corpus module” premise | **OBSOLETE** — it is already the single Mongo owner; nothing to collapse |
| Full Playwright run | **VERIFIED — 65 passed / 0 failed / 1 skipped** |

## 2. Original architecture

Traced from the call graph, not filenames (full map in
`DATA_ARCHITECTURE_DESIGN.md` §2–§11):

- Server: `entry-actions` / `EntrySyncService` → `JournalService` →
  `EntryRepository` → Mongo. `EntryRepository` was already the single Mongo
  boundary and already owned optimistic concurrency (`rev`), tombstones,
  deletion logging, and version-keyed Redis caches.
- Web client: `use-auto-save` → `diaryCacheService.persistLocalEntryDurably`
  (one IndexedDB transaction) → `journalSyncService`; pull/push/conflicts in
  `diary-cache-service.ts` over `diary-cache-db.ts`.
- Native client: `entry-editor` → `createDiaryCache().saveEntryLocally` →
  `flushQueue` / `pullFromServer` over `LocalStore` (SQLite) + `DiaryApi`.
- Shared: `@withink/core` already owned wire types, `planSyncPull`, timeline
  ranking, and the `LocalStore` contract — but **not** the record shapes the
  two engines each re-implemented.

## 3. Final architecture

```
@withink/core
  sync.ts / sync-engine.ts      wire types + pull/prune/fetch decision
  timeline.ts                   metadata shape + ranking + filters
  storage.ts                    LocalStore contract
  document.ts          NEW      canonical ProseMirror validation/normalisation
  local-journal.ts     NEW      metadata row, timeline decode, server-field
                                encryption, four-store date purge, versions
        ▲                                   ▲
        │                                   │
web diary-cache-service                mobile diary-cache-core
  (IndexedDB atomicity, conflicts,      (SQLite sequential writes, typed
   fingerprint, terminal states)         conflict reports)
        ▲                                   ▲
  diary-cache-db.ts (LocalStore)       sqlite-store.ts / memory-store.ts
```

Ownership is unchanged at the boundaries and explicit inside them:
`EntryRepository` = cloud truth; each platform adapter = local persistence;
`LocalStore`/`Cipher`/`DiaryApi` = injected platform seams; `@withink/core` =
rules both platforms must agree on.

## 4. Read-path changes

| Read | Before | After |
| --- | --- | --- |
| Local timeline (web) | decrypt every metadata row, cast, sort | `decryptLocalTimeline` from core: decrypt, **validate shape**, skip reserved/corrupt rows, sort |
| Local timeline (native) | decrypt every `getAllMetadata` row, cast, sort | same shared decode; skips the Memory Instrument row before decrypt |
| Editor day | `readLocalDocument` (unchanged) | unchanged; still distinguishes missing vs. corrupt |
| Search | Memory Instrument primary, `rankLocalTimeline` fallback | unchanged (assessed in Phase F) |

No server read path changed.

## 5. Write-path changes

| Write | Before | After |
| --- | --- | --- |
| Metadata row (web/native) | two hand-built copies of `CachedEntryMetadata` | one `buildCachedMetadata` in core |
| Metadata version | duplicated literal `3` | `LOCAL_METADATA_VERSION` in core |
| Native document payload | `contentJson` stored as given (could be `{}`) | `normalizeEditorDocument` → canonical empty document, matching web |
| Server push fields (web flush/conflict, native flush) | three copies of “encrypt four fields + stringify JSON” | one `encryptServerFields` in core |
| Server write | unchanged (`EntryRepository.saveEntry`, `rev`, tombstones) | unchanged |

## 6. Deletion-path changes

| Deletion | Before | After |
| --- | --- | --- |
| Local four-store purge (web delete/prune, native delete/prune) | duplicated `Promise.all` in four places | one `purgeLocalEntry` in core |
| Web conflict snapshot | deleted by the web engine | still deleted by the web engine (platform-only) |
| In-memory timeline / memory bus notify | web-only | unchanged |
| Server tombstone + deletion log | unchanged | unchanged |

Deletion durability is unchanged: server tombstone first, local purge after a
successful delete; pull prune still re-checks the pending queue and fails
closed.

## 7. Cache ownership

- Server: `EntryRepository` remains the only owner of Redis keys and
  `revalidateTag`.
- Web local: `diary-cache-db` owns IndexedDB stores and account scoping; the
  service owns the in-memory timeline.
- Native local: `LocalStore` owns SQLite records; the engine owns the
  single-flight sync.
- Shared: core owns the plaintext sync-index **shape** and the purge set, not
  the storage.

## 8. Encryption boundaries

Unchanged by construction:

- AES-256-GCM, `ivHex:ciphertextHex`, same KDF/iterations/derivation.
- Server still refuses plaintext content for zero-knowledge accounts
  (`isEncryptedOrEmpty`) and persists ciphertext only.
- Local stores still hold ciphertext for metadata/document/queue; the memory
  index is still encrypted with the shared engine.
- The only encryption-related consolidation is `encryptServerFields`, which
  produces the **same** four ciphertext fields with fresh IVs; it moves the
  code, not the format.

## 9. Sync architecture

Unchanged: `planSyncPull` was already shared and remains the single pull
decision. Push remains web-first/queue-authoritative with compare-and-delete,
`baseRev` optimistic concurrency, terminal-vs-transient classification (web),
and typed conflict reports (native). The execution loops remain platform
adapters (see §16).

## 10. Conflict handling

Unchanged semantics. Web: encrypted queue retained, server ciphertext
snapshot stored, preview and explicit `local`/`remote`/restore resolution.
Native: encrypted queue retained, typed `SyncConflictReport`, explicit
resolution in the editor. No new conflict path and no last-write-wins change.

## 11. Web/mobile parity

| Behavior | Web | Native | Status |
| --- | --- | --- | --- |
| Metadata row shape | `buildCachedMetadata` | same function | VERIFIED (shared unit tests) |
| Empty `{}` document | canonicalised | **now canonicalised** (was not) | VERIFIED (mobile test) |
| Corrupt content field on pull | fails ingest, preserves local | **now fails ingest, preserves local** (was swallowed) | VERIFIED (mobile test) |
| Timeline shape validation | shared decode | shared decode | VERIFIED |
| Date purge set | shared purge | shared purge | VERIFIED |
| Server field representation | shared encrypt | shared encrypt | VERIFIED |
| Pull decision | shared plan | shared plan | VERIFIED |
| Atomic local write | one IDB transaction | sequential (document, metadata, queue last) | platform difference, documented |
| Conflict UI | preview/resolve | typed report/resolution | platform difference, pre-existing |
| Memory index storage | dedicated IDB store | reserved metadata key | platform difference; decoder now skips it |

Parity was proven against the same shared functions and adapter tests, not by
package import alone.

## 12. Memory Instrument integration

- Saves/deletes still notify the index through `memory-index-bus` (web); the
  native instrument still binds to the unlock key and is released on
  lock/sign-out.
- The native index blob lives under the reserved key `memory_index` in the
  metadata store. `decryptLocalTimeline` now skips that key, so the timeline
  never attempts to decrypt it. Storage format and encryption are unchanged;
  existing blobs remain valid.
- Evidence, ranking, deletion propagation, and lock/disposal guarantees are
  untouched.

## 13. Code removed and added

| File | Before | After | Change |
| --- | --- | --- | --- |
| `packages/core/src/document.ts` | — | 86 | **new** (moved from web) |
| `packages/core/src/local-journal.ts` | — | 183 | **new** |
| `packages/core/src/document.test.ts` | — | 48 | **new** |
| `packages/core/src/local-journal.test.ts` | — | 186 | **new** |
| `apps/app/.../services/editor-document.ts` | 85 | 17 | re-export; implementation moved to core |
| `apps/app/.../services/diary-cache-service.ts` | 1,351 | 1,341 | uses shared builder/decode/purge/encrypt |
| `apps/mobile/src/lib/diary-cache-core.ts` | 619 | 639 | shared rules + strict ingest (+parity) |
| `apps/mobile/src/lib/memory-index-core.ts` | 82 | 86 | shared reserved key |
| `apps/mobile/src/lib/diary-cache.test.ts` | 361 | 407 | +3 tests, canonical-document assertion |
| `packages/core/src/index.ts`, `package.json` | — | — | new subpath exports (`document`, `local-journal`) |

Net non-test source: **+~200 lines** (a new shared module with its doc
comments) while removing three duplicated implementations. The goal was not a
line quota; the shared contract adds lines once and removes divergent copies.

## 14. Tests added

- `packages/core/src/document.test.ts` — 5 tests: canonical empty document,
  empty detection, ProseMirror detection, normalize-not-blank, parse status.
- `packages/core/src/local-journal.test.ts` — 9 tests: metadata row shape,
  coercion, metadata validation, timeline decrypt/sort/skip (reserved key,
  unreadable row, non-metadata row), server-field encryption, four-store purge.
- `apps/mobile/src/lib/diary-cache.test.ts` — 3 tests: memory-index row is
  excluded from the timeline; an undecodable metadata row drops its sync-index
  row (so the pull re-fetches); a corrupt document field fails ingestion and
  writes nothing. The existing queue expectation was updated to the canonical
  document.
- Existing web suites (646) and native suite (73) continue to pass; the web
  `diary-cache-service` tests cover the migrated builder/decode/purge paths.

## 15. Complete verification results

Baseline before changes: app **646/646**, core **91/91**, mobile **73/73**,
HEAD `b37b7a3`, branch `dev`.

| Command | Result |
| --- | --- |
| `@withink/core` `tsc --noEmit` | exit 0 |
| `@withink/mobile` `tsc --noEmit` | exit 0 |
| `@withink/app` `tsc --noEmit` | exit 0 |
| `@withink/core` `eslint .` | 0 errors |
| `@withink/mobile` `eslint .` | 0 errors |
| `@withink/app` eslint (changed files) | 0 errors |
| `@withink/core` `vitest run` | **105/105** (12 files; +14) |
| `@withink/mobile` `vitest run` | **76/76** (10 files; +3) |
| `@withink/app` `vitest run` | **646/646** (89 files) |
| `@withink/app` `pnpm build` | exit 0; `/memory` present |
| `@withink/app` `playwright test` (full) | **65 passed / 0 failed / 1 skipped** (51.2 m); see §18 |

App-wide `eslint .` still reports **one pre-existing error** in the untracked
D1 test file `apps/app/e2e/recovery/corrupted-entry.spec.ts:100`
(`consistent-type-imports`). It is unrelated to this session and was not
modified; all files changed here are lint-clean. Recorded, not hidden.

## 16. Remaining limitations

1. **Pull/push execution loops remain per-platform (D-5/D-6).** Deliberate:
   the web loop owns an atomic IDB transaction, a conflict snapshot store,
   fingerprint fast-path, terminal rejection classification, and an oversized
   preflight; the native loop owns SQLite sequencing and typed conflict
   reports. The shared *decision* (`planSyncPull`), *records*, *validation*,
   *purge set*, and *wire encryption* are now single-owner. Merging the loops
   would either strip web guarantees or simulate transactions the native store
   does not provide.
2. **Native local write is not atomic across stores.** It writes document,
   metadata, then the queue item last (the queue is the “not synced” marker).
   SQLite here is a key/value table without a multi-store transaction wrapper.
   Pre-existing; documented, not changed.
3. **Native Memory screen is still not device-run** (pre-existing).
4. `entry-repository.ts` was already the single Mongo owner; no change was
   needed (D2's “collapse into one corpus module” premise did not match the
   actual layering).
5. Legacy plaintext search still ranks a server page client-side; that is why
   `rankLocalTimeline` remains.
6. Native cold-open still cannot distinguish “the server row is corrupt” from
   “this day has no entry”: `fetchEntryIfMissing` returns `null` for both, so
   the screen shows a blank editor. Strict ingest now prevents persisting a
   partial copy, but the typed `fetch_error` distinction the web resolver has
   is not yet ported to the screen. Pre-existing; recorded for a future pass.

## 17. Production readiness

**No production guarantee was weakened.** Encryption format/KDF, sync wire
schema, optimistic concurrency, tombstones, account scoping, and the Memory
Instrument's lock/disposal rules are unchanged. The two behavior changes are
integrity improvements (native canonical empty document; native strict ingest).

The data layer is **READY for the consolidated rules**; the product remains
**CONDITIONAL/NOT READY as a whole** for the pre-existing reasons recorded in
`WITHINK_FINAL_TRANSFORMATION_REPORT.md` (native screen not device-run, 25k
search p95, residual editor items). No deployment is implied.

## 18. Exact Git and working-tree state

- Branch **`dev`**; HEAD **`b37b7a3`**; **no commits, push, deploy, or
  production database operation**.
- Working tree: **461 changed paths** (454 at session start). This session
  added the 4 core source/test files and 2 architecture docs, and modified the
  files listed in §13; every pre-existing change is untouched.
- All pre-existing user changes are preserved. No reset/clean/stash was used.
- Files changed in this session: the nine source/test files in §13 plus
  `internal-docs/DATA_ARCHITECTURE_DESIGN.md`, this report,
  `WITHINK_FINAL_TRANSFORMATION_LEDGER.md`, and `PROJECT_STATE.md`.

### Full Playwright run log

**Run 1 (final code): 64 passed / 1 failed / 1 skipped (55.1 m).** The failure
was `e2e/recovery/recovery-metadata.spec.ts:190` (“missing recovery ciphertext
disables recovery without touching entries”): the title asserted correctly but
the editor body was empty.

Triage, with database evidence (isolated E2E Mongo): the seeded server row had
`rev: 1`, `wordCount: 0`, a correct title tuple and content fields that decrypt
to the canonical empty document. The row was therefore created by an **earlier
title-only push**; the body typed afterwards was still local when the test
closed the context. The test's seed used `writeEntry` + `waitForSaved` +
`waitForCloudSynced`, which can be satisfied by that earlier push. This is the
same race D1 fixed in the sibling `new-device-recovery` and
`legacy-recovery-migration` specs with `writeEntryAndAwaitCloud`; this spec was
not updated then.

The spec was changed **test-only**: the seed now calls
`writeEntryAndAwaitCloud`, which waits for the server `updatedAt` after the last
keystroke. No assertion was removed or weakened, and no product code was
touched for it. Isolated rerun: **2 passed (3.5 m)**.

**Run 2 (final code + test-only seed fix): 65 passed / 0 failed / 1 skipped
(51.2 m), exit 0.** The skip is the pre-existing conditional backup fixture
(D1 baseline had the same 65/0/1). The only test change in this session is the
`writeEntryAndAwaitCloud` seed in `recovery-metadata.spec.ts`; every assertion
in that spec is unchanged.

