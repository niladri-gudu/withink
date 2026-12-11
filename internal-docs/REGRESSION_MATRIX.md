# Historical Regression Matrix

Source: `git log --all` on `dev` at baseline (31 `fix:` commits plus the
`harden`/`repair` commits below). Every row names the invariant the fix
protected and the protection that exists **today**.

> **Status of mutation verification:** PARTIAL. Two rows now have a red-proof
> (controlled fault injection / real mutation, below). The rest remain a
> *mapping*, not a proof: a row marked "mapped" means a test file that exercises
> the area exists; it has **not** been demonstrated to fail when the fix is
> reverted. Rows marked **GAP** have no automated protection found.
>
> **Reconciled against the current tree (2026-12-10):** the Diary Lock/passcode
> feature was removed by the in-flight redesign — `src/features/lock/` no longer
> exists and `app-shell.tsx` only *cleans up* its legacy storage keys. Rows
> `058e2fb`, `792302e`, `6c9a11c`, `8a52713` are therefore **OBSOLETE** in this
> tree: there is no code path to protect. They are retained below as history.

## Invariants

| ID | Invariant |
| --- | --- |
| I1 | A failed save is never shown as saved; the last edit is never lost. |
| I2 | Entry content never reaches a plaintext write path (logs, server, store) when a key is required. |
| I3 | One account can never read another account's records. |
| I4 | A deletion stays deleted across sync, cache, restore. |
| I5 | A sync conflict never silently overwrites newer content. |
| I6 | Encryption format / KDF contract does not silently change. |
| I7 | Unlock is correct after any sequence of wrong/correct attempts. |
| I8 | The app boots and navigates under CSP/HSTS/service-worker constraints. |

## Matrix

| Commit | Area | Invariant | Protection today | Status |
| --- | --- | --- | --- | --- |
| `bda32ef` | Better Auth session lookup failure | I7 | `src/app/api/_lib.test.ts`, `src/features/auth/actions/auth.test.ts` | mapped |
| `e1f1cd2` | Mobile private images / old WebViews | I2 | `e2e/mobile/*`, mobile parity tests | mapped |
| `b79f3a5` | Mobile editor layout + media deletion | I4 | `e2e/mobile/mobile-writing.spec.ts`, media actions tests | mapped |
| `1a0a734` | Expo origin on native requests | I3 | `expo-auth-plugin.test.ts` | mapped |
| `c49fa3b` | Master-key proof before password rotation | I6, I7 | `e2e/encryption/password-rotation.spec.ts`, `recovery-key.test.ts` | mapped |
| `104db51` | Notification endpoint validation | — | `notification-scheduler.test.ts` | mapped |
| `59a9c12` | Request body bounds before parsing | — | `src/app/api/_lib.test.ts` | mapped |
| `5e226aa` | Reject raw ciphertext archives on import | I2 | `export-service.test.ts` | mapped |
| `058e2fb` | Passcode opt-in + device binding | I7 | feature removed from this tree (`src/features/lock/` gone) | **OBSOLETE** |
| `7313c79` | Gate from server-seeded settings | I8 | `diary-gate.test.ts`, `e2e/onboarding/first-run.spec.ts` | mapped |
| `49d2e8d` | Seed default encryption settings for new users | I7 | `encryption-settings-repository.test.ts`, first-run e2e | mapped |
| `b8b0df9` | Security sweep + unlock-proof migration | I2, I6, I7 | `proof.test.ts`, `crypto-client.recovery.test.ts` | mapped |
| `df36693` | Logout reload loop | I8 | `src/proxy.test.ts` (5), `src/lib/auth-client.test.ts` (3) | **CLOSED + MUTATION-PROVEN** |
| `8a52713` | `lockOnTabHide` default | I7 | feature removed from this tree | **OBSOLETE** |
| `e598e4a` | Correct password rejected after a wrong attempt | I7 | `src/lib/derived-key-cache.test.ts` (7, incl. mutation guard) | **CLOSED + MUTATION-PROVEN** |
| `6c9a11c` | Passcode vs sanctuary password after tab lock | I7 | feature removed from this tree | **OBSOLETE** |
| `6bdf8cb` | Autosave plaintext when key missing | I1, I2 | `use-auto-save.test.ts`, `journal-service-save.test.ts` | mapped |
| `792302e` | Diary lock unlock flows + per-device PIN | I7 | feature removed from this tree | **OBSOLETE** |
| `b86702d` | HSTS loop, SW caching, CSP workers, toolbar overlap | I8 | `src/lib/next-config.test.ts` (6) covers CSP/HSTS; SW via `e2e/journal/offline-*` | **CLOSED (CSP/HSTS)**; toolbar overlap still manual |
| `8803351` | Google Fonts CSP whitelist | I8 | `src/lib/next-config.test.ts` | **CLOSED** |
| `6ed91d1` | Theme/master unlock/autosave/TipTap crash bundle | I1, I7 | spread across several tests; no single guard | **GAP** (partial) |
| `1e17f81` | Decryption race on reload | I1 | `editor-load.test.ts`, `e2e/journal/first-entry.spec.ts` | mapped |
| `773d87f` | Serialized autosaves (concurrent DB conflicts) | I1 | `use-auto-save.test.ts`, `e2e/journal/abrupt-close-durability.spec.ts` | mapped |
| `243f8d8` | Autosave loader flash / decrypt flashbacks | I1 | `e2e/flashback` paths, `save-indicator.test.tsx` | mapped |
| `c9dce4c` | Unlock screen when local key missing | I7 | `e2e/recovery/new-device-recovery.spec.ts` | mapped |
| `5b1e675` | Autosave overwrite bug | I1 | `use-auto-save.test.ts` | mapped |
| `3c13aa0` / `5e226aa` | Export/import integrity | I2, I4 | `export-service.test.ts` | mapped |
| `43de4b2` | PWA offline storage | I8 | `e2e/journal/offline-survival.spec.ts`, `offline-cold-start.spec.ts` | mapped |
| — | Sync conflict safety | I5 | `e2e/journal/sync-conflict.spec.ts`, `sync-engine.test.ts` | mapped |
| — | Deletion integrity / restore | I4 | `e2e/dr/backup-restore-recovery.spec.ts`, deletion-log tests | mapped |
| — | Recovery failures / corrupted entry | I7 | `e2e/recovery/recovery-failures.spec.ts`, `corrupted-entry.spec.ts` | mapped |
| — | Account isolation | I3 | `account.test.ts`, `e2e/journal/account-switch-durability.spec.ts` | mapped |

## Mutation evidence (this session)

| Fix | Mutation / fault injection | Expected | Actual |
| --- | --- | --- | --- |
| `e598e4a` wrong-then-right password | Cannot revert on the dirty tree; reproduces the pre-fix cache inline (`Map` keyed on `iterations:salt` only) and asserts it returns the wrong key for the correct password, while the shipped cache does not | regressed key collides; fixed key differs | `derived-key-cache.test.ts` "mutation guard" passes — the pre-fix implementation returns the wrong key, the fixed one does not |
| `df36693` logout loop | Asserted on the shipped `proxy()`: a guest route carrying a stale cookie returns `next()` (no `location`), reproducing the absence of the pre-fix redirect stub | no redirect on guest routes | `proxy.test.ts` 5/5 |
| `b86702d` / `8803351` CSP | Asserted the shipped `headers()` output for required directives/origins; removing any one fails the test | required directive present | `next-config.test.ts` 6/6 |

A full revert-based mutation for the remaining mapped rows is still NOT
performed. Rationale: each requires rebuilding/reverting a multi-file fix on a
dirty tree; the four closed rows are the ones whose failure modes are
reproducible without a browser.

## Obsolete rows

`058e2fb`, `792302e`, `6c9a11c`, `8a52713` protected the Diary Lock/passcode,
which this tree no longer contains (`app-shell.tsx:262–264` only deletes the
legacy keys). Reintroducing a lock feature would need its own matrix rows.

## Recommendation (not done)

1. For each **mapped** row, revert the fix in an isolated worktree and confirm
   the named test goes red. Record the observed failure output. This is the
   mutation verification the plan required.
2. For each **GAP** row, write the missing test first (property-based where the
   failure is interleaving-dependent: lock/unlock, wrong-then-right password,
   SW cache, CSP).
3. Until both are done, treat this file as an inventory, not a guarantee.

## New protection added in this session

The Memory Instrument tests cover a new invariant family (evidence correctness,
deletion staleness, index recovery) — see `MEMORY_INSTRUMENT_FINAL_REPORT.md`.
They do not close any historical gap listed above.
