# Batch 6.6 — Final Verification Closure Report

Date: 2026-12-04
Branch: `dev` (HEAD unchanged: `b37b7a3`)
Scope: close the December 4 acceptance-audit verification gaps identified in
`BATCH_6_5_REPORT.md`: physical devices, >24-result search pagination,
browser-level IndexedDB faults, automated accessibility, sign-out durability,
and the offline promise.

No product development cycle was opened. No architecture, encryption,
recovery, sync, entitlement, or design-system change was made. No commit,
push, deployment, reset, checkout, clean, or stash occurred.

---

## A. Executive summary

Batch 6.6 closes every remaining automated verification gap except physical
hardware.

- **Search pagination beyond 24 results is now browser-verified** with 30
  encrypted entries (25 title matches, 5 body matches): page one shows 24, Show
  more reveals all 30 with no duplicates, ranking is stable across the page
  boundary, the oldest page is reachable, and the ZK query never reached the
  network, URL, or browser storage.
- **Browser-level IndexedDB fault injection is implemented and passing 6/6.**
  It found and fixed three real defects that fake-indexeddb could not expose:
  a rejected database open permanently poisoned the connection cache; the ZK
  timeline's recovery row was unreachable (skeletons forever) when a read
  failed; and the sync readout claimed "synced" while the encrypted queue was
  unreadable.
- **Automated axe-core checks** now run over the marketing site, auth, diary
  setup, recovery key, dashboard, editor, search dialog, settings, the
  delete-account dialog, and the mobile dock/More/editor. Serious and critical
  violations were fixed. Three moderate best-practice findings remain and are
  listed below.
- **Sign-out durability passes**, as do account-switch durability and the
  account-scoped appearance journeys.
- **Offline behavior is verified** for visited pages (cold launch, refresh,
  PWA-style relaunch, reconnection) and for a never-visited date (the honest
  "hasn't been opened on this device yet" card, never an empty diary).
  Overclaiming offline copy was corrected across six patterns / seven files.
- **Physical Android and iOS verification is BLOCKED**: no device is attached
  and the host is Windows with no iOS/Safari tooling. No emulator result is
  presented as hardware evidence.

**Overall recommendation: CONDITIONAL PRIVATE BETA.** Every automated and
browser-level acceptance criterion passes on the final code. The only
unverified area is physical-hardware behavior, honestly disclosed and listed
as the single condition.

---

## B. Verification matrix

| Workstream | Status | Evidence |
|---|---|---|
| A — Physical devices | **BLOCKED** | `adb devices` lists no device; Windows host cannot run iOS Safari. All four device targets BLOCKED (see §C). Pixel 7 descriptor runs are labelled emulation, not hardware. |
| B — Search pagination >24 | **PASS** (ZK path) | `e2e/ux/search-pagination.spec.ts` **1/1** on the final build (also 1/1 in the batch run). Legacy path: **N/A** for fresh accounts (see §D). |
| C — Browser IndexedDB faults | **PASS** | `e2e/journal/idb-faults.spec.ts` **6/6** in the final batch. See §E. |
| D — Automated accessibility | **PASS (serious/critical)** | axe-core 4.13.0; docs 6/6 routes 0 violations; app first-run test **1/1**; mobile test **1/1**. Moderate residuals listed in §F. |
| E — Sign-out durability | **PASS** | `signout-durability` **1/1**; `account-switch-durability` **2/2**; `ux/appearance` **4/4**; stale mobile appearance assertion corrected and **1/1**. |
| F — Offline behavior and copy | **PASS** | `offline-cold-start` **1/1** (extended with never-visited date); `offline-survival` **1/1**; copy corrected in 6 files. See §G. |
| Regression — units | **PASS** | 84 files, **626/626** tests. |
| Regression — typecheck | **PASS** | App (`tsc --noEmit`, includes E2E) and docs both clean. |
| Regression — lint | **PASS** | App: **0 errors**, 7 pre-existing warnings; docs: 0. |
| Regression — production builds | **PASS** | App production build via the E2E harness (Next 16.4.6) on the final source; docs `build` succeeded. |
| Full Chromium + mobile suite in one invocation | **NOT RUN** | Run as independent relevant suites on a single-worker, 4-CPU host; no failure hidden (see §H). |

---

## C. Physical-device matrix

| Device | OS | Browser | PWA status | Tested workflows | Result |
|---|---|---|---|---|---|
| Android | — | Chrome | — | signup/onboarding, password/recovery, unlock, editor, keyboard/caret, safe areas, dialogs, search, offline, sign-out, reduced motion, text scaling | **BLOCKED** — `adb devices` returned no attached device |
| Android | — | Installed PWA | — | cold launch, refresh, relaunch, offline | **BLOCKED** — no device |
| iOS | — | Safari | — | same as above | **BLOCKED** — Windows host; no iOS/Safari tooling |
| iOS | — | Installed PWA | — | same as above | **BLOCKED** — Windows host |

Browser evidence that exists (but is **not** hardware evidence):

- Pixel 7 descriptor (`isMobile + hasTouch + Pixel UA`): mobile writing,
  onboarding, appearance, and axe suites pass.
- Desktop Chromium: all journeys in §H pass.

No device model, OS version, browser version, or installed-PWA status can be
recorded because no device was available. Emulator results are explicitly not
substituted.

---

## D. Search pagination (browser)

Test: `apps/app/e2e/ux/search-pagination.spec.ts`.

Fixture: a real ZK account; its password wrap was unwrapped in the test
process with PBKDF2 + AES-GCM (the same primitives the browser uses) to push
**30 encrypted entries** through the authenticated `POST /api/sync/push`; the
app then pulled, decrypted, and indexed them through the normal local-first
path. A billed tier was provisioned in the **disposable E2E Mongo only** so 30
dates are in-window. Production limits (`packages/core/plans.ts`) were not
changed.

Entries: `Harbor log 01…25` (title matches, 1–25 days ago) and
`Field note 26…30` (body-only matches, 26–30 days ago).

Browser assertions, all passing:

1. 30 matching entries exist locally (`metadata_cache` count ≥ 30).
2. First page: exactly **24 options**, footer `Showing 24 of 30`.
3. Page one contains only title matches; `Harbor log 01` is first.
4. Show more: **30 options**, footer `Showing 30 of 30`, no Show more button.
5. No duplicates: **30 unique `datetime` values**.
6. Ranking across the boundary: index 24 is `Harbor log 25` (older title
   match, date 25 days ago); indices 25–29 are the five body-only matches.
7. Oldest reachable: index 29 is 30 days ago.
8. Partial archive honesty: query `dawn` → 5 results, footer
   `Showing 5 of 5 (30 pages on this device)`; nonsense query → “No pages
   match”; a fresh empty cache → “Nothing found on this device yet” plus the
   cloud-sync caveat.
9. Zero-knowledge privacy: no request URL or body contained the query; the URL
   never contained it; `storageContains(page, "harbor")` was false; after a
   reload the reopened palette starts empty (the intended client-only reset)
   and still searches.

Legacy server-search path: **N/A in this harness.** Fresh accounts are forced
through zero-knowledge setup, so a legacy account cannot be produced through
the real UI; the server paging path (`getEntriesListAction`) remains covered
by unit tests. This is a coverage note, not a weakened assertion.

---

## E. IndexedDB failure tests (real browser)

Harness: `apps/app/e2e/helpers/idb-faults.ts` patches `IDBFactory`,
`IDBObjectStore.get/getAll/getAllKeys/openCursor/put/add/delete/clear` before
app scripts run, and records destructive calls. All work happens in disposable
Playwright contexts.

| Injected failure | Test | Observed safe behavior |
|---|---|---|
| `metadata_cache` reads throw | “a failed metadata read…” | Recovery alert (“Your archive couldn't be opened”, “Nothing has been deleted”); **no** empty-diary state; metadata/document/queue counts unchanged; **zero** delete calls; Try again recovers without reload. |
| `sync_index` reads throw | “an unreadable sync index…” | Pull aborts; readable entries still render; all store counts unchanged; zero delete calls. |
| `sync_queue` reads throw | “an unreadable sync queue…” | Status announces “waiting to sync”; **no** status ever says “synced”; queue item remains; after the fault is lifted a later edit drains the queue to 0. |
| `document_cache` writes throw | “a failed local write…” | “Save failed · retrying”; atomic write did not commit; reload shows the **previous** title/body; zero delete calls; a later edit persists. |
| `metadata_cache` write aborts the transaction | “an aborted transaction…” | Same prior-version preservation. |
| `indexedDB.open` fails | “a failed database open…” | Recovery alert, no empty diary, no deletes; Try again succeeds once opens are allowed. |

Defects found and fixed by this workstream:

1. **`getDB()` poisoned its cache after one rejected open.** The guard compared
   `dbPromise` with the inner `opening` promise instead of the derived promise,
   so every later operation reused the rejection and recovery required a
   reload. Fixed in `src/lib/diary-cache-db.ts`.
2. **The ZK timeline recovery row was unreachable.** `awaitingLocalCache` was
   true whenever `data` was undefined — including on error — so the skeleton
   branch won forever. The error guard now lets the recovery UI render
   (`entries-timeline.tsx`).
3. **The UI claimed “synced” while the queue was unreadable.** `getStatus()`
   defaulted unknown dates to “synced”. A `queueReadFailed` state now forces
   “pending” until a queue read succeeds, and the Settings sync card says the
   queue could not be read instead of “Synced …”. Unit test added
   (`journal-sync-service.test.ts`).

Destructive cleanup after a failed read: **not observed** in any scenario
(delete/clear instrumentation stayed empty).

Account isolation is covered by `account-switch-durability` (2/2); this batch
did not change the scoping model.

---

## F. Accessibility (axe-core)

Method: axe-core 4.13.0 injected into the real browser; tags
`wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice`; no violations
filtered out. Serious/critical fail the test; moderate/minor are printed.

Results on the final build:

| Surface | Violations |
|---|---|
| Docs `/`, `/about`, `/pricing`, `/faq`, `/privacy`, `/terms` | **0** |
| Register, login | **0** |
| Diary Password setup | 1 moderate (`region`) |
| Recovery Key | 1 moderate (`region`) |
| Dashboard | **0** |
| Journal editor | 1 moderate (`page-has-heading-one`) |
| Global search dialog | **0** |
| Settings | 1 moderate (`heading-order`, h3 after h1) |
| Delete-account dialog | **0** |
| Mobile dashboard / entries / More sheet | **0** |
| Mobile editor | 1 moderate (`page-has-heading-one`) |

Serious/critical findings fixed:

- Landing CTA contrast **2.41:1 → passing**: `tailwind-merge` treated the
  custom `text-body` utility as a colour and dropped `text-accent-foreground`;
  the CTA now sets `[color:var(--accent-foreground)]` explicitly.
- Editor empty-prompt tag/action, title placeholder, and word-count label
  contrast (removed low-opacity muted text).
- Page-header handwriting note contrast (settings/dashboard/etc.).
- Settings readout: `role="status"` removed from `<dd>` (invalid role);
  `aria-live` retained.
- ZIP restore input had no accessible name; added one.
- Search palette: two listboxes shared one `id`, and options were nested
  inside wrapper elements (critical `aria-required-children`). It is now one
  listbox that directly owns its options; “Show more” and status states are
  outside it; `aria-controls` is only set when the popup exists.

Remaining moderate findings (not WCAG AA serious/critical; documented rather
than suppressed):

- `region`: the standalone Diary Password setup/recovery surfaces are not
  wrapped in a `<main>` landmark (17 nodes). Best-practice rule.
- `heading-order` on Settings: a section `h3` follows the page `h1`.
- `page-has-heading-one` in the editor: the page title is an editable text
  input, not an `h1`.

Not automated: the **media lightbox** axe pass. The isolated harness has no
real R2 upload, so no media fixture exists. Its focus trap, scroll lock, focus
restoration fallback, and reduced-motion behaviour remain covered by the Batch
6.5 unit/E2E work and code review.

---

## G. Sign-out and offline verification

Sign-out (`signout-durability.spec.ts`, **1/1**): an unsynced offline edit is
kept and the first sign-out is refused; after reconnect the edit reaches the
cloud and the queue drains; a fresh browser context proves the entry arrived.
Account switching (`account-switch-durability`, **2/2**) preserves the
outgoing pending queue and isolates both journals; appearance
(`ux/appearance`, **4/4**) confirms account-scoped preferences restore for
account A and do not leak to B. The mobile appearance test still asserted the
pre-Batch-6.5 browser-wide key; it was corrected to the account-scoped
`<accountId>\0withink-reading-width` key and passes **1/1**. No safeguard was
weakened.

Offline (`offline-cold-start`, **1/1**; extended):

1. Online first visit and saved entry.
2. Service worker controls the page; visited shell cached.
3. Offline cold reload serves the shell; local unlock decrypts the entry.
4. No plaintext or title in localStorage/IndexedDB/Cache Storage.
5. **Never-visited date offline**: the honest “hasn't been opened on this
   device yet” card renders, not an empty diary.
6. Returning to the visited page offline serves its shell and unlocks again.
7. Reconnection restores the server-rendered boot.

`offline-survival` (**1/1**) confirms offline edits are preserved and never
become a blank day.

Copy corrected (overclaims only; accurate copy untouched):

- `apps/docs/src/app/layout.tsx` and `page.tsx` metadata/OG/Twitter:
  “saved offline” → “saved on this device”.
- `landing-page-content.tsx`: “works offline” → “recently opened pages
  available without a connection”.
- `install-app-card.tsx`: “keeps your encrypted diary available offline” →
  “recently opened pages available offline”.
- `settings-shell.tsx` Install description: same narrowing.
- `README.md`: offline bullet now states the reopen limitation.
- `apps/docs/src/app/faq/page.tsx`: added “pages created before
  zero-knowledge encryption may also need a connection” (legacy HTML is never
  cached).

The verified promise is now: recently opened pages can reopen offline; a
never-visited date needs one online visit; legacy pages may need a connection;
local edits are preserved and sync on reconnect; the offline cache contains no
plaintext or keys.

---

## H. Regression testing (actual commands and results)

Environment: Windows 11, Node 24.11.1, pnpm 10.27.0, Docker 29.9.2, isolated
MongoDB replica set + production `next start` on port 3100, one Playwright
worker (4 CPU host).

- `pnpm --filter @withink/app exec vitest run` — **84 files, 626 tests
  passed**.
- `pnpm --filter @withink/app exec tsc --noEmit` — passed.
- `pnpm --filter @withink/docs exec tsc --noEmit` — passed.
- `pnpm --filter @withink/app exec eslint .` — **0 errors**, 7 pre-existing
  warnings (same set as prior batches).
- `pnpm --filter @withink/docs exec eslint .` — 0 errors.
- App production build via `scripts/build.mjs` / the E2E web server (Next
  16.4.6) — succeeded after the final source change.
- `pnpm --filter @withink/docs build` — succeeded.

Playwright final batch (single invocation, 21 tests, **21/21 passed**, 15.8m):

- `journal/signout-durability` 1/1
- `journal/account-switch-durability` 2/2
- `ux/appearance` 4/4
- `journal/offline-cold-start` 1/1 (extended)
- `journal/offline-survival` 1/1
- `ux/search-ranking` 1/1
- `ux/search-pagination` 1/1
- `ux/discovery` 3/3
- `ux/a11y` 1/1
- `journal/idb-faults` 6/6

Recovery + mobile run (independent invocation, 13 tests):

- `recovery/new-device-recovery`, `recovery/recovery-failures`,
  `recovery/corrupted-entry` — **7/7 passed**.
- `mobile/mobile-writing` 3/3, `mobile/onboarding` 1/1, `mobile/a11y-axe` 1/1.
- `mobile/appearance` initially failed on the **stale legacy storage key**
  described in §G; corrected and re-run **1/1**.

Accessibility runs:

- Marketing axe test **1/1** (6 routes, 0 violations).
- App axe test **1/1** (all states; serious/critical zero).
- Mobile axe test **1/1**.
- Initial runs correctly failed on the genuine findings listed in §F; no
  violation was suppressed.

Limitation: the entire Chromium + mobile matrix was not executed in one
process. On this single-worker/4-CPU host a full build plus every project is
impractical; the relevant suites above were run independently on the same
final build. No test was removed, skipped, or converted from a failure, and
no timeout was raised to mask a failure.

---

## I. Security impact

No encryption, key-derivation, recovery, sync, or account-isolation invariant
changed:

- AES-256-GCM, PBKDF2/HKDF parameters, the recovery wrap, the memory-only
  master key, and the unlock-proof derivation are untouched.
- No server-side decryption of ZK content was added; the service worker still
  caches no plaintext or keys.
- Revisions, `baseRev` conflicts, tombstones, conflict preservation, and
  encrypted-queue retention are untouched.
- Entitlement and pricing values are untouched; the search fixture provisions
  a billed row only in the disposable harness DB.
- The new E2E fixture unwraps the account’s master key **inside the test
  process** from the password wrap to encrypt synthetic fixture entries; it
  exists only under `e2e/`, is confined to the local harness, and is not
  imported by app code.
- Fixes are UI/state/error-propagation only: IndexedDB open retry caching,
  recovery-row reachability, conservative “pending” sync state, ARIA/contrast
  corrections, and copy.

---

## J. Remaining work

### Private-beta blockers

1. **Physical Android and iOS verification — BLOCKED.** Perform (or
   explicitly accept) the device pass in §C. This is the only condition on the
   recommendation.

### Public-launch blockers (unchanged; separate operational gates)

- Provider backup/DR configuration and drills (Atlas/R2).
- Monitoring/alerting verification against production configuration.
- Billing verification against the live provider.
- The offline promise must remain narrowed to “recently opened pages”.

### Known coverage limitations (not blockers)

- Legacy server-search pagination is unit-tested, not browser-tested; fresh
  accounts are forced through ZK setup.
- Media-lightbox automated axe coverage is absent (no media fixture in the
  isolated harness).
- Three moderate best-practice a11y findings: setup/recovery landmark, settings
  heading order, editor missing `h1`.

### Optional future improvements (no new batch implied)

- Add the new axe, IDB-fault, and pagination specs to CI as a gate.
- Add an `h1`/landmark pass to the setup and editor surfaces.

---

## K. Git integrity

Initial (recorded before any change):

- Branch `dev`, HEAD `b37b7a30a9d1dd2a6a0f6db96efa1f9cf902cfd2`.
- 334 porcelain entries: **225 modified tracked**, **100 untracked**.

Final:

- Branch `dev`, **HEAD unchanged** `b37b7a30a9d1dd2a6a0f6db96efa1f9cf902cfd2`.
- 336 porcelain entries: **226 modified tracked**, **101 untracked**.
- Only delta versus the initial snapshot: `apps/docs/src/app/page.tsx` became
  modified, and this report is the one new untracked top-level entry. New test
  and spec files live inside the already-untracked `apps/app/e2e/` tree (and
  the untracked `playwright.config.ts`), so they add no top-level entries.

Git actions performed: read-only `status`, `rev-parse`, `log`, `reflog`,
`diff`, plus `stash list` (empty). **No commit, push, deployment, reset,
checkout, clean, or stash.** The last reflog entry (`reset: moving to HEAD`)
is dated **2026-11-28**, six days before this session.

---

## Final decision

**CONDITIONAL PRIVATE BETA.**

Every automated and browser-level acceptance criterion passed on the final
code: >24-result search pagination, six browser IndexedDB failure scenarios
with safe recovery, serious/critical accessibility violations resolved on
desktop and mobile, sign-out/account-switch durability, offline cold start for
visited pages and the honest never-visited state, and accurate offline copy.
Three genuine data-integrity/UI defects were found by the new tests and fixed.

The condition is the disclosed hardware gap: no physical Android or iOS device
was available, so those checks are **BLOCKED**, not passed. If the team accepts
that gap for a private beta, the code is ready for first users; otherwise the
device pass in §C must be completed first.

Do not treat this as public-launch ready: provider backup/DR, monitoring
verification, and billing verification remain separate operational
requirements.
