# Withink — Journal Data Architecture (D2–D5)

Status: living document · Branch `dev` · HEAD `b37b7a3`
Companion: `DATA_ARCHITECTURE_REFACTOR_REPORT.md`, `WITHINK_FINAL_TRANSFORMATION_LEDGER.md`

This document reconstructs the journal data architecture **from the actual call
graph**, names the single owner of each operation, records the duplicated
responsibilities, and defines the target boundaries used by the D2–D5
consolidation. Package/file names below are the real ones.

---

## 1. Layers

```
  UI (web RSC/hooks, Expo screens)
        │  actions / api-client
        ▼
  Transport ───────────────────────────────────────────────────────┐
   web: features/journal/actions/entry-actions.ts (Server Actions) │
   mobile: packages/api-client over /api/sync/*                     │
        │                                                          │
        ▼                                                          │
  Server domain                                                    │
   JournalService             (date, plan window, ZK guard, log)     │
   EntrySyncService           (HTTP wire mapping + push validation)─┘
   EntryRepository            (the ONLY Mongo boundary; rev/tombstone/cache)
        │
        ▼
  MongoDB  (userId,date unique; rev; deletedAt; encrypted blobs)

  Client local-first layer
   shared domain  : @withink/core  (types, sync planning, timeline, storage contract)
   web adapter    : lib/diary-cache-db.ts (IndexedDB) + services/diary-cache-service.ts
   mobile adapter : lib/sqlite-store.ts (LocalStore) + lib/diary-cache-core.ts
   orchestrators  : journal-sync-service.ts (web) / diaryCache.sync (mobile)
```

Facts established by tracing callers:

- **Mongo is the cloud source of truth.** `EntryRepository` is the only module
  that issues Mongo queries for entries. Every server path
  (`entry-actions` → `JournalService`; `/api/sync` → `EntrySyncService` →
  `JournalService`) funnels into it.
- **The local encrypted store is the client source of truth while a date is
  pending.** Both clients write locally first, then push.
- **The server never decrypts journal content.** Content fields are opaque
  ciphertext; the server only checks `isEncryptedOrEmpty` for zero-knowledge
  accounts and stores the strings.

---

## 2. Module responsibilities (as implemented)

| Module | Owns | Delegates | Called by | Domain vs platform | Overlap |
| --- | --- | --- | --- | --- | --- |
| `repositories/entry-model.ts` | Schema, indexes, `rev`, `deletedAt` | — | repository helpers/tests | server persistence | — |
| `repositories/entry-repository.ts` | Mongo reads/writes, optimistic concurrency, tombstones, Redis version-keyed cache, `revalidateTag` | — | `JournalService` | server persistence + concurrency | — |
| `repositories/entry-conflict.ts` | Typed conflict (`conflict`/`deleted` + serverRev) | — | repository, services, actions | server domain | — |
| `services/journal-service.ts` | Date validation, plan backfill window, ZK payload normalization, delete/restore log | `EntryRepository` | actions, `EntrySyncService` | server domain | — |
| `services/entry-sync-service.ts` | HTTP sync contract; batch push validation; ZK guard | `JournalService`, repositories | `/api/sync` routes | server domain/wire | duplicates action rules (deliberate: two transports) |
| `actions/entry-actions.ts` | Web auth, zod, entitlements, filing resolution, error classification | `JournalService` | web hooks/UI | web transport | same rules as `EntrySyncService` |
| `lib/diary-cache-db.ts` | IndexedDB stores, account scoping, typed read failures, atomic local entry write, conflict store, memory blob | — | `diary-cache-service`, profile, sign-out, memory adapter | web persistence | — |
| `lib/local-store.ts` | `LocalStore` over IndexedDB | `diary-cache-db` | `journal-sync-service` only | web persistence adapter | thin, under-used |
| `services/diary-cache-service.ts` | Web local journal engine: durable write, strict ingest, pull planning/fingerprint, push/flush, conflicts, in-memory timeline, memory-bus notify | `diary-cache-db`, server actions, core | hooks, UI, memory/search | web orchestration | **overlaps mobile engine** |
| `services/journal-sync-service.ts` | Web background push/pull single-flight + status | `diary-cache-service` | provider/hooks | web orchestration | — |
| `services/editor-load*.ts` | Editor display resolution + wired port | `diary-cache-service`, actions | editor hooks | web domain (pure) + adapter | — |
| `lib/memory-index-bus.ts` | Decoupled save/delete/release notifications | — | cache service, encryption provider, memory adapter | web seam | — |
| `lib/sqlite-store.ts` | `LocalStore` over SQLite (or memory on web/tests) | driver | mobile engine | mobile persistence | — |
| `lib/diary-cache-core.ts` | Mobile local journal engine: local save, pull plan, push/flush, ingest, sync, delete | `LocalStore`, `Cipher`, `DiaryApi` | mobile screens/provider | mobile orchestration | **overlaps web engine** |
| `lib/memory-index-core.ts` | Memory engine wiring over `LocalStore` | `@withink/core/memory` | mobile provider/screen | mobile persistence | store key collides with timeline rows |
| `packages/core/src/sync-engine.ts` | Pull/prune/fetch decision + fingerprint | — | both engines | shared domain | — |
| `packages/core/src/timeline.ts` | `CachedEntryMetadata`, search text, ranking, filters | — | both engines, search | shared domain | — |
| `packages/core/src/storage.ts` | `LocalStore` contract | — | both adapters | shared domain | — |
| `packages/core/src/sync.ts` | Wire types | — | all | shared domain | — |
| `packages/core/src/memory/*` | Index engine, evidence, ranking, persistence format | — | both adapters | shared domain | — |

---

## 3. Read paths

| Read | Owner | Path |
| --- | --- | --- |
| Editor day | `editor-load.loadEditorContent` (pure) | local encrypted document → server props → `getEntryAction` (cold device) → strict decrypt; error ≠ empty |
| Timeline / calendar | `diaryCacheService.getLocalCacheTimelineWithStatus` (web), `diaryCache.getLocalTimeline` (mobile) | decrypt metadata rows → sort desc |
| Timeline via server (legacy) | `entry-actions.getEntriesListAction` → `JournalService` → `EntryRepository.getEntriesPage` | Mongo regex/projection/page |
| Search (ZK) | `searchMemoryEntries` → `MemoryInstrument.search` | encrypted on-device index; linear `rankLocalTimeline` fallback |
| Search (legacy) | `getEntriesListAction` page + `buildLocalSearchResults` | server page ranked in memory |
| Flashbacks | `flashback-view-local` / mobile screen | local document + timeline |
| Sync manifest / bulk pull | `getEntrySyncListAction` / `getEntriesBulkAction`; mobile `/api/sync/manifest|pull` | `EntryRepository.getSyncList` / `getEntriesByIds` |

## 4. Write paths

| Write | Owner | Path |
| --- | --- | --- |
| Web autosave (ZK) | `use-auto-save.persist` | `diaryCacheService.persistLocalEntryDurably` → one IndexedDB transaction (metadata + document + queue + index) → `journalSyncService.requestPush` |
| Web autosave (legacy) | `use-auto-save.persist` | `saveEntryAction` directly |
| Web push | `flushOfflineSyncQueue` | decrypt queue → re-encrypt fields → `saveEntryAction` with `baseRev` → compare-and-delete → stamp metadata |
| Mobile autosave | `entry-editor` → `diaryCache.saveEntryLocally` | document → metadata → queue (sequential) → `flushQueue` |
| Mobile push | `diaryCache.flushQueue` | same contract over `@withink/api-client` |
| Server write | `EntryRepository.saveEntry` | atomic filters on `rev`; tombstone-aware; upsert; version bump + cache write |
| Remote ingest (pull) | web `ingestServerEntry` (strict); mobile `ingestEntry` | decrypt fields → re-check queue → write document + metadata + index |
| Notebook filing | `EntryRepository.setEntryNotebook` / mobile move API | explicit action only; autosave never re-files |

## 5. Deletion paths

| Deletion | Owner | Semantics |
| --- | --- | --- |
| Server | `EntryRepository.deleteEntry` | tombstone (`deletedAt`), content cleared, `rev++`; idempotent; `recordEntryDeletion` log |
| Web local | `diaryCacheService.deleteLocalMetadata` | purge metadata, document, queue, index, conflict + timeline cache + memory notify |
| Web pull prune | `runPull` | server tombstone or missing-beyond-grace; re-checks queue first (fail closed) |
| Mobile local | `diaryCache.deleteEntry` / `deleteLocalEntry` | server delete then purge; pull prune re-checks queue |
| Tombstone retention | `EntryRepository.purgeTombstones` | maintenance window |
| Restore | `saveEntry({restore:true})` | explicit only; audited by `recordEntryRestore` |

## 6. Encryption / decryption boundaries

- All content encryption/decryption is client-side (`crypto-client` web,
  `crypto.ts` mobile). Format is AES-256-GCM `ivHex:ciphertextHex`; KDF is
  shared (`@withink/core/kdf`, `packages/core/src/encoding.ts`).
- The server persists ciphertext only and rejects plaintext for ZK accounts.
- Local stores persist ciphertext only (metadata, document, queue, memory
  blob). The sync index is plaintext **non-secret** metadata
  (`date`, `updatedAt`, `v`, `rev`).
- In-memory decrypted timeline is keyed by the `CryptoKey` and cleared on lock.

## 7. Sync flow

```
push:  queue (encrypted) ─decrypt→ fields ─encrypt(server form)→ saveEntry(baseRev)
                            ↑ conflict/deleted → keep queued, record conflict
pull:  manifest (dates+updatedAt+rev+deleted)
        + local plaintext index + pending queue
        → @withink/core planSyncPull
        → prune (tombstone or missing>grace, never pending)
        → bulk fetch ≤50 → strict ingest (never pending)
        → fingerprint fast-path
```

`planSyncPull` and the wire types live in `@withink/core`; both clients consume
them, so the *decision* is already single-owner. The *execution* is duplicated
(web/mobile engines).

## 8. Cache invalidation

- Server: per-user version key (`entries:<id>:version`) bumped on every write;
  entry/page/stats/dates/sync-list keys embed it; `insights:<id>` tag
  revalidated.
- Web local: in-memory timeline updated surgically (upsert/remove), cleared on
  lock; sync fingerprint invalidated on lock/rebuild.
- Mobile local: no in-memory timeline cache; every read decrypts; single-flight
  sync.

## 9. Account isolation

- Server: every query filters `userId`.
- Web IndexedDB: every record key is prefixed with the active account id
  (persisted cross-chunk in localStorage); `clearCurrentAccount` purges one
  scope; other accounts survive.
- Mobile SQLite: one device database per app install; sign-out clears the
  store; the diary provider releases the memory instrument on lock/sign-out and
  binds it to the unlock key object.
- Encryption: a foreign master key cannot decrypt the stored blobs.

## 10. Offline behavior

- Local write completes before any network call; the queue item is the
  "not on the cloud yet" marker.
- Pull is skipped while `navigator.onLine === false` (web) and retried on
  `online`/visibility/interval; mobile exposes explicit sync + provider sync.
- Fail-closed reads: an unreadable queue/index is "unknown", never "empty".
- Terminal (non-retryable) rejections stay queued but stop claiming sync.

## 11. Memory Instrument integration

- Engine and persistence format: `@withink/core/memory`.
- Web: `features/search/services/memory-search.ts`; blob in IndexedDB
  `memory_index` store; save/delete notified via `memory-index-bus`; released on
  lock.
- Mobile: `lib/memory-index-core.ts`; blob currently written through
  `LocalStore.putMetadata("memory_index")`; released by the diary provider.
- Corpus is the already-decrypted local timeline; no new egress; index is
  additive and rebuildable.

## 12. Duplicated responsibilities (the D2–D5 target)

| # | Duplication | Where | Risk |
| --- | --- | --- | --- |
| D-1 | Metadata record construction (`CachedEntryMetadata`, snippet, searchText, `METADATA_VERSION=3`) | web `saveLocalMetadata` / `persistLocalEntryDurably`; mobile `saveLocalMetadata` | schema drift between platforms |
| D-2 | Timeline decrypt + sort + skip corrupt | web `getLocalCacheTimelineWithStatus`; mobile `getLocalTimeline` | one platform accepts a row the other would reject |
| D-3 | Local purge of a date (metadata+document+queue+index) | web `deleteLocalMetadata` and prune; mobile `deleteLocalEntry` and prune | a new store added on one platform and forgotten on the other |
| D-4 | ProseMirror document validation/normalization | web-only `editor-document.ts`; mobile has none | **mobile can persist `{}` / corrupt docs** |
| D-5 | Pull execution (plan → prune → bulk → ingest) | web `runPull`; mobile `pullFromServer` | behavior drift |
| D-6 | Push execution (queue decrypt/re-encrypt/compare-and-delete) | web `flushOfflineSyncQueue`; mobile `flushQueue` | behavior drift |
| D-7 | Local metadata version constant | both engines | sync re-fetch mismatch |
| D-8 | Memory index storage location | web dedicated store; mobile `metadata` row | mobile timeline decrypts the index blob and logs a failure on every load |
| D-9 | Kernel helper `getLocalTimeline` shape assumptions | both | corrupt/foreign row can break sort |
| D-10 | Server-facing field re-encryption (four independent fields + `JSON.stringify(contentJson)`) | web `flushOfflineSyncQueue` + `resolveConflict`; mobile `flushQueue` | wire representation drifts between platforms |

D-5 and D-6 are *platform orchestrations* with genuinely different capabilities
(web: atomic IDB transaction, conflict store + preview/resolve, fingerprint,
terminal classification, oversized preflight; mobile: SQLite sequential writes,
typed conflict reports). Forcing them into one abstraction would hide those
differences, so the target keeps them as adapters but moves every **pure
decision or record shape** they share into `@withink/core`.

---

## 13. Target architecture

**Shared domain — `@withink/core` (no DOM, React, Next, Mongoose):**

- `sync.ts`, `sync-engine.ts` — wire types + pull/prune/fetch planning (already
  shared).
- `timeline.ts` — metadata shape, search text, ranking (already shared).
- `storage.ts` — `LocalStore` contract (already shared).
- **new `local-journal.ts`** — the single home for the record-level rules both
  platforms must agree on:
  - `LOCAL_METADATA_VERSION`
  - `buildCachedMetadata(input)` — canonical metadata row (snippet, searchText,
    version, revision inheritance).
  - `isCachedEntryMetadata(value)` / `decryptLocalTimeline(records, cipher, key)`
    — decrypt, validate, skip undecryptable/reserved rows, sort desc.
  - `encryptServerFields(input, cipher, key)` — the exact server wire
    representation (four independent ciphertext fields, document JSON
    stringified).
  - `purgeLocalEntry(store, date)` — the four-store date purge.
- **new `document.ts`** — canonical ProseMirror helpers
  (`EMPTY_EDITOR_DOCUMENT`, `emptyEditorDocument`, `isEmptyDocumentPayload`,
  `isProseMirrorDocument`, `normalizeEditorDocument`, `parseEditorDocument`).
  Web's `editor-document.ts` becomes a re-export so its imports are unchanged.

**Platform persistence / adaptation (unchanged ownership):**

- Web: `diary-cache-db.ts` (IndexedDB, scoping, atomicity, conflicts, memory
  blob) and `diary-cache-service.ts` (web orchestration: durable atomic write,
  strict ingest, fingerprint, terminal classification, conflicts).
- Mobile: `sqlite-store.ts` (SQLite `LocalStore`) and `diary-cache-core.ts`
  (mobile orchestration over injected `LocalStore`/`Cipher`/`DiaryApi`).

**Why this boundary:** every value that must be byte-identical between
platforms (metadata row, document validity, purge set, pull decision) has one
implementation in core. Every value that legitimately differs (storage engine,
transactionality, conflict UI, transport) stays in the adapter.

**Out of scope by mandate:** encryption format/KDF, sync wire contract, server
repository layout, editor lifecycle (D1).

---

## 14. Consolidation sequence used

1. Document helpers → core (`document.ts`), web re-exports, mobile adopts.
2. Metadata row builder + version → core (`local-journal.ts`), both engines.
3. Timeline decrypt/validate/sort → core, both engines.
4. Local purge set → core, both engines.
5. Mobile ingest parity (strict decrypt, document validation).
6. Mobile memory-index key isolation from the timeline.
7. Tests for each step (unit + adapter-level equivalence).
8. Full verification + report.

Each step is additive then migrated; no old path is deleted until its consumers
move and tests agree.

---

## 15. Linear search fallback assessment (Phase F)

**Decision: RETAIN, with evidence.**

`rankLocalTimeline` (`packages/core/src/timeline.ts`) is consumed by:

1. `apps/app/src/features/search/lib/search-results.ts` → `buildLocalSearchResults`,
   which is called from `use-global-search.ts` in **two** places:
   - the legacy (non-client-encrypted) cohort, where the server returns one
     page and the client ranks it in memory;
   - the zero-knowledge cohort's **catch** branch, when the Memory Instrument
     cannot be built.
2. `packages/core/src/memory/memory-bench.test.ts` (benchmark baseline only).

The fallback is **not** the only path for any normal zero-knowledge scenario:
the Memory Instrument is primary. It covers genuine failure states while the
local database is still readable (index-store read failure, OOM, a key/format
mismatch), so removing it would turn a derivable result into "no matches".
It is also the **only** ranker for legacy accounts' server-searched results;
removing it would change (or break) legacy search ordering. Empty, locked and
unencrypted states are handled before it is reached; a corrupt index is rebuilt
from the corpus by `MemoryInstrument.ready()`; mobile archive search uses
`filterLocalTimeline`, not this ranker. Removing it would delete resilience and
a live feature path to save lines. Retained.

