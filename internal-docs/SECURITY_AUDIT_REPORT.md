# Withink — Security & Data-Integrity Audit Report

Date: 2026-12-11 · Branch `dev` · HEAD `b37b7a3`
Scope: privacy, client-side encryption, key lifecycle, account isolation,
sync/conflict integrity, deletion/backup/recovery, zero-egress, Memory
Instrument, native lifecycle.
Companion: `SECURITY_ARCHITECTURE.md` (implementation detail).

No commit, push, deploy, or production database operation was performed. All
tests used synthetic accounts and synthetic content.

---

## Executive assessment

The architecture is **fundamentally sound**: journal content is encrypted
client-side with AES-256-GCM under a password-wrapped master key; the server
stores opaque ciphertext for zero-knowledge accounts; every data query is
scoped by the session user id; sync uses optimistic revisions and tombstones;
deletion is write-ahead logged to an independent store; and searching is local.
The guarantees largely hold on inspection and in unit/E2E coverage.

The audit nevertheless found **nine confirmed defects**, two of them capable of
silently destroying user data (`High`). All nine were fixed with regression
tests; none required an encryption-format, KDF, or wire-contract change.

### Findings summary

| ID | Severity | Finding | Status |
| --- | --- | --- | --- |
| F-1 | **High** | Legacy→ZK migration used `safeDecrypt`, which turns a failed server decrypt into `"DECRYPTION_ERROR"`; the client would re-encrypt and overwrite the original ciphertext, destroying the page. | **Fixed** — strict, fail-closed decrypt; migration aborts before writing. |
| F-2 | **High** | Native sign-out cleared the SQLite cache (including the encrypted sync queue) unconditionally, silently discarding offline edits. | **Fixed** — flush-then-refuse guard, mirrored from web; `force` only after account deletion. |
| F-3 | Medium | Account deletion left notebook names, Expo push tokens, Web Push subscriptions, and notification settings behind. | **Fixed** — all four collections purged. |
| F-4 | Medium | Sign-out / full wipe / cache rebuild did not remove the encrypted Memory Instrument index. | **Fixed** — `memory_index` added to the clear sets (account-scoped). |
| F-5 | Medium | A sync flush or pull started for account A could continue writing after a switch to account B (stale async). | **Fixed** — monotonic account-scope epoch; loops abort before cross-boundary writes/pushes. |
| F-6 | Medium | Client error reports sent the full `window.location.href`; the monitoring route logged the URL unscrubbed (query/hash could carry a search term). | **Fixed** — path-only client payload; server reduces URLs to origin+path and scrubs. |
| F-7 | Low | Unlock/recovery failure logged raw error objects, which a future crypto wrapper could use to echo secret material. | **Fixed** — static messages only. |
| F-8 | Low | Server log sanitizer did not redact `verification`, `ciphertext`, `salt`, `recovery`, `title`, `notes`, `passphrase`, `passcode`, `plaintext`. | **Fixed** — keys added. |
| F-9 | Low | Native export ZIP remained in the device cache after sharing. | **Fixed** — deleted in `finally`. |

### Production blockers / unresolved (documented, not code defects)

1. **Native at-rest posture (release verification).** Android `android/` is
   generated (gitignored). Expo's secure-store plugin generates backup rules
   that exclude SecureStore, but the app's **unencrypted-but-field-ciphertext
   SQLite file** may still be included in Auto Backup. Verify the prebuild
   output excludes `withink.db`, or set `allowBackup=false`. **Must be checked
   on the release build.**
2. **Physical-device pass.** No device run was performed; biometric, keystore,
   and WebView-heap behavior are unverified on hardware.
3. **Native per-account isolation** relies on clearing the store on sign-out
   (there is no per-account key prefix). It is correct when the clear succeeds;
   the refused-sign-out guard now prevents the worst data-loss path.
4. **Legacy accounts are server-readable** by design until migrated.
5. **Backup/DR retention** is an operational guarantee (runbooks/R2 mirror),
   not something the app can prove.

Verdict: **CONDITIONAL PASS** — see §6.

---

## 1. Verified guarantees

Confirmed by implementation inspection and the listed tests:

| Guarantee | Evidence |
| --- | --- |
| Journal content is AES-GCM ciphertext before it leaves the client (ZK accounts) | `crypto-client.ts#encryptText`, `local-journal.ts#encryptServerFields`; `isEncryptedOrEmpty` rejects plaintext server-side |
| The diary password / master key never reach the server | only the wrapped verifier, recovery wrap, and hashes are sent |
| A wrong diary password cannot leave a partially initialized key or poison a later unlock | `derived-key-cache.ts` (password-tagged), `encryption-provider.tsx#unlockWithPassword`; `derived-key-cache.test.ts` |
| Password rotation preserves decryptability (same master key re-wrapped) | `encryption-actions.ts#updateDiaryPasswordAction`; `crypto-client.recovery.test.ts` |
| Recovery reset requires the code hash + master-key unlock proof | `resetDiaryPasswordWithRecoveryAction` (rate-limited, compare-and-set) |
| Server authorization is session-derived, never client-supplied | every action/route uses `getRequestSession().user.id`; repos filter by `userId` |
| Cross-account local reads are impossible while scoped | account-prefixed IndexedDB keys; `diary-cache-db.integration.test.ts` |
| A pull never overwrites or prunes a pending local edit; tombstones are authoritative | `sync-engine.ts#planSyncPull`, `diary-cache-service.ts#runPull`; unit tests |
| Corrupt/wrong-key server rows fail ingestion instead of blanking a page | `ingestServerEntry` strict decrypt; unit test "refuses to ingest…" |
| Conflicts preserve both versions until the user chooses | conflict store + resolver; `sync-conflict.spec.ts` (baseline) |
| Deleted entries are tombstoned with content cleared and logged independently | `entry-repository.ts#deleteEntry`, `deletion-log.ts`; backup tests |
| Account deletion cancels billing and removes Mongo/R2/auth data | `deleteAccountAction`; `settings-actions.test.ts` |
| Memory Instrument index is encrypted at rest and account-scoped | `features/search/services/memory-search.ts`, `diary-cache-db.ts`; core memory tests |
| Memory index is released on lock/switch and fails safe on corruption | `releaseMemoryIndex`, `memory-search.ts`; core `memory-service.test.ts` |
| Search/resurfacing make no network calls; evidence is verbatim | zero-egress spec; core `verify.ts` |
| Monitoring/error paths do not forward journal plaintext or keys | `scrub-error.ts`; `scrub-error.test.ts` |
| Persisted push notifications contain only static copy | `notification-scheduler.ts`, `push-service.ts` |
| Media delivery is owner-scoped by an R2 key prefix | `api/media/[...key]/route.ts` (GET/DELETE) |

## 2. Security boundaries (summary)

- **Server can see:** account identity, plan/billing, entry dates/moods/word
  counts/timestamps/revision/notebook, media keys, push tokens, notification
  prefs, scrubbed errors.
- **Server cannot see (ZK):** titles, bodies, documents, master key, diary
  password, recovery code (hash only), unlock proof (hash only).
- **Locally stored:** ciphertext (metadata/document/queue/memory index) in
  IndexedDB/SQLite; plaintext dates/timestamps/schema version/notebook names and
  option-level account hints.
- **Plaintext exists:** client memory (React state, editor, timeline cache,
  memory corpus, WebView heaps) and, for legacy accounts only, on the server.
- **Lock/sign-out:** clears the master key, wrapper cache, decrypted timeline,
  media cache, memory instrument; sign-out also flushes/refuses pending edits
  and clears the current account's local rows.

Full detail: `SECURITY_ARCHITECTURE.md`.

## 3. Failure scenarios (behavior after fixes)

| Scenario | Behavior |
| --- | --- |
| App closes during autosave | The atomic IndexedDB write is all-or-nothing; the last consistent version survives (`abrupt-close-durability.spec.ts`). |
| Local save succeeds, server push fails | Encrypted queue item stays; UI shows pending/blocked, never "synced"; retried on online/visible/interval. |
| Network drops during pull/push | Push items stay queued; pull returns false and retries; the fingerprint only commits on a clean run. |
| Concurrent edits on two devices | Stale `baseRev` is rejected with `conflict`; both versions preserved until the user chooses. |
| Corrupted ciphertext / wrong key | Decryption fails closed; ingestion aborts and keeps the local copy; page is not blanked. |
| Legacy row fails server decrypt during migration | Migration aborts with an error; nothing is written (F-1). |
| Account switch with unsynced queue | Stores are account-namespaced; the outgoing queue survives; the scope epoch stops stale async work from crossing accounts (F-5). |
| Sign-out with unsynced edits | Flushes; if anything remains (offline/conflict) sign-out is refused and both versions are preserved (F-2). |
| Entry deleted on another device | Tombstone prunes the local copy immediately; a stale queued push is rejected, not resurrected. |
| Account deletion | Re-auth → billing cancel → Mongo/R2/auth purge → independent `account.deleted` log; partial log surfaces as PARTIAL in recovery. |
| Memory index corruption | Fails safe: rebuilds from the decrypted corpus; journal is untouched. |
| Export | Legacy accounts: plaintext archive by design. ZK: ciphertext bodies; native cache copy deleted after sharing (F-9). |

## 4. Verification matrix

| Area | Tests executed | Result | Remaining limitation |
| --- | --- | --- | --- |
| Encryption | app `crypto-client.test.ts`, `crypto-client.recovery.test.ts`, core `document`/`local-journal` tests (full app suite) | **pass** (app 656/656) | JS GC cannot zero memory |
| Key lifecycle | `derived-key-cache.test.ts`, encryption-actions tests, full app suite | **pass** | physical-device biometric pass not run |
| Account isolation | `diary-cache-db.integration.test.ts` (real IndexedDB), new epoch regression test, E2E `account-switch-durability` | **pass** — unit + targeted E2E (**2 passed**) | no server-side two-user integration test; e2e covers product level |
| Sync integrity | `diary-cache-service.test.ts` (23 cases incl. new abort test), core `sync-engine.test.ts` | **pass** | — |
| Conflict handling | `diary-cache-service.test.ts` + baseline `sync-conflict.spec.ts` | **pass** | E2E not rerun this session |
| Deletion | `settings-actions.test.ts` (now asserts 4 new purges), deletion-log tests, `abrupt-close` | **pass** | remote retention is operational |
| Backup/restore | backup script tests, baseline `dr/backup-restore-recovery.spec.ts` | **pass** (unit) | DR e2e not rerun this session |
| Zero egress | new `scrub-error.test.ts`, `zero-egress.spec.ts` | **pass** — unit + targeted E2E (**1 passed**) | Sentry DSN enables an external sink (scrubbed) |
| Memory Instrument | core memory suites (105/105), mobile memory adapter tests | **pass** | master key reused (no sub-key) |
| Native lifecycle | mobile 81/81 (76 + 5 new), mobile typecheck | **pass** | no physical device; backup config unverified |
| Production build | `pnpm build` (app) | **pass** (exit 0) | — |
| TypeScript | app, core, mobile `tsc --noEmit` | **pass** | — |
| Lint (changed files) | eslint on every modified app/mobile file | **pass** | repo-wide lint not rerun |
| Playwright | targeted specs (sign-out, account switch, zero egress) | **see §5** | full 65-test suite not run |

## 5. Test results

- App unit: **656 passed / 656** (91 files). Baseline was 646; +10 new tests.
- Core unit: **105 passed / 105** (12 files).
- Mobile unit: **81 passed / 81** (11 files; 76 baseline + 5 sign-out-guard).
- TypeScript: app, core, mobile — clean.
- Production build (`@withink/app`): exit 0.
- Lint (all changed files): clean.
- Targeted Playwright (chromium, real local Docker Mongo + dev server):
  `signout-durability`, `account-switch-durability` (2 cases), `zero-egress` —
  **4 passed / 0 failed (6.5 min)**. The full 65-test suite was not rerun this
  session; the remaining journeys are unchanged by this work and retain their
  recorded baseline results.

_New regression tests added:_
- `src/lib/monitoring/scrub-error.test.ts`
- `src/features/encryption/actions/encryption-actions.test.ts`
- `src/features/journal/services/diary-cache-service.test.ts` (account-epoch abort)
- `src/lib/diary-cache-db.integration.test.ts` (memory-index purge on sign-out)
- `apps/mobile/src/lib/sign-out-guard.test.ts`
- `src/features/settings/actions/settings-actions.test.ts` (four new purge assertions)

## 6. Verdict

**CONDITIONAL PASS.**

Reasoning:

- Confidentiality: the zero-knowledge model is implemented as promised for ZK
  accounts. The two confidentiality-adjacent defects found (error-report URL
  leakage, raw error-object logging) were fixed. No plaintext/key egress was
  found.
- Integrity: the two data-loss defects (legacy migration sentinel overwrite,
  native sign-out queue discard) were real and are fixed with tests. Sync,
  conflict, tombstone, and strict-ingest behavior is sound.
- Isolation: local scoping is correct; the stale-async cross-account window is
  now guarded; account deletion is complete.
- Conditions: the native release backup configuration and a physical-device
  pass must be completed before claiming production readiness for the native
  app; legacy accounts remain server-readable by design; memory zeroization and
  remote backup retention cannot be proven by the app.

The product is **not** labelled production-ready solely because tests pass; the
conditions above are release gates.
