# Editor Lifecycle Design (D1)

Status: implementation contract for the D1 editor lifecycle refactor.
Derived from the shipped code at `b37b7a3` (branch `dev`), not from intent.

Files read for this document:

- `apps/app/src/features/journal/components/journal-editor-shell.tsx` (1,715 lines, 15 effects)
- `apps/app/src/features/journal/hooks/use-auto-save.ts`
- `apps/app/src/features/journal/services/editor-load.ts`
- `apps/app/src/features/journal/services/diary-cache-service.ts`
- `apps/app/src/features/journal/services/journal-sync-service.ts`
- `apps/app/src/features/journal/hooks/use-sync-status.ts`
- `apps/app/src/features/journal/hooks/use-editor-preferences.ts`
- `apps/app/src/features/journal/components/sync-conflict-card.tsx`
- `apps/app/src/app/(app)/entries/[date]/page.tsx`
- `apps/app/src/features/journal/components/encrypted-entry-gate.tsx`
- `apps/app/src/providers/encryption-provider.tsx`

---

## 1. Mount topology (what actually remounts)

The entry route renders the shell with `key={date}`:

```tsx
<JournalEditorShell key={date} date={date} ... />
```

Consequences, verified against the code:

- A day-to-day navigation **unmounts** the old shell and mounts a new one. The
  old shell's `useAutoSave` unmount cleanup performs the best-effort flush.
- Within one mount, `date` is stable. The same shell is **re-resolved** when:
  - the encryption provider seeds (`encryptionSettingsSeeded` flips),
  - the master key arrives (unlock) or disappears (lock),
  - the route props change on a streamed RSC refresh (`initialTitle`,
    `initialContent`, `initialNotebookId`),
  - the user presses "Try again" (`retryToken`).
- `useEditorPreferences` is device state and survives because it reads/writes
  `localStorage`; it is re-created with the shell.

Therefore the lifecycle's job is not "handle navigation" so much as
**"never let an older resolution for the same entry replace a newer one, and
never write without a definitive resolution."**

---

## 2. Loading

### 2.1 Inputs

`loadEditorContent(facts, port)` is a pure async resolver. Facts:

| fact | source |
| --- | --- |
| `seeded` | `encryptionSettingsSeeded` from `useEncryption` |
| `isClientEncrypted` | same provider |
| `masterKey` | same provider |
| `date`, `initialTitle`, `initialContent`, `initialNotebookId` | route props |

Port: `getLocalDocument` (cache, strict), `decryptText`, `onDecryptError`,
optional `fetchEntry` (cold-device server fetch that also ingests into cache).

### 2.2 Outcomes

`loading` — the seeding/keyless window. Nothing may be committed; spinner.
`success_existing_entry` / `success_empty_entry` — the only writable outcomes.
`decryption_error` / `invalid_content` / `fetch_error` / `locked` — errors.

### 2.3 Observed transition table

| Current state | Event | Result |
| --- | --- | --- |
| any | facts not seeded, or ZK without key | `loading`; state unchanged |
| unresolved | writable outcome, no live editor | commit title/mood/notebook/content; `resolved(date)` |
| unresolved | writable outcome, live editor, document untouched since mount | repaint body + commit untouched title/mood/notebook; `resolved(date)` |
| unresolved | writable outcome, live editor, document edited | keep editor and input; `resolved(date)` (autosave stays enabled) |
| resolved | writable outcome with identical `contentJson` | dedupe: no state change |
| resolved | writable outcome with different `contentJson` | same commit rules as above |
| unresolved | error outcome | `failed(date, failure)`; autosave stays off |
| resolved | error outcome | **ignored** — the visible, already-loaded entry stays |
| any | promise rejection | same as `failed`, unless already resolved for this date |

Guards that make this safe:

- `cancelled` flag in the effect: a resolution from a superseded effect run is
  dropped.
- `loadDateRef` / `loadedDateRef`: a resolution for a different date is dropped.
- `appliedJsonSigRef`: identical payloads do not churn state.
- `consumedDocSignatureRef`: a mounted editor is only repainted while its live
  document still equals the mount-time snapshot.
- `titleTouchedRef` / `moodTouchedRef`: user input beats a re-resolution.

### 2.4 Bounded wait

Two timers run only while `unresolved`:

- after 1.5 s: `loaderLabelFor` → show "Unsealing this page…";
- after 12 s: `stalledFor` → replace the passive spinner with an explicit
  "unlock or retry" panel.

Both are keyed by `stallSignature = date:retryToken:encrypted:hasKey:seeded`, so
a retry or a day change clears them without a state-reset effect.

---

## 3. Saving

`useAutoSave` owns scheduling and persistence. The shell only derives its input
and the two gates:

```ts
canSafelySave = loadResolved && editorReady && masterKeyAvailable
```

`useAutoSave` is called with `(data, 1500, canSafelySave, canSafelySave, getLiveData)`.

### 3.1 Observed transition table

| State | Event | Result |
| --- | --- | --- |
| idle | data differs from baseline | dirty, debounce 1.5 s |
| debounce | timer fires | `saving`; one in-flight save |
| saving | another edit arrives | `pending`; no parallel save |
| saving | save resolves, newer data exists | baseline = saved payload, stays dirty, follow-up save |
| saving | save resolves, no newer data | `saved` → `idle` after 2 s |
| saving | local persist throws / server error | `error`; retry with capped backoff (5 s → 60 s) |
| any | `safeToWrite === false` | persist returns `blocked`; no timer retry |
| any | ZK and no master key | `locked`; retry every 30 s; immediate flush on key arrival |
| any | date changes | previous date's newest payload is flushed before reset |
| hidden / pagehide | — | live editor read synchronously, then flush |
| unmount | — | live snapshot flushed best-effort |

### 3.2 Invariants preserved

- A save that completes after a date switch may not clear the new date's dirty
  flag (`payload.date === lastDateRef.current` guard).
- No write when `safeToWrite` is false, including a blank overwrite after a
  failed load.
- ZK + missing key never reaches the server or a plaintext store.
- `notebookId` is carried but is not part of dirtiness (re-filing is explicit).

---

## 4. Sync and conflict

- `journalSyncService` is a single-flight, coalescing background service.
  `useAutoSave` calls `markPending(date)` + `requestPush(key)` after a durable
  local write.
- `useSyncStatus(date)` / `useSyncBlockedInfo(date)` are
  `useSyncExternalStore` views. States: `synced | pending | blocked`.
- `useDateConflicts(date)` subscribes to sync notifications and reads
  `diaryCacheService.getConflicts()`. The `ConflictCard` previews both versions
  and resolves explicitly (`local` or `remote`).
- Conflict policy is unchanged: both encrypted versions survive until the user
  chooses; a pending local edit is never overwritten by a pull.

---

## 5. Lock, account change, cleanup

- Lock is `masterKey → null` in the provider. In-flight autosave sees
  `masterKey` missing and reports `locked`; it keeps the payload dirty and
  retries. A re-resolution returns `loading` (keyless) but a resolved editor
  keeps showing content (no `failure`), matching the current shell.
- Sign-out / account switch unmounts the route (provider + route teardown).
  The autosave unmount flush runs under the old key; no cross-account state is
  reachable because every hook is per-mount and the caches are keyed by
  `masterKey`.
- Unmount clears: zen timers, scroll listener, keydown listeners, ambient
  audio, load stall timers, autosave timers, conflict subscription.

---

## 6. Typed lifecycle model

The load lifecycle is modeled as a small deterministic reducer in
`features/journal/lib/editor-lifecycle.ts`.

```ts
type LoadStatus = "unresolved" | "resolved" | "failed";

interface EditorLoadState {
  date: string;      // the entry this lifecycle targets
  attempt: number;   // explicit retry generation
  status: LoadStatus;
  failure: LoadFailureState | null;
}

type EditorLoadEvent =
  | { type: "navigate"; date: string }
  | { type: "retry"; date: string }
  | { type: "resolved"; date: string; attempt: number }
  | { type: "failed"; date: string; attempt: number; failure: LoadFailureState };
```

Transition rules (all deterministic, no side effects):

1. `navigate` to a different date resets to `unresolved`, attempt 0. The same
   date is a no-op.
2. `retry` only for the active date: attempt + 1, `unresolved`, failure cleared.
3. `resolved` only for the active `(date, attempt)`: status `resolved`,
   failure cleared. Otherwise ignored (stale response).
4. `failed` only for the active `(date, attempt)` **and** while unresolved:
   status `failed`. A failure after a success is ignored, so a transient
   re-resolve error cannot replace visible content.

Derived selectors:

```ts
canSafelySave = status === "resolved" && editorReady && masterKeyAvailable
isUnlocked    = status === "resolved" && decryptedContent !== null
unresolved    = status === "unresolved"
```

The reducer never performs I/O, encryption, or persistence. The hook around it
owns the async effect and commits UI state.

### 6.1 Commit/repaint decision (pure)

Extracted from the inline effect so it is testable without React:

```ts
type ResolutionTarget = "mount" | "repaint" | "skip";

decideResolutionTarget({
  hasLiveEditor,
  duplicatePayload,      // contentJson signature === last applied
  documentUntouched,     // live getJSON() === mount-time signature
}) : ResolutionTarget
```

- no live editor → `mount`
- duplicate payload → `skip`
- live editor untouched → `repaint`
- live editor edited → `skip` body (title/mood commit still governed by the
  touched refs)

---

## 7. Module boundaries (target)

| Module | Owns | Does not own |
| --- | --- | --- |
| `lib/editor-lifecycle.ts` | reducer, selectors, failure types | I/O, React |
| `lib/editor-resolution.ts` | commit/repaint decisions | I/O, React |
| `lib/editor-prompt.ts` | blank-page prompts | UI |
| `services/editor-load-port.ts` | fetch port wiring + cache ingest | React |
| `hooks/use-editor-document.ts` | load effect, document state, editor readiness, retry, stall timers | chrome, navigation |
| `hooks/use-notebook-filing.ts` | notebook options + filing target | saving |
| `hooks/use-cloud-restore.ts` | corrupt-copy restore dialog + action | load resolution |
| `hooks/use-editor-chrome.ts` | zen reveal, inert isolation, scroll rule, ambient, typewriter, Escape | document |
| `hooks/use-day-navigation.ts` | adjacent days, prefetch, Alt+←/→ | document |
| `hooks/use-editor-shortcuts.ts` | Cmd+/ and Cmd+. | document |
| `hooks/use-editor-page-actions.ts` | read mode, copy, export, print | persistence |
| `components/editor/editor-surface-style.tsx` | shell-owned editor CSS | lifecycle |
| `components/editor/editor-top-bar.tsx` | top-row markup | state |
| `components/editor/editor-document-view.tsx` | writing column + document states | state |
| `components/editor/scroll-rule.tsx` | scroll hairline | state |
| `components/journal-editor-shell.tsx` | composition + wiring | async coordination, markup regions |

### 7.1 Shipped result

`journal-editor-shell.tsx`: **405 lines / 0 effects** (was 1,715 / 15 at
session start; 1,732 / 18 at the original handoff). The two remaining
presentational components receive values from the hooks and own no async
logic.

The mounted editor is stored with the date it belongs to and derived to `null`
for any other date. This is not cosmetic: TipTap's `commands` getter throws on
a destroyed instance, and a day switch destroys the previous editor. Command
access in JSX is therefore replaced by a stable callback that reads the live
ref at click time.

`useAutoSave`, `journalSyncService`, `diaryCacheService`, and the encryption
provider keep their current responsibilities and contracts.

---

## 8. Cancellation model

| Async operation | Cancellation |
| --- | --- |
| load resolution | effect `cancelled` flag + reducer `(date, attempt)` guard |
| cold-device fetch | same; its cache ingest is fire-and-forget and checks the queue |
| autosave persist | single-flight; no abort, but date guard prevents cross-date baseline writes |
| background sync | service-level single-flight + coalescing |
| conflict preview | effect `cancelled` flag |
| cloud restore | dialog-local `restoring` flag; refuses if a sync item exists |
| timers | every timer is cleared on its effect cleanup |

---

## 9. What this refactor must not change

- Cipher formats, KDF parameters, storage schema, sync wire contracts.
- Repository/encryption boundaries: the lifecycle calls them, never bypasses.
- Conflict semantics and the "both versions survive" rule.
- Autosave's data-loss protections.
