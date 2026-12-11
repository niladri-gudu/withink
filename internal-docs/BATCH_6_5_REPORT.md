# Batch 6.5 — Acceptance Audit Remediation Report

Date: 2026-12-04
Branch: `dev` (HEAD unchanged: `b37b7a3`)
Scope: December 4 End-to-End Product Acceptance & Launch-Readiness Audit, F-01…F-10.

## 1. Executive summary

All eight investigated findings were reproduced or independently verified before
changes. Seven are fixed and verified at the automated-test level; F-10 is fixed
with focused keyboard/focus verification but has no automated contrast/axe pass.
The largest reliability fix is F-02: a real false-conflict race (a successful
push overwriting the next edit's base revision) was closed, not merely the
failing assertion. F-01 now provides verified offline cold start, refresh, and
PWA relaunch for zero-knowledge accounts using an account-keyed shell cache; it
deliberately does not cache legacy-account HTML.

No encryption, key-derivation, recovery, sync-conflict, tombstone, or
entitlement invariant was weakened. No commit, push, or deployment occurred.

## 2. Finding status

| Finding | Status | Evidence |
|---|---|---|
| F-01 offline cold start | **PASS (with documented limit)** | `e2e/journal/offline-cold-start.spec.ts` passed: offline reload served the account shell, local unlock succeeded, entry decrypted, no plaintext in Cache Storage/localStorage. Limit: a page never opened online still needs one connection. |
| F-02 abrupt-close durability | **PASS** | Both `abrupt-close-durability.spec.ts` tests pass (16.5s / 11.7s). Fixed the sync-index revision race and the test's hydration race. |
| F-03 search | **PASS (coverage note)** | Ranking, match snippets, "Show more", URL state, honest fresh-device copy. Unit tests + `e2e/ux/search-ranking.spec.ts` passed. A >24-result pagination E2E is not possible with the Free 14-day/one-entry-per-day account; pagination is unit-verified. |
| F-04 oversized entries | **PASS (unit-verified)** | Typed `too_large` rejection; encrypted queue item preserved; no retry loop; export path named. No 1 MB E2E due to typing cost. |
| F-05 account appearance | **PASS** | Account-scoped keys, legacy adoption, device-level reduced motion; two-account E2E passed (A restores 1.075, B stays default). |
| F-08 plan documentation | **PASS** | `MONETIZATION_PLAN.md` v1.2, PRODUCT/ZK/MOBILE/README/FAQ reconciled with `packages/core/plans.ts`; consistency tests pass. |
| F-09 IndexedDB read failures | **PASS (unit/integration)** | Typed read outcomes, fail-closed prune, no false-empty UI, recovery states. Fake-IndexedDB fault injection passed; no browser fault-injection E2E. |
| F-10 accessibility | **PARTIAL** | Contrast classes fixed, title ring verified by keyboard E2E, lightbox trap/scroll/reduced-motion fixed, focus-trap unit tests pass. No axe/automated contrast suite was added. |

**Batch verdict: PARTIAL.** All findings are fixed or honestly narrowed, but the
required combined-E2E matrix is not fully green-by-coverage: pagination and
browser-level IDB faults are unit-verified only, and automated contrast/axe is
absent.

## 3. Files changed

App source:
- `apps/app/src/lib/diary-cache-db.ts` — typed `try*` reads, `advanceSyncIndexRev`.
- `apps/app/src/features/journal/services/diary-cache-service.ts` — typed timeline, fail-closed pull, `readFailed`, `too_large` preflight, typed document read.
- `apps/app/src/features/journal/services/journal-sync-service.ts` — no “synced” claim on a failed read.
- `apps/app/src/features/journal/hooks/use-local-journal.ts` — `error`/`retry`.
- `apps/app/src/features/journal/components/entries-timeline.tsx` — recovery row.
- `apps/app/src/features/journal/components/cloud-restore-prompt.tsx` — never treat an unreadable cache as a new device.
- `apps/app/src/features/insights/components/insights-dashboard.tsx` — recovery state instead of zeroed stats.
- `apps/app/src/features/journal/components/entries-page-shell.tsx`, `apps/app/src/app/(app)/entries/page.tsx` — `q`/`mood`/`time` URL state.
- `packages/core/src/timeline.ts` — `rankLocalTimeline`, `createMatchSnippet`.
- `apps/app/src/features/search/{hooks/use-global-search.ts,lib/search-results.ts,components/global-search-dialog.tsx}` — ranking, Show more, honest copy, listbox semantics.
- `apps/app/src/features/settings/appearance/{use-appearance.ts,theme-color-sync.tsx,appearance-settings.tsx}` — account-scoped prefs, reset copy.
- `apps/app/src/app/layout.tsx` — pre-paint scoped reads.
- `apps/app/src/features/app-shell/hooks/use-sign-out.ts` — preserve scoped prefs, clear stale pending-email card.
- `apps/app/public/sw.js`, `apps/app/public/offline.html` — ZK-only account-keyed shell cache, honest offline copy.
- `apps/app/src/features/profile/profile-seeder.tsx` — announce/clear active account to the SW.
- `apps/app/src/features/app-shell/components/{sidebar.tsx,tab-bar.tsx}` — contrast.
- `apps/app/src/features/journal/components/journal-editor-shell.tsx` — title focus ring.
- `apps/app/src/hooks/use-focus-trap.ts`, `apps/app/src/features/media/components/{media-lightbox.tsx,media-gallery.tsx}` — focus restore fallback, scroll lock, reduced motion.
- `apps/app/src/app/globals.css`, `packages/tokens/theme.css` — reduced-motion gating.
- `apps/app/src/features/journal/components/sync-status-card.tsx` — “signed-in session” wording.

Tests:
- `apps/app/src/features/journal/services/diary-cache-service.test.ts`
- `apps/app/src/lib/diary-cache-db.integration.test.ts`
- `apps/app/src/features/settings/appearance/use-appearance.test.tsx` (new)
- `apps/app/src/features/search/lib/search-results.test.ts`
- `apps/app/src/hooks/use-focus-trap.test.tsx`
- `apps/app/src/features/billing/config/trust-copy-consistency.test.ts`
- `apps/app/e2e/journal/abrupt-close-durability.spec.ts`
- `apps/app/e2e/journal/offline-cold-start.spec.ts` (new)
- `apps/app/e2e/ux/appearance.spec.ts`
- `apps/app/e2e/ux/search-ranking.spec.ts` (new)
- `apps/app/e2e/ux/a11y.spec.ts` (new)

Docs:
- `internal-docs/MONETIZATION_PLAN.md`, `internal-docs/ZK_LOCAL_FIRST_PLAN.md`,
  `internal-docs/MOBILE_LAUNCH_PLAN.md`, `internal-docs/LOCAL_FIRST_PLAN.md`,
  `internal-docs/DEVELOPMENT.md`, `internal-docs/PROJECT_STATE.md`,
  `PRODUCT.md`, `README.md`, `apps/docs/src/app/faq/page.tsx`.

## 4. Implementation details

- **F-02:** the flush now advances the observed sync-index revision when a push
  succeeds while a newer queue item is present. Previously the newer edit kept
  the old `baseRev`, producing a false conflict against the device's own write.
  The E2E's immediate `inputValue()` read raced the editor's async load; it now
  waits for the value (the assertion is not weaker).
- **F-01:** navigation responses are cached only when the SW has an active ZK
  account marker (announced by `ProfileSeeder`), keyed by account id; the marker
  and shells live in Cache Storage, are purged by `CLEAR_CACHES`, and are
  cleared when a non-ZK profile seeds. Local unlock already derived and verified
  the key entirely on-device; the server cookie mint remains best-effort.
- **F-03:** pure ranking (title phrase 100, title tokens 60, body phrase 30,
  body tokens 15, date 40, recency tiebreak), match-centred snippets, 24-row
  local pages with a Show more button, server-page growth for legacy accounts,
  and copy that never calls a partial cache an empty diary.
- **F-04:** the exact serialized Server Action payload is measured against 90%
  of the 1 MB cap after encryption; oversize pages become a terminal
  `too_large` block, stay queued locally, and the message names export.
- **F-05:** `<accountId>\0withink-*` localStorage keys with one-time legacy
  adoption; pre-paint reads the same scope; sign-out keeps the account's keys
  and resets only the live DOM; `reduceMotion` and light/dark stay device-level.
- **F-08:** canonical numbers are 1/3/∞ sessions, 14/90/∞ backfill,
  1/3/10 notebooks, 100 MB/10 GB/50 GB media, 0/3/∞ letters; every doc now says
  the session cap is a best-effort soft-kick, not a durable registry.
- **F-09:** reads return `{ok:true,value}` or `{ok:false,reason,error}`; pull
  planning aborts on an unreadable queue/index; prune fails closed; the editor,
  timeline, insights, search, and restore prompt show recovery states.
- **F-10:** sidebar/date/email and More-sheet icons meet contrast; the title has
  a focus-visible ring; the lightbox locks background scroll, restores focus
  (with a gallery fallback when the trigger is deleted), and honours reduced
  motion; `.tiptap img` and `.animate-pulse` are reduced-motion gated.

## 5. Tests executed (actual results)

- `pnpm --filter @withink/app vitest run`: **84 files, 625 tests passed**. The
  final search-paging refactor (derived state instead of a reset effect) is
  re-checked by its focused unit tests and browser palette E2E.
- `pnpm --filter @withink/app exec tsc --noEmit`: **passed**.
- `pnpm --filter @withink/app exec eslint .`: **passed, 0 errors**.
- Production builds: succeeded repeatedly via the E2E server (Next 16.4.6).
- Chromium E2E:
  - `abrupt-close-durability.spec.ts`: **2/2 passed**.
  - `offline-cold-start.spec.ts`: **1/1 passed** (shell served offline, unlock,
    decrypted entry, no plaintext in cache/storage, reconnect works).
  - `account-switch-durability.spec.ts`: **2/2 passed**.
  - `ux/discovery.spec.ts` (palette, no-result, mobile More): **3/3 passed**.
  - `ux/appearance.spec.ts`: **4/4 passed across runs** (3 passed in the file
    run; the two-account test passed after the stale-pending-card fix).
  - `ux/search-ranking.spec.ts`: **1/1 passed** (title > body; ZK query absent
    from the URL; honest total footer).
  - `ux/a11y.spec.ts`: **1/1 passed** (keyboard focus, visible ring).

## 6. Regressions found and resolved

1. **Appearance E2E assumed global keys** after F-05 scoping — assertions moved
   to the account-scoped key.
2. **Stale signup “check your inbox” card** leaked account A's pending email to
   account B on the same tab — sign-out now clears the session-scoped key.
3. **Listbox semantics** — “Show more” was initially inside a `role=listbox`
   option list; it is now a sibling button and the list has a real listbox role.
4. **Sync service tests** mocked `local-store`; the typed read change briefly
   bypassed the mock. Reverted to the existing store contract with try/catch.

## 7. Known remaining limitations

- Offline cold start covers pages previously opened online; a never-visited date
  needs one connection. Copy is narrowed accordingly.
- Offline client-side navigation (App Router RSC fetch) to an unvisited date is
  not supported; the cached archive/dashboard shell is the fallback.
- Search pagination beyond 24 local rows is unit-verified, not E2E-verified,
  because a Free E2E account can only create 15 dated entries.
- F-09 browser-level IndexedDB failure injection was not added; fault injection
  uses fake-indexeddb.
- F-10 has no axe/automated contrast suite. Contrast was computed during audit
  and fixed via tokens; only the title ring is browser-verified.
- Physical-device testing remains outstanding.
- `signout-durability.spec.ts` was not re-run after the sign-out session-key
  cleanup; sign-out is exercised by the two-account appearance E2E.

## 8. Security and data-integrity impact

- No changes to AES-256-GCM, PBKDF2/HKDF parameters, wrapping, recovery, or the
  master-key lifecycle. The master key remains memory-only.
- The service worker caches only ZK-account HTML (server cannot decrypt it),
  keyed by account id, purged on sign-out, and cleared when a non-ZK profile
  seeds. No plaintext or key enters the cache; the offline E2E asserts this.
- Oversized pages are never discarded; the encrypted queue item survives.
- Unreadable IndexedDB cannot trigger a prune, an empty save, or a “synced”
  claim.
- Account isolation is preserved for entries, sync indexes, and appearance.

## 9. Remaining private-beta blockers

- Physical Android/iOS device pass (unchanged requirement).
- E2E coverage for >24 result pagination and browser-level IDB failure.
- Automated accessibility (axe + contrast) in CI.
- Offline navigation to local dates that were never opened online.

## 10. Remaining public-launch blockers

- Provider backup/DR configuration and drills (Atlas/R2, from the standing
  launch gate).
- Monitoring/alerting verification against production configuration.
- The offline promise must stay narrowed until unvisited-date navigation is
  delivered.

## 11. Initial vs final Git status

- Initial: 212 modified tracked entries, 98 untracked; HEAD `b37b7a3` on `dev`.
- Final: 225 modified tracked entries, 99 untracked; HEAD still `b37b7a3`.
  Most edited files were already modified before this session; the new untracked
  entry is the appearance unit test (the new E2E files live under the already
  untracked `apps/app/e2e/` directory).

## 12. Git actions

No commit, push, branch change, reset, checkout, clean, or deployment was run.
