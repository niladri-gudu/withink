# Withink — Zero-Knowledge Local-First Plan

Version: 1.1
Status: Implemented (Phases A–E, 2026-12-01)
Owner: Product + Engineering
Last updated: 2026-12-01
Companion: `LOCAL_FIRST_PLAN.md` (older Phase E proposal — this document supersedes its account/tier model)

---

## 0. Decisions (locked)

1. **One account type: encrypted (zero-knowledge).** Legacy plaintext accounts are a
   migration state, not a permanent type. The app already forces
   `MandatoryDiarySetup`; that flow now also creates a recovery key.
2. **Free plan = encrypted local storage + encrypted cloud backup**, limited to
   **one concurrent signed-in session** (best-effort soft-kick; no durable
   device registry).
3. **Plus / Pro = encrypted local storage + more concurrent sessions**
   (3 / unlimited).
4. **Recovery key at setup.** A one-time code wraps the master key so a forgotten
   Diary Password is recoverable, while the server still cannot decrypt anything.
5. **Navigation never waits on the network.** Once the local-first rendering phase
   lands, the UI renders from IndexedDB; the server is a sync/backup replica.
6. `isClientEncrypted` remains a **safety invariant** (the server rejects plaintext
   saves for encrypted accounts) and a migration switch — not a product tier.

### What the key is, and the forgotten-password reality

- The **Diary Password** derives a password key (PBKDF2 + salt) that unwraps a random
  **master key**. The master key encrypts every entry.
- The server stores only ciphertext plus the **wrapped** master key
  (`verificationCiphertext`). It never sees the password or the master key.
- Without the password **and** recovery code, entries are unrecoverable by design.
- The **PIN** is a local convenience wrapper; email/PIN reset does not recover the
  diary key.
- The **recovery key** is a second wrap of the master key. Its code is shown once;
  the server stores only `recoveryCodeHash` (SHA-256) and `recoveryCiphertext`.

---

## 1. Phase overview

| Phase | Scope | Status |
|---|---|---|
| A | Converge every account to encrypted (force + verify migration) | **Done** — gate verified; audit script added |
| B | Recovery key (setup, forgot-password reset, rotation) | **Done** — settings card, prompt, download, hardening |
| C | Tiering: free = backup + 1 device, Plus/Pro = multi-device | **Done** — cap lifecycle + settings copy |
| D | Local-first rendering (remove server data waits on navigation) | **Done** — routes paint from IndexedDB |
| E | Hardening, migration, rollout, tests | **Done** — isolation, rollout flag, tests |

Legend: `[x]` done, `[~]` partial, `[ ]` pending.

---

## 2. Phase A — Converge to one encrypted account type

### Existing machinery (already in the codebase)

- `apps/app/src/features/app-shell/components/app-shell.tsx` — when a user is present
  and neither the client nor the server settings say encrypted, renders
  `FirstRunWelcome` / `MandatoryDiarySetup`.
- `apps/app/src/features/encryption/components/mandatory-diary-setup.tsx` — fetches
  plaintext entries, encrypts them in the browser, submits the migration.
- `apps/app/src/features/encryption/actions/encryption-actions.ts` —
  `enableClientEncryptionAction` rewrites all rows to ciphertext, verifies the count,
  and only then flips `isClientEncrypted = true`. Retried runs skip already-migrated
  rows, so it is resumable.

### Work

- [x] Add recovery-key generation to the mandatory setup flow (see Phase B).
- [x] Verify the gate triggers for every legacy account. `app-shell.tsx` renders
      `MandatoryDiarySetup` whenever the server-seeded settings are not encrypted;
      `LocalAppShell` only bypasses the server gate for accounts carrying the
      `withink-zk` hint (whose RSC content is ciphertext).
- [x] Add server-side telemetry/guard: `scripts/audit-encryption.mjs`
      (`pnpm --filter @withink/app audit:encryption`) reports accounts with
      plaintext rows and flags the integrity failure of an encrypted account with
      plaintext rows (exit 1). The runtime invariant — an encrypted account cannot
      save plaintext (`entry-sync-service` rejects it) — is unchanged.
- [x] Keep legacy plaintext branches only as the migration fallback. They remain
      (needed until every account signs in once); removal is tracked as post-rollout
      cleanup, not a behavior change.

### Acceptance

Any account with plaintext rows is forced through setup on next load; after it, server
rows are ciphertext, `isClientEncrypted = true`, and a re-run never double-encrypts.

---

## 3. Phase B — Recovery key

### Implemented

- [x] Crypto primitives in `apps/app/src/lib/crypto-client.ts`:
      `generateRecoveryCode`, `normalizeRecoveryCode`, `isValidRecoveryCode`,
      `deriveRecoveryKey` (HKDF-SHA256), `hashRecoveryCode` (SHA-256).
      Code is 160-bit base32, grouped (`XXXX-XXXX-…`), case/format-insensitive.
- [x] Settings model fields in
      `features/encryption/repositories/encryption-settings-model.ts`:
      `recoveryCiphertext`, `recoverySalt`, `recoveryCodeHash`, `recoveryCreatedAt`.
- [x] `EncryptionSettings` (shared type in `packages/core/src/types.ts`) carries
      optional `recoverySalt` / `recoveryCiphertext` to the client.
- [x] `enableClientEncryptionAction` accepts and validates the recovery wrap.
- [x] `saveRecoveryKeyAction` — register/rotate a recovery key (requires unlocked
      master key via unlock proof).
- [x] `resetDiaryPasswordWithRecoveryAction` — verify code hash + (when bound) unlock
      proof, then rewrite salt/verification wrap. Works while locked.
- [x] `EncryptionProvider` seeds recovery fields and exposes `resetWithRecovery()`.
- [x] Setup UI (`mandatory-diary-setup.tsx`, `zk-setup-dialog.tsx`) shows the code
      once, requires an "I've saved it" confirmation, and submits the wrap.
- [x] `diary-password-unlock-screen.tsx` has a "Forgot your Diary Password?" recovery
      mode: enter code → choose a new password → reset.
- [x] `(app)/layout.tsx` passes a **sanitized** encryption seed to the client (no
      `recoveryCodeHash`/`userId` leakage into the RSC payload).
- [x] Unit tests: `lib/crypto-client.recovery.test.ts` (5 passing).

### Remaining — completed 2026-12-01

- [x] Settings card to **create/rotate** a recovery key for accounts that encrypted
      before this change (`features/settings/components/settings-shell.tsx` →
      `ZkRecoveryDialog` → shared `RecoveryKeyPanel`).
- [x] One-time prompt on unlock for legacy ZK accounts that have no recovery blob
      (`features/encryption/components/recovery-setup-prompt.tsx`, rendered by the
      app shell once the master key is in memory; dismissible, never repeats).
- [x] Downloadable recovery-key file (`downloadRecoveryKeyFile` — code + account +
      instructions, never the master key), wired into both setup flows and the
      create/rotate panel.
- [x] Hardening: `saveRecoveryKeyAction` now requires a bound unlock proof
      (`UNLOCK_PROOF_NOT_BOUND` otherwise, matching diary-password rotation) and
      rate-limits bad proofs. The wrap is re-unwrapped client-side before submit
      (`buildRecoveryKey`) so a broken wrap can never be saved.
- [x] `recoveryCreatedAt` is seeded to the client and shown as "created …" in the
      settings card.

### Mechanics

**Setup**
1. Generate recovery code (once) and a `recoverySalt`.
2. `recoveryKey = HKDF(code, salt)`; `recoveryCiphertext = AES-GCM(masterKeyHex, recoveryKey)`.
3. Send `{ ciphertext, salt, codeHash }` with the enable action.
4. Show the code; require confirmation.

**Forgot password**
1. Enter code → derive `recoveryKey` → decrypt `recoveryCiphertext` → master key.
2. Generate new salt + password key; recompute `verificationCiphertext`.
3. `resetDiaryPasswordWithRecoveryAction(codeHash, newSalt, newVerification, kdf, unlockProof)`.
4. Server verifies code hash (+ unlock proof when bound), updates the wrap.
5. Client sets the master key and mints the server unlock cookie.

**Rotation**
- While unlocked: generate a new code/salt, re-wrap, call `saveRecoveryKeyAction`.
  Replacing `recoveryCodeHash` invalidates the old code.

**Properties**
- Changing the Diary Password does **not** invalidate the recovery key (the master
  key is unchanged; that action only rewrites the password wrap).
- The server never receives the recovery code.

---

## 4. Phase C — Tiering (free backup vs paid multi-device)

Status: done (2026-12-01).

- Entitlements already carry the cap (`maxConcurrentSessions`: Free 1 · Plus 3 ·
  Pro ∞). `SessionCapService` soft-kicks the oldest session on sign-in.
- Added `SessionCapService.enforceForUser` invoked from the Dodo webhook after a
  plan change, so a downgrade re-applies the cap immediately instead of waiting
  for each device's next sign-in.
- Added `SessionCapService.countActiveSessions` + `getActiveDeviceCountAction`
  so the card can show the live count without duplicating the query.
- Settings "Sync & backup" (`sync-status-card.tsx`) now states the plan and the
  device state ("Backed up · 1 device" / "Synced · N of M devices" / unlimited),
  refreshing the count in the background, with an upgrade link to Plan & billing
  for Free.
- Billing copy now derives backfill/photos/devices from `ENTITLEMENTS` instead of
  hardcoded numbers, so the advertisement cannot drift from enforcement.
- Restore on a new device needs no plan change: the new sign-in soft-kicks the
  old device and the normal pull fills the cache.

Acceptance: Free can back up and restore but only one device is active; Plus/Pro sync
across devices; restore on a new device works for Free (old device soft-kicked).

---

## 5. Phase D — Local-first rendering (navigation speed)

Status: done (2026-12-01). This is where the original "navigation feels slow even
though data is local" complaint is fixed.

Implemented: `useLocalPlan` (cached plan + background `getPlanSnapshotAction`
refresh, persisted to the profile), `useLocalNotebooks` (IndexedDB seed +
`listNotebooksAction` refresh → `putNotebooks`), the entries/editor/notebooks/
settings local paths below, the client-side grace-period gate
(`encrypted-entry-gate.tsx`), the deferred cold-device fetch in `editor-load.ts`
(`port.fetchEntry` → `getEntryAction` → `ingestServerEntry`), and
`experimental.staleTimes`. The original server waits were:

| File | Change |
|---|---|
| `app/(app)/entries/page.tsx` | Stop awaiting `entitlements`/`notebooks`. Derive `backfillDays` from the local profile plan (`ENTITLEMENTS[lastKnownPlan]`); read notebooks from the IDB `notebooks` store. |
| `app/(app)/entries/[date]/page.tsx` | Remove the server `Promise.all` (`getEntryForDate` + entitlements + notebooks). Render the editor from the local document; compute the grace-period firewall client-side; server still enforces on save. |
| `journal-editor-shell.tsx` | Implement the deferred cold-device on-demand fetch (`getEntryAction`) when the local document is missing. |
| `notebooks/page.tsx` | Render from the cached notebook store; refresh in the background via `listNotebooksAction` → `putNotebooks`. |
| `settings/page.tsx` | Read plan from the local profile; refresh in the background. |
| Dashboard / flashbacks | Use the existing local variants (`dashboard-hero-local.tsx`, `dashboard-flashback-local.tsx`, `flashback-view-local.tsx`) for all encrypted accounts. |
| `next.config.ts` | `experimental.staleTimes: { dynamic: 30, static: 180 }` (verify under `cacheComponents`) so back/forward reuses RSC payloads. |

New client hooks: `useLocalProfile()` (plan/backfill) and `useLocalNotebooks()`.

Acceptance: clicking Entries / an entry / Notebooks paints from IndexedDB with no
server data round-trip on a warm device; a cold device shows a warming state then
renders after a pull; the editor opens instantly and only fetches when the local copy
is missing.

> Note: the Redis resilience work (circuit breaker, shorter timeout) remains useful
> for server actions and sync, but after Phase D it is no longer on the navigation
> critical path.

---

## 6. Phase E — Hardening, migration, rollout

Status: done (2026-12-01).

- [x] **Account isolation:** `seedLocalProfile` compares the stored `accountId`
      with the signed-in one and calls `diaryCacheDB.clearEntries()` (entries,
      documents, sync queue/index, notebooks) on mismatch, reseeding the plan as
      Free. `LocalAppShell` already drops a mismatched `withink-zk` hint and falls
      back to the server gate.
- [x] **Key/recovery lifecycle:** rotate/create recovery key in Settings; one-time
      prompt for legacy ZK accounts; recovery remains valid across diary-password
      changes (same master key).
- [x] **Conflict handling:** unchanged — last-write-wins with the pending-queue
      guard (`baseUpdatedAt` remains optional for the native stale-write check).
- [x] **Tests:** `recovery-key.test.ts` (wrap/unwrap round-trip, wrong-code
      rejection, fresh material), `local-profile.test.ts` (account purge +
      plan reset), `session-cap-service.test.ts` (count + downgrade soft-kick),
      `editor-load.test.ts` (cold-device fetch hit/miss/no-fetch), plus the
      existing migration/entry/ZK regression suites.
- [x] **Rollout:** `LOCAL_FIRST_ENABLED` (`config/local-first.ts`) reads
      `ZK_LOCAL_FIRST`; setting `ZK_LOCAL_FIRST=0` routes every navigation back to
      the server-read path with the encrypted data model untouched. Verify on the
      owner account first, then enable broadly.

---

## 7. Push/pull encoding (reference for Phase C/D)

`flushOfflineSyncQueue`:
```
decrypt queue with localKey
  → if serverEncrypted: re-encrypt fields with localKey   (ZK, unchanged)
  → else:               send plaintext fields as-is        (plaintext accounts)
  → saveEntryAction(...)
```

`ingestServerEntry`:
```
serverEncrypted ? decrypt field with localKey : use raw field
  → saveLocalDocument/Metadata(..., localKey)   // always encrypted into IDB
```

The sync planner (`packages/core/src/sync-engine.ts`) is encryption-agnostic and needs
no changes.

---

## 8. Edge cases

- **Forgotten password + lost recovery code:** permanent, unrecoverable loss (by
  design). The setup screen forces acknowledgement.
- **Recovery code loss with password:** rotation while unlocked; otherwise the
  password still works.
- **Changing the Diary Password:** recovery key stays valid (same master key).
- **Account switching on one browser:** purge/rebind the local cache to `accountId`.
- **Cleared browser storage (Free):** recover from the encrypted cloud backup on
  sign-in.
- **Enabling ZK later for a plaintext account:** the mandatory migration already
  encrypts in place and now issues a recovery key.

---

## 9. Verification log

2026-12-01 (Phases A–E complete)

- `pnpm typecheck` — clean across all 10 workspace packages (app, docs, mobile,
  core, contracts, api-client, editor, ui, tokens, utils).
- `pnpm --filter @withink/app test` — **342/342** passing (47 files).
- New tests: `recovery-key.test.ts` (4), `local-profile.test.ts` (3),
  `session-cap-service.test.ts` count/downgrade cases (3 added),
  `editor-load.test.ts` cold-device fetch cases (4 added).
- `pnpm --filter @withink/app lint` — **0 errors**, 3 pre-existing
  `use-auto-save` exhaustive-deps warnings.
- Earlier baseline still passing: `crypto-client.recovery.test.ts` (5),
  `entry-actions.test.ts` (14), `editor-load.test.ts` (16).

> Operational follow-up (not a code task): run
> `pnpm --filter @withink/app audit:encryption --db=withink_prod` before enabling
> the rollout broadly, and confirm the owner account migrates and can restore.

### 2026-12-01 — Recovery hardening pass

Review-found defects fixed (subagent fan-out report):

- Displayed recovery code now matches the persisted wrap: `buildRecoveryKey`
  takes the shown code (`buildRecoveryKey(masterKeyHex, code)`), so the key the
  user saves is the key the server stores.
- `resetDiaryPasswordWithRecoveryAction`: inputs validated before the rate
  limiter runs; a separate fail-closed counter guards the proof branch so proof
  guessing can never spend the code-guess budget; the unlock proof is required
  (no silent skip); the write is a compare-and-set on the verified
  `recoveryCodeHash`; hash comparison uses `crypto.timingSafeEqual`.
- `recoveryCodeHash` schema validator accepts only `""` or 64-char SHA-256 hex.
- Setup/reset surface a failed unlock-cookie mint instead of reporting success.
- The recovery wrap is written back to the local profile, so a cold reload on
  the local-first shell still offers recovery.
- Lock gates are mutually exclusive (lock → proof → PIN hint → recovery hint);
  two full-screen overlays / focus traps can no longer mount together.
- `unlockWithPassword` distinguishes "not-ready" from a wrong password;
  `resetWithRecovery` returns the server error so rate-limit and not-configured
  cases are surfaced, without distinguishing a proof mismatch from a wrong key.
- Copy confirms only after `clipboard.writeText` resolves; the device-PIN field
  is relabeled; "there is no reset" copy now references the recovery key.

`pnpm --filter @withink/app typecheck` clean; `test` **343/343** (47 files);
`lint` 0 errors (3 pre-existing `use-auto-save` warnings).

### 2026-12-01 — Navigation without the Redis read

Phase D removed the per-page *data* reads for ZK accounts but left the
encryption-settings Redis lookup (`getRequestEncryptionSettings`) on every
route's critical path. Each `(app)` page now reads the non-sensitive
`withink-zk` hint cookie and, when present, skips that Redis read entirely:
entries, the editor, notebooks, settings, flashbacks, insights, and the
dashboard's streamed hero / lower grid / letter modules. Server
actions still authorize every write; the hint only selects the on-device
render path. Tailored `loading.tsx` skeletons already exist for
notebooks/settings.

Verified: typecheck clean; 343/343 tests; lint 0 errors.
