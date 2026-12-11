# Memory Instrument — Phase 0 Baseline

Recorded 2026-12-10 from the actual repository, not from prior documentation.

## Repository state at baseline

| Item | Value |
| --- | --- |
| HEAD | `b37b7a3` — `feat(design): finish and harden the Field Ledger redesign` |
| Branch | `dev` (0 ahead / 0 behind `origin/dev` at check time) |
| Working tree | **411 changed paths, +24,157 / −19,088, 111 untracked** — pre-existing, preserved |
| Safety snapshot | `git stash create` → tag **`pre-memory-instrument-snapshot`** (`238e7ad`) |
| Node / pnpm | v24.11.1 / 10.27.0 |
| Docker | available (E2E harness can start its isolated MongoDB) |

The uncommitted tree is large and was **not** modified beyond the files listed in
`MEMORY_INSTRUMENT_DELETION_LEDGER.md`. No commit was created, nothing pushed.

## Command results (actual)

| Command | Result | Duration |
| --- | --- | --- |
| `pnpm typecheck` | **10/10 packages, exit 0** | 31.7 s |
| `pnpm lint` | **10/10, 0 errors, 7 warnings, exit 0** | 1 m 16 s |
| `pnpm test` | **exit 0** — `apps/app` 79 files / **571 tests passed**; core 2 pre-existing files | 58.4 s |
| `pnpm build` | **exit 0** | 2 m 47 s (warm Turbo) |
| `pnpm --filter @withink/app test:e2e` | not run at baseline (requires the isolated Mongo container; Docker present) | — |

The documentation's claim of **571/571 Vitest tests was true** at baseline.

## Size baseline

Non-test TypeScript/TSX in `apps/app/src`: **48,038 lines** across 249 files.

| Area | Non-test lines |
| --- | --- |
| `features/journal` | 13,915 |
| `app/` (routes/layouts) | 4,121 |
| `features/settings` | 3,466 |
| `features/encryption` | 3,466 |
| `lib/` | 3,626 |
| `features/app-shell` | 2,337 |
| `features/letters` | 2,250 |
| `features/insights` | 1,758 |
| `features/billing` | 1,644 |
| `features/auth` | 1,630 |
| remaining features | ~5,825 |

Largest files: `journal-editor-shell.tsx` **1,732 lines / 18 `useEffect`s**,
`diary-cache-service.ts` 1,347, `diary-cache-db.ts` 1,019, `settings-shell.tsx` 899,
`entries-timeline.tsx` 840.

API routes: **28**. Playwright specs: **33** (dr, encryption, journal, mobile,
onboarding, recovery, ux).

Client JS in `apps/app/.next/static/chunks`: **4,112 KB** raw (baseline build).

## Search baseline (measured, 5,000 entries)

The current client search is `rankLocalTimeline` — a linear scan that, per entry
per query, lowercases the full body and calls `toLocaleDateString` twice.

Measured on the committed synthetic corpus (`packages/core/src/memory/corpus.ts`,
seed 20260101, 5,000 entries, 240 words average), 20-query sample:

| Metric | Legacy linear ranker |
| --- | --- |
| p50 per query | **1,453 ms** |
| p95 per query | **2,048 ms** |

A 200-query sample exceeded the runner's 120 s budget, which is itself the
finding: at 5,000 entries the linear path is not viable per keystroke.

## Known verification gaps at baseline

- No end-to-end proof was produced in this session for the historical fixes;
  see `REGRESSION_MATRIX.md` for what exists and what is a gap.
- The 411-path uncommitted tree means "baseline" is the working tree, not a
  clean commit. Any comparison must use the same tree.
