# Remove Diary Lock — Implementation Plan & Prompt

Status: **planned, not implemented**
Scope decided: **PIN lock only** (web + mobile)
Date: 2026-12-04

---

## 1. Goal

Remove the **Diary Lock** feature completely: the per-device PIN (4–6 digits),
lock screens, auto-lock, lock-on-tab-hide, "Lock now", change/reset PIN, the
server-side lock session (cookie + native token), and every API/contract/UI
surface that exists only for it.

## 2. Non-goals (must stay working)

- **Zero-knowledge client-side encryption** and the **Diary Password** gate.
- Master-key derivation, recovery key, diary-password rotation.
- Login password, Google sign-in, session handling.
- Mobile **biometric unlock** (it unlocks the master key, not the PIN).
- Media upload/view and ZIP export endpoints (their *lock gate* is removed,
  not the endpoints).
- Letter unlock dates (the word "unlock" there is unrelated).

> **Critical coupling.** `LockSettings.unlockProofHash` is also used to
> authorize privileged ZK operations: changing the Diary Password, saving a new
> recovery key, and recovery-code flows. Deleting the lock must **move** this
> hash into `ClientEncryptionSettings`, not drop the checks.

## 3. Security consequences (read before starting)

- R2 media is stored **unencrypted**; entry text is ciphertext. Today the
  unlock gate is the only thing stopping a *stolen authenticated session* from
  downloading media or generating an export. After removal, any authenticated
  session can call `/api/media/*` and `/api/export`.
- Accept this trade-off explicitly, or keep a minimal master-key proof check on
  just those two endpoints (no UI lock, no PIN). The instructions below assume
  **accept** (full removal). If the product owner wants the safer variant, keep
  `/api/unlock` + `X-Withink-Unlock` **only** for media/export as a separate,
  smaller change.
- The ZK master key remains memory-only; a reload still asks for the Diary
  Password. The PIN was only a local shortcut.

## 4. Inventory

### 4.1 Delete outright

| Path | Why |
| --- | --- |
| `apps/app/src/features/lock/` (whole directory) | Service, repository, model, actions, validation, screens, dialogs, onboarding, reset email, `use-lock-timer`, unlock-proof card, tests |
| `apps/app/src/app/api/unlock/route.ts` (+ `.test.ts`) | Native unlock-token handshake |
| `apps/app/src/app/api/settings/lock/route.ts` | Mobile lock settings GET/POST |
| `apps/app/src/app/api/settings/lock/reset-email/route.ts` | Passcode reset email |
| `apps/app/src/lib/unlock-token.ts` (+ `.test.ts`) | Cookie/header token mint/verify |
| `apps/app/src/features/app-shell/components/locked-content-placeholder.tsx` | Only rendered by the layout lock gate |
| `apps/app/scripts/clear-lock-passcodes.mjs` | Lock-only maintenance script |
| `apps/app/e2e/encryption/pin-lifecycle.spec.ts` | PIN lifecycle E2E |
| `apps/app/src/features/settings/components/settings-shell.pin.test.tsx` | PIN settings test |
| `apps/mobile/src/lib/session-state.ts` | In-memory unlock token |

### 4.2 Move / rename (do not just delete)

| From | To |
| --- | --- |
| `LockSettings.unlockProofHash` | `ClientEncryptionSettings.masterKeyProofHash` |
| `apps/app/src/features/lock/components/unlock-proof-bind-card.tsx` | `apps/app/src/features/encryption/components/master-key-proof-bind-card.tsx` |
| `apps/app/src/features/lock/components/emails/reset-passcode.tsx` | Encryption security-code email (neutral copy: "verification code", no "passcode"/"diary lock") |
| `bindUnlockProofWithCodeAction` | `bindMasterKeyProofWithCodeAction` (encryption feature) |
| `requestPasscodeResetEmailAction` | `requestMasterKeyProofEmailAction` (encryption feature) |

Keep `deriveUnlockProofHex`, `getUnlockProof()`, and `proofBindingRequired` —
they now mean "prove possession of the master key", unrelated to a UI lock.

### 4.3 Server references to remove

- `apps/app/src/app/(app)/layout.tsx`
  - `getRequestLockSettings`, `LockService`, `LockedContentPlaceholder`
  - `LockSeed`, `lockSettings`, `sessionUnlocked`, `isLocked`
  - `sessionUnlocked` / `initialLockSettings` props passed to `AppShell`
- `apps/app/src/lib/request-cache.ts` — `getRequestLockSettings`
- `apps/app/src/app/api/_lib.ts` — the `LockService.isSessionUnlocked` branch in
  `requireApiSession`; drop the `LOCKED` response
- `apps/app/src/lib/api-auth.ts` — delete `isUnlockedForRequest`
  (keep `isBearerRequest`)
- `apps/app/src/app/api/export/route.ts` — unlock check
- `apps/app/src/app/api/media/upload/route.ts` — unlock check
- `apps/app/src/app/api/media/[...key]/route.ts` — unlock check + comment
- `apps/app/src/features/journal/actions/entry-actions.ts` — 5 ×
  `isSessionUnlocked`
- `apps/app/src/features/insights/actions/insights-actions.ts` — 1 ×
- `apps/app/src/features/flashbacks/actions/flashback-actions.ts` — 1 ×
- `apps/app/src/features/letters/actions/letter-actions.ts` — 6 ×
  `isUnlockedForRequest`
- `apps/app/src/features/encryption/actions/encryption-actions.ts` — 4 ×
  `isUnlockedForRequest`; migrate proof reads/writes (see §6)
- `apps/app/src/features/app-shell/hooks/use-sign-out.ts` — `lockAction()`
- `apps/app/src/features/journal/components/journal-editor-shell.tsx` —
  `unlockAction` load-failure state and the `unlockSessionAction` retry UI
- `apps/app/src/features/settings/actions/settings-actions.ts` — remove the
  `LockSettingsModel` import and its `deleteMany` from the account-deletion
  `Promise.all` (+ test)
- `apps/app/src/server/logger.ts` — remove `passcode` / `pin` from sensitive
  keys (keep `proof`)
- `apps/app/src/app/api/mobile/bootstrap/route.ts` (+ test) — remove `lock`
  from the payload

### 4.4 Web UI references to remove

- `apps/app/src/features/app-shell/components/app-shell.tsx`
  - imports: `LockScreen`, `LockSetupOnboarding`, `UnlockProofBindCard`,
    `useLockTimer`, `lockAction`, `PIN_PROMPT_DISMISSED_KEY`
  - props: `sessionUnlocked`, `initialLockSettings`
  - state/effects: `isLockEnabled`, `hasPasscode`, `isUnlocked`, `lockView`,
    PIN hint, lock re-lock effect, `handleLock`, `handleUnlockedSynced`,
    `onUnlockSuccess`
  - render: PIN overlay, setup onboarding, proof card gating
- `apps/app/src/features/app-shell/lib/diary-gate.ts` (+ `.test.ts`) — simplify
  to `unauthenticated | allowed | password`; remove `pin`, `hasUsablePin`,
  `legacyLocked`
- `apps/app/src/features/app-shell/components/local-app-shell.tsx` — remove
  `sessionUnlocked` / `initialLockSettings={profile.lock}`
- `apps/app/src/features/profile/local-profile.ts` — remove the `LockSettings`
  import and the `lock` field from the `seedLocalProfile` input; update the
  `apps/app/src/features/profile/profile-seeder.tsx` caller
- `apps/app/src/features/app-shell/lib/first-run.ts` —
  `PIN_PROMPT_DISMISSED_KEY`
- `apps/app/src/features/settings/components/settings-shell.tsx`
  - imports: `getLockSettingsAction`, `saveLockSettingsAction`,
    `LockChangeDialog`, `LockSetupOnboarding`
  - state/handlers: the whole `Diary Lock States` block (~lines 192–315)
  - JSX: the "Diary Lock" card (~line 798) inside Privacy & security; replace
    the group description with "Your sign-in password and zero-knowledge
    encryption."
  - dialogs: setup/change/disable-confirm (~lines 1100–1150)
- `apps/app/src/features/encryption/components/mandatory-diary-setup.tsx` —
  remove `diaryLockEnabled` / `diaryHasPasscode` props, PIN fields, PIN wrap
  (`withink_encrypted_master_key`), `PIN_KDF_ITERATIONS`, and the
  `unlockSessionAction` calls (no cookie to mint anymore)
- `apps/app/src/features/encryption/components/zk-setup-dialog.tsx` — same PIN
  fields/props/wrap removal; keep password + recovery
- `apps/app/src/providers/encryption-provider.tsx` — remove `unlockWithPin`,
  the PIN prompt state, and `PIN_KDF_ITERATIONS` /
  `LEGACY_PIN_KDF_ITERATIONS` imports; keep `getUnlockProof`,
  `setProofBindingRequired`, password unlock
- `packages/core/src/kdf.ts` — remove `PIN_KDF_ITERATIONS` and
  `LEGACY_PIN_KDF_ITERATIONS`

### 4.5 Contracts / core / api-client

- `packages/contracts/src/account.ts` — remove `passcodeSchema`,
  `updateLockSettingsSchema`, `UpdateLockSettingsRequest`, `LockSettingsView`.
  Keep a proof schema for ZK.
- `packages/contracts/src/unlock.ts` — delete `UNLOCK_HEADER_NAME`,
  `unlockRequestSchema`, `UnlockRequest`, `UnlockResponse`; move
  `unlockProofSchema` (rename `masterKeyProofSchema`) into `account.ts` or a
  small `proof.ts`, and update `packages/contracts/src/index.ts`.
- `packages/contracts/src/mobile.ts` — remove `lock` from `MobileBootstrap`.
- `packages/core/src/types.ts` — remove `LockSettings` and
  `LocalProfile.lock`.
- `packages/api-client/src/client.ts` + `types.ts` + `client.test.ts` — remove
  `unlock()`, `getLockSettings()`, `saveLockSettings()`,
  `requestPasscodeResetEmail()` and their types.

### 4.6 Mobile

- `apps/mobile/src/providers/diary-provider.tsx`
  - remove `lockPrefs`, `unlockToken` renewal, the AppState auto-lock /
    lock-on-hide effect, and `setUnlockToken` / `clearUnlockToken`
  - keep `lock()` only if something still needs to drop the in-memory key
    (sign-out / cold start); otherwise remove it. Keep `unlockWithPassword`,
    `unlockWithBiometrics`, biometric enrolment.
- `apps/mobile/src/screens/settings/security.tsx` — remove the whole
  "Diary lock" group (toggle, PIN, inactivity, lock-on-hide, save, lock now)
  and `saveLockSettings`; keep Diary Password + biometrics.
- `apps/mobile/src/screens/settings/hub.tsx` — update the "Keys & locks"
  description (e.g. "Diary password, biometrics, sign-in password").
- `apps/mobile/src/lib/profile.ts`, `sqlite-store.ts` (+ tests) — remove
  `lock` from the local profile; tolerate old rows by ignoring the field.
- `apps/mobile/src/lib/api.ts`, `media-upload.ts`, `export-zip.ts` — remove the
  `unlock` parameter and `X-Withink-Unlock` header.
- `apps/mobile/src/screens/legacy-migration.tsx` — keep `unlockProof` (it binds
  the master-key proof); no change beyond the action rename.
- `apps/mobile/src/lib/diary-cache.ts` — comment cleanup only.

### 4.7 Docs / marketing

- `README.md` — remove the Diary Lock bullet.
- `PRODUCT.md` — remove Diary Lock from capabilities/pricing privacy claims.
- `internal-docs/MONETIZATION_PLAN.md` — remove "diary lock" from privacy copy.
- `internal-docs/MOBILE_PARITY.md` — remove the lock row/detail.
- `apps/docs/src/components/landing-page-content.tsx` — remove the
  "optional diary lock for shared devices" item.
- `apps/docs/src/app/pricing/page.tsx` — remove "diary lock" from the privacy
  list.
- `internal-docs/PROJECT_STATE.md` — add a removal entry when done (per
  `internal-docs/CLAUDE.md`).
- Ignore `.impeccable/` snapshots; they are generated artifacts.

## 5. Implementation order

Do it bottom-up so each step typechecks.

1. **Contracts & core** (§4.5). Keep the proof schema compileable for ZK.
2. **Data model migration** (§6): add `masterKeyProofHash` to
   `ClientEncryptionSettings` and its repository.
3. **Server proof migration** in `encryption-actions.ts` (§6).
4. **Delete lock server surface** (§4.1 server rows, §4.3). Remove the checks
   last so imports stay valid while editing.
5. **Web UI** (§4.4).
6. **Mobile** (§4.6).
7. **Tests** — delete lock tests; update mocks listed in §7.
8. **Docs/marketing** (§4.7).
9. **Cleanup script** (§6.3) and **verification** (§8).

## 6. Data migration (required)

### 6.1 Schema

Add to `apps/app/src/features/encryption/repositories/encryption-settings-model.ts`:

```ts
/** SHA-256 of an HKDF subkey of the master key. Proves key possession for
 *  privileged ZK operations. Migrated from LockSettings.unlockProofHash. */
masterKeyProofHash: string; // default ""
```

Update `encryption-settings-repository.ts` to read/write it (add a
compare-and-set bind if you want parity with the old
`bindUnlockProofIfAbsent`).

### 6.2 One-time migration script

Create `apps/app/scripts/migrate-unlock-proof-to-encryption.mjs`:

- Connect with `MONGODB_URI`, DB `withink_prod` when `IS_PROD=true`, else
  `withink_dev`.
- For every `locksettings` doc with a non-empty `unlockProofHash`, set
  `masterKeyProofHash` on the matching `clientencryptionsettings` doc
  (match `userId`). Create nothing for non-ZK accounts.
- Never overwrite an already-set `masterKeyProofHash`.
- Dry-run by default; `--apply` to write. Print counts.
- Do **not** drop `locksettings` yet.

### 6.3 Cleanup after verification

- **Keep `locksettings` for one release** as rollback data. Then, with a fresh
  backup, drop it via a runbook step (`db.locksettings.drop()`).
- Redis keys `lock:*` and `ratelimit:lock:*` expire on their own (≤1 h). Optionally
  delete with `SCAN` + `UNLINK`; never use `KEYS` in production.
- Cookie `withink-unlocked` is no longer read. It expires within 8 h; you may
  also delete it in a one-time middleware response.
- Browser storage: add one-time removals in the app shell boot:
  `withink_lock_enabled`, `withink_encrypted_master_key`, and the session key
  `withink_pin_setup_dismissed`. Do this only in the authenticated shell.

## 7. Tests

Delete: `features/lock/**/*.test*`, `pin-lifecycle.spec.ts`,
`settings-shell.pin.test.tsx`, `api/unlock/route.test.ts`.

Update mocks/assertions:

- `features/app-shell/components/app-shell.test.tsx` — remove lock/proof-card
  mocks and localStorage fixtures.
- `features/app-shell/lib/diary-gate.test.ts` — new three-state model.
- `features/encryption/components/mandatory-diary-setup.test.tsx` — remove
  `unlockSessionAction` mocks and PIN props.
- `app/api/media/upload/route.test.ts` — remove `LockService` mocks.
- `app/api/mobile/bootstrap/route.test.ts` — no `lock` in payload.
- `packages/contracts/src/account.test.ts` — remove lock-schema cases; keep
  encryption cases.
- `packages/contracts/src/unlock.test.ts` — delete or reduce to the proof
  schema.
- `packages/api-client/src/client.test.ts` — remove unlock/lock cases.
- `apps/mobile/src/lib/{profile,sqlite-store}.test.ts` — remove `lock`.
- `features/profile/local-profile.test.ts` — drop the `lock` fixture.
- `features/settings/actions/settings-actions.test.ts` — remove the
  `LockSettingsModel` mock.

## 8. Verification

Commands (run from the repo root):

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm --filter @withink/app build
pnpm --filter @withink/docs build
pnpm --filter @withink/mobile typecheck
pnpm --filter @withink/mobile test
```

Grep gates — each must return nothing (or only unrelated letter
`unlockDate` hits):

```bash
rg -n "LockService|LockRepository|LockSettingsModel|isLockEnabled|hasPasscode|autoLockTimeout|lockOnTabHide|unlockProofHash|withink-unlocked|withink_lock_enabled|withink_encrypted_master_key|PIN_KDF_ITERATIONS|UNLOCK_HEADER_NAME" apps packages
```

Manual flows:

1. Sign in as a ZK account → Diary Password screen appears on reload; no PIN
   screen, no "Enable Diary Lock" anywhere.
2. Settings → Privacy & security: only sign-in password + encryption.
3. ZK setup (new account) completes without PIN fields; recovery key works.
4. Change Diary Password and recovery key still succeed (proof moved).
5. Upload, view, and export media; export ZIP downloads.
6. Sign out/in; no unlock cookie is required.
7. Mobile: security settings show Diary Password + biometrics only; bootstrap
   response has no `lock`; media/export work without a token.
8. Legacy ZK account with an unbound proof: the one-time email verification
   card still appears, binds into `masterKeyProofHash`, and disappears.

## 9. Rollback

- Revert the implementation commit. The `locksettings` collection and its
  `unlockProofHash` remain until §6.3's drop, so the old code can be restored.
- The proof migration only copies; it never clears the source field.
- If the lock must come back after the drop, users will re-create PINs; ZK
  content access is unaffected because the Diary Password is independent.

## 10. Prompt to send

Copy everything inside the block below into a new agent session.

```text
Implement internal-docs/REMOVE_DIARY_LOCK_PLAN.md end to end.

Scope: remove the Diary Lock (PIN) feature completely from the web app, the
Expo mobile app, the server, and shared packages. Keep zero-knowledge
client-side encryption and the Diary Password gate working exactly as they are.
Do not remove login/auth, media/export endpoints, letters unlock dates, or
mobile biometric unlock.

Critical: LockSettings.unlockProofHash also authorizes Diary Password rotation,
recovery-key changes, and recovery flows. Move that hash to
ClientEncryptionSettings.masterKeyProofHash and update every encryption action
to use it. Do not drop the proof checks.

Follow the plan in order (contracts/core -> schema+migration -> server ->
web -> mobile -> tests -> docs). Delete the lock-only files listed in section
4.1. Remove the server session gate (cookie, /api/unlock, X-Withink-Unlock,
isSessionUnlocked/isRequestUnlocked/isUnlockedForRequest) and the UI gates
(LockScreen, LockSetupOnboarding, LockChangeDialog, useLockTimer, PIN prompts,
Diary Lock settings). Do not drop the locksettings collection; write the
migration script and run it dry-first.

Constraints:
- Match existing code style; no new dependencies.
- Update tests as listed; do not leave skipped/todo tests.
- Update marketing/docs copy listed in 4.7.
- Add a PROJECT_STATE.md entry per internal-docs/CLAUDE.md.
- Run every command in section 8 and the grep gates. Report exact results.
- If any step is ambiguous, choose the option that preserves ZK encryption
  security and say what you chose.

Deliver: a summary of files deleted/moved/changed, migration output, test and
build results, grep-gate output, and any remaining risks.
```

---

## Appendix A — Storage keys and cookies

| Kind | Name | Action |
| --- | --- | --- |
| Mongo collection | `locksettings` | migrate proof, keep 1 release, then drop |
| Mongo field | `locksettings.unlockProofHash` | copy to `clientencryptionsettings.masterKeyProofHash` |
| Redis | `lock:<userId>:settings` | TTL 1 h; optional unlink |
| Redis | `lock:reset:<userId>` | TTL 15 min |
| Redis | `ratelimit:lock:*` | TTL |
| Cookie | `withink-unlocked` | stop reading; expires ≤8 h |
| localStorage | `withink_lock_enabled` | remove once on boot |
| localStorage | `withink_encrypted_master_key` | remove once on boot |
| sessionStorage | `withink_pin_setup_dismissed` | remove once on boot |
| SQLite (mobile) | `LocalProfile.lock` | stop writing; tolerate old rows |
| HTTP header | `x-withink-unlock` | stop sending/accepting |
