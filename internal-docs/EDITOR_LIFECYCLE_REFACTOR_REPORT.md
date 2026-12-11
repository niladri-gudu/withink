# Editor Lifecycle Refactor (D1) — Final Report

Date: 2026-12-11 · Branch `dev` · HEAD `b37b7a3` (unchanged)
Working tree: uncommitted, as it was at session start. Nothing committed,
pushed, or deployed.

Companion documents:

- `internal-docs/EDITOR_LIFECYCLE_DESIGN.md` — the transition inventory and
  module contract this report verifies against.
- `internal-docs/WITHINK_FINAL_TRANSFORMATION_LEDGER.md` — Phase 3 rows.

---

## 1. Original architecture

`journal-editor-shell.tsx` was a single 1,715-line client component with 15
React effects. It simultaneously owned:

- load resolution and its commit/repaint rules,
- editor-instance readiness and selection,
- autosave input derivation (through `useAutoSave`),
- sync status, conflict display, and blocked retry,
- zen chrome, scroll rule, ambient audio, typewriter clicks, Escape,
- day navigation, prefetch, and Alt+arrow shortcuts,
- notebook filing, cloud restore, read mode, copy/export/print,
- keyboard shortcuts and page markup.

The async resolver (`services/editor-load.ts`), autosave hook, cache service,
sync service, and encryption provider were already sound. The problem was
**ownership**: the component coordinated them, so its correctness depended on
refs and effects that could only be tested through the whole screen.

## 2. Actual lifecycle state machine

The load lifecycle is now `features/journal/lib/editor-lifecycle.ts`:

```ts
type LoadStatus = "unresolved" | "resolved" | "failed";
interface EditorLoadState { date; attempt; status; failure }
type Event = navigate | retry | resolved | failed   // all carry date/attempt
```

Transitions (deterministic, no I/O):

| State | Event | Result |
| --- | --- | --- |
| any | `navigate(otherDate)` | reset to unresolved, attempt 0 |
| any | `navigate(sameDate)` | identity (no churn) |
| any | `retry(date)` | attempt + 1, unresolved, failure cleared |
| unresolved/failed | `resolved(date, attempt)` | resolved, failure cleared |
| resolved | `resolved(date, attempt)` | identity (deduped) |
| any | `resolved/failed` with stale `(date, attempt)` | ignored |
| unresolved | `failed(date, attempt)` | failed + failure |
| resolved | `failed(...)` | ignored — visible content wins |

Selectors: `isLoadResolved`, `isLoadUnresolved`,
`canSafelySave(state, editorReady, masterKeyAvailable)`, `describeLoadFailure`.

The commit/repaint decision is a second pure module,
`features/journal/lib/editor-resolution.ts`:

```ts
decideResolutionTarget({ hasLiveEditor, duplicatePayload, documentUntouched })
  -> "mount" | "repaint" | "skip"
```

## 3. Module boundaries

| Module | Responsibility |
| --- | --- |
| `lib/editor-lifecycle.ts` | reducer, selectors, failure copy |
| `lib/editor-resolution.ts` | mount/repaint/skip decision, payload signature |
| `lib/editor-prompt.ts` | blank-page prompt selection |
| `services/editor-load-port.ts` | cache/crypto port + cold-device fetch + cache ingest |
| `hooks/use-editor-document.ts` | load effect, document state, editor readiness, retry, bounded wait |
| `hooks/use-notebook-filing.ts` | notebook options + filing target |
| `hooks/use-cloud-restore.ts` | corrupt-copy restore dialog/action |
| `hooks/use-editor-chrome.ts` | zen reveal, mobile inert isolation, scroll rule, ambient/typewriter, Escape |
| `hooks/use-day-navigation.ts` | adjacent days, prefetch, Alt+←/→ |
| `hooks/use-editor-shortcuts.ts` | Cmd+/ and Cmd+. |
| `hooks/use-editor-page-actions.ts` | read mode, copy, export, print |
| `components/editor/editor-top-bar.tsx` | top-row markup |
| `components/editor/editor-document-view.tsx` | writing column + document states |
| `components/editor/editor-surface-style.tsx` | shell-owned editor CSS (no head effect) |
| `components/editor/scroll-rule.tsx` | scroll hairline |
| `components/journal-editor-shell.tsx` | composition only |

`useAutoSave`, `journalSyncService`, `diaryCacheService`, and the encryption
provider were not rewritten; their contracts are unchanged.

## 4. State ownership

| State | Before | After |
| --- | --- | --- |
| load status / failure / attempt | shell state + refs | reducer in `useEditorDocument` |
| title / mood / decrypted content / snapshot | shell state | `useEditorDocument` |
| editor instance / readiness / selection / block state | shell state + refs | `useEditorDocument` (instance tagged by date) |
| autosave status | `useAutoSave` | unchanged |
| sync state / blocked reason | `useSyncStatus` | unchanged |
| conflict | `useDateConflicts` | unchanged |
| notebook options / filing | shell effect + state | `useNotebookFiling` |
| restore dialog | shell state + callback | `useCloudRestore` |
| zen / scroll / ambience / shortcuts | shell effects | `useEditorChrome`, `useEditorShortcuts` |
| day navigation / prefetch | shell effects | `useDayNavigation` |
| read/copy/export/print | shell callbacks | `useEditorPageActions` |
| focus/typewriter/ambient preferences | `useEditorPreferences` | unchanged |

Duplicated state removed: `resolvedForDate`, `readyForDate`, `failure`,
`retryToken`, `stalledFor`, `loaderLabelFor`, `editorContent`,
`decryptedContent`, and the editor/selection refs no longer exist in the shell.

## 5. Async cancellation model

- **Load**: effect `cancelled` flag + reducer `(date, attempt)` guard. A
  response from a superseded retry or another date cannot commit.
- **Cold-device fetch**: same guard; its cache ingest is fire-and-forget and
  re-checks the pending queue before writing.
- **Autosave**: single-flight; a save for a previous date may not clear the
  new date's baseline (`payload.date === lastDateRef.current` guard).
- **Sync**: service-level single-flight and coalescing.
- **Conflict preview**: effect `cancelled` flag.
- **Cloud restore**: dialog-local `restoring`; refuses when a sync item exists.
- **Timers**: every timer is cleared by its effect cleanup.

## 6. Save and sync behavior

Unchanged by design:

- Encrypted accounts persist atomically to IndexedDB, mark the date pending,
  and request a background push. The cloud write never blocks the local one.
- Legacy accounts use the direct server action with a 25 s timeout.
- The write path is gated by `canSafelySave` (definitive resolution + mounted
  editor + key when encrypted) and re-checked inside `persist`.
- Failures retry with capped backoff (5 s → 60 s); a missing key retries every
  30 s and flushes immediately when the key returns.
- Sync states remain `synced | pending | blocked`; terminal rejections are
  honest and require an explicit retry.

## 7. Lock and account-switch behavior

- Lock removes the master key. The resolved document stays visible, and
  `canSafelySave` becomes false, so no write can proceed. A keyless
  re-resolution returns `loading` and never replaces visible content.
- Account switch / sign-out unmounts the route. Every hook is per-mount; the
  autosave unmount flush runs under the old key; caches are keyed by the
  master key. No cross-account state is reachable.
- A day switch can never render a previous date's destroyed TipTap instance:
  the mounted editor is tagged with its date and derived to `null` until the
  new date's editor reports ready.

## 8. Conflict handling

Unchanged: `useDateConflicts` + `ConflictCard` preview both encrypted versions
and resolve explicitly (`local`/`remote`). A pull never overwrites a
locally-pending edit; a newer remote version is never silently discarded.

## 9. Tests added

| File | Tests | Covers |
| --- | --- | --- |
| `lib/editor-lifecycle.test.ts` | 20 | reducer transitions, stale `(date, attempt)` (E5), failure-after-success, selectors (E2/E3), failure copy |
| `lib/editor-resolution.test.ts` | 6 | mount/repaint/skip, duplicate payloads, edited-document protection (E5) |
| `hooks/use-editor-document.test.ts` | 9 | commit, stale attempt, failure→retry (E9), untouched-only repaint, title-touched, empty-day writability, failed-load non-writability, lock keeps content but closes writes (E3), date switch hides the previous instance |
| `hooks/use-auto-save.test.ts` (added) | 2 | older-date save completion does not clear the new date's edits (E1/E4); unmount flush (E7) |

Journal feature suite: **219/219** (was 182). App suite: **646/646**.

## 10. Verification results

Static:

- `tsc --noEmit` — clean.
- ESLint over every changed/new file — clean (pre-existing `use-auto-save`
  exhaustive-deps warnings remain; no new warnings).
- No core/mobile changes; those packages were not modified.

Unit: 646/646 across 89 files (app).

E2E (Playwright, production build, isolated local Mongo):

- First full run: **61 passed / 4 failed / 1 skipped**.
- Failure triage:
  1. `read-and-actions` and `day-navigation` — **product regression found and
     fixed.** React Compiler memoized `editorInstance?.commands` as a render
     dependency; TipTap's `commands` getter throws on a destroyed instance
     after a day switch. Fixed by tagging the mounted editor with its date
     (derived `null` on navigation) and moving command access into a stable
     callback. Both specs now pass.
  2. `legacy-recovery-migration` and `new-device-recovery` — **test race.**
     Timestamped diagnostics showed the test navigated 30–40 ms after the last
     keystroke, inside the editor's 400 ms snapshot + 1.5 s save debounce; an
     earlier mood/title save made `waitForSaved` resolve immediately. The app's
     save timing is unchanged, and an async IndexedDB write cannot be
     guaranteed during a hard navigation. Fixed in the test helpers only:
     `writeEntryAndAwaitCloud` blurs the editor (flushes the snapshot), then
     waits for the server row's `updatedAt` to advance before the caller can
     navigate. All content assertions remain.
- Targeted reruns after the first fixes: **10/10** across the four specs.
- Second full run: **63 passed / 2 failed / 1 skipped**.
  - `legacy-recovery-migration` failed with the same body-loss race; the
    shared helper above was applied to it (it had only been applied to the
    sibling spec).
  - `idb-faults` "an aborted transaction" failed to observe "Save failed"; it
    passes when run alone (42.5 s) and in the first full run, so it is
    classified as an environment/timing flake in the fault-injection harness,
    not a lifecycle regression.
- Targeted rerun of both recovery specs + all `idb-faults`: **12/12 passed**.
- **Final full run on the final code: 65 passed / 0 failed / 1 skipped**
  (51.2 min, exit 0). The one skip is the pre-existing conditional
  `backup-restore-recovery` fixture skip, not a disabled failure.

Manual behavior review was not performed against a live browser in this
session; the E2E journeys above exercise the same paths (open, edit, autosave,
navigation, lock, account switch, conflict, recovery, abrupt close).

## 11. Shell line count

| | Lines | Effects |
| --- | --- | --- |
| Handoff baseline | 1,732 | 18 |
| Session start | 1,715 | 15 |
| Final | **405** | **0** |

The remaining file is composition plus JSX: it wires nine hooks and renders
the top bar, document view, dock, and dialogs. The two presentational
components receive values; they own no async logic.

## 12. Effects before and after

The shell has **zero** `useEffect` calls. The effects themselves were not
deleted; they moved to owners with narrower dependencies:

| Owner | Effects |
| --- | --- |
| `useEditorDocument` | load resolution, stall timer, loader-label timer |
| `useEditorChrome` | zen timer, inert isolation, typing reveal, scroll rule, Escape, ambient, typewriter |
| `useDayNavigation` | prefetch, Alt+arrows |
| `useEditorShortcuts` | Cmd+/ Cmd+. |
| `useNotebookFiling` | local notebook seed |
| `useAutoSave` / `useDateConflicts` / `useEditorCaretGuard` / preferences | unchanged |

The head-injected editor CSS became a rendered `<style>` element, removing one
imperative effect.

## 13. Remaining limitations

- `useEditorDocument` is 438 lines. It has one responsibility (document
  lifecycle) and its pure decisions are extracted, but it is the largest hook.
  A future split could separate editor-instance/selection from load resolution
  if the ref sharing can be simplified.
- The reducer models the load phase, not a single global editor state
  (`saving`/`conflict`/`locked` remain owned by their existing services). This
  was deliberate: autosave and sync already have proven state machines, and
  folding them in would have changed their contracts.
- The day-navigation key is `key={date}` on the route element; the lifecycle
  also handles an in-place date change defensively. Both paths are covered.
- `new-device-recovery` still contains a pre-existing retry for cold editor
  mounts on device A (documented in the spec); the D1 fix adds a second
  synchronization for the save window, not a weaker assertion.
- The full E2E suite takes ~1 hour on this machine; the two recovery specs are
  the slowest (multi-context, multi-entry journeys).

## 14. Git and working-tree state

- Branch `dev`, HEAD `b37b7a3` — unchanged.
- No commits, pushes, or deployments.
- All pre-existing working-tree changes preserved. D1 touched:
  - modified: `journal-editor-shell.tsx`, `use-auto-save.test.ts`,
    `writing-stats.tsx` (exported type only), `e2e/helpers/app.ts`,
    `e2e/recovery/new-device-recovery.spec.ts`,
    `e2e/recovery/legacy-recovery-migration.spec.ts`
  - new: the modules and tests listed in §3 and §9,
    `internal-docs/EDITOR_LIFECYCLE_DESIGN.md`, this report.
- No production database was read or written; E2E uses its isolated local
  Mongo container and synthetic accounts.
