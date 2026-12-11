# Production Deployment Checklist — Withink

Status legend: `[ ]` not done · `[x]` done · **OWNER** who must act ·
**BLOCKED** requires provider/console authorization · **COST** may incur spend.

This list turns Withink from "repository-verified" into "production-configured".
Nothing here is claimed done by the codebase; provider actions are the operator's.
Never commit secret values; record only that a value is set.

---

## 0. Pre-flight (repository)

- [ ] `git status` reviewed; all 251 modified + 119 untracked files intentionally kept (no reset/clean).
- [ ] `pnpm install --frozen-lockfile` clean.
- [ ] `pnpm turbo run lint typecheck test` green.
- [ ] `pnpm --filter @withink/app build` green (deployable bundle).
- [ ] `pnpm --filter @withink/app exec vitest run scripts/backup` green (DR tooling).
- [x] Node version matches CI (`.nvmrc` and CI both pin `24.11.1`; engines `>=24.11.1 <25`).
- [x] No secret in the tree (`pnpm secret:scan` clean over history + working tree).

## 1. Environment variables (Vercel — names only)

App project (Production + Preview) and docs project (Production). Mark the
secret ones **Sensitive**; never prefix a secret with `NEXT_PUBLIC_`.

- [ ] Required server: `MONGODB_URI`, `BETTER_AUTH_SECRET` (≥32), `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `CONTACT_EMAIL`, `ENCRYPTION_KEY` (64 hex), `IS_PROD=true` **(prod only)**.
- [ ] Optional: `UPSTASH_*`, `DODO_*`, `VAPID_*`, `CRON_ENABLED`, `CRON_SECRET`.
- [ ] Build env: `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` (Sensitive, build-only).
- [ ] Public: `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_ENVIRONMENT`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`.
- [ ] Durable deletion log (§4): `DELETION_LOG_BUCKET`, `DELETION_LOG_ACCOUNT_ID`, `DELETION_LOG_ACCESS_KEY_ID`, `DELETION_LOG_SECRET_ACCESS_KEY`.
- [ ] **Redeploy after any env change** (Vercel bakes env into the build).
- [ ] Confirm `IS_PROD=true` on prod and `false` on dev — a wrong value points at `withink_dev` vs `withink_prod` (`src/lib/db.ts`).

### 1a. Config drift (resolved)
- [x] `DODO_PRODUCT_PRO_LIFETIME` removed from `turbo.json` (dead: no `env.ts`, `.env.*.example`, or code reference).

## 2. MongoDB Atlas (**BLOCKED — console access required**)

- [ ] **Confirm tier** (M0 / Flex / M10+). Record it. If not M10+, decide: accept ≤24h RPO (daily snapshots) or upgrade (**COST**).
- [ ] Enable/verify **Cloud Backup**; for M10+ enable **continuous backup / PITR** if minutes-level RPO is required.
- [ ] Confirm **snapshot frequency** and **retention**; mirror the real values into RUNBOOK_E §2 and the privacy retention copy.
- [ ] Confirm **backup encryption at rest** and restrict backup roles to Project Owner / Backup Manager. The app DB user must **not** have backup roles.
- [ ] Do a **test restore to an isolated namespace** (never over live) and validate with `dr:consistency` + a browser Recovery-Key decrypt. Record RTO.
- [ ] Record snapshot id/timestamps in the deployment record.

## 3. Cloudflare R2 (**BLOCKED — console access required**)

- [ ] Confirm **encryption at rest** and that only `system/` is publicly served; `journal/` and `avatars/` stay private behind `/api/media/<key>`.
- [ ] Create a **separate backup bucket** (e.g. `withink-dr-backup`). Do not reuse the media bucket.
- [ ] Decide **versioning**: recommended OFF + separate backup bucket. If ON, account deletion must delete **all versions** (delete markers are not erasure) and noncurrent versions need a lifecycle rule; update privacy copy.
- [ ] Lifecycle: abort incomplete multipart uploads on primary; expire backup objects per the retention window.
- [ ] Create **three least-privilege R2 tokens**:
  - app runtime: read/write/delete primary bucket only;
  - backup mirror: read primary + write/delete backup bucket;
  - deletion log: **PutObject only** on the deletion-log bucket, **no delete, no unrelated listing**.
- [ ] Run `dr:r2-mirror` once and confirm checksums (see §4).

## 4. Durable deletion log (**BLOCKED — provider + app config**)

- [ ] Create the dedicated deletion-log bucket.
- [ ] Set `DELETION_LOG_*` to the **PutObject-only** token from §3.
- [ ] Confirm the runtime can append (delete/restore an entry in staging → one object under `v1/`).
- [ ] Confirm the runtime **cannot delete** (a delete attempt with that token is denied).
- [ ] Schedule `dr:checkpoint` after every DB backup (see §6).
- [ ] Run `dr:export-deletions` → `complete: true`, exit 0.
- [ ] Run `dr:backfill-deletions` dry-run → 0 unexpected gaps.
- [ ] Wire `dr:reconcile --meta` into Runbook A; confirm an incomplete sidecar refuses `--apply` (exit 3) without `--allow-partial`.

## 5. CI/CD

- [ ] `verify` (lint/typecheck/test) green on the branch.
- [ ] `build` (production build, synthetic env) green.
- [ ] `e2e` (committed Chromium suite) green.
- [ ] `DR drill (manual)` workflow run once (Actions → Run workflow) and green.
- [ ] Remote CI result recorded (do not claim remote CI from a local run).
- [ ] Recommended gaps to adopt: secret scanning (gitleaks/trufflehog) and `pnpm audit` (see report).

## 6. Monitoring & alerting

- [ ] Better Stack uptime monitors: `app.withink.me/api/health`, `/login`, marketing site, dev app (see `internal-docs/MONITORING.md`).
- [ ] Better Stack **heartbeats**: `dr:heartbeat` wrapping `dr:status` (RPO/RTO) — ping only on exit 0.
- [ ] Heartbeat for `dr:r2-mirror` (daily) and `dr:consistency` (daily).
- [ ] Deletion-log checkpoint-age alert (no checkpoint within window → PARTIAL).
- [ ] Atlas / Upstash / R2 / Dodo / Vercel native alerts enabled.
- [ ] Sentry: quota + new-issue alerts; verify the privacy scrubber on a real event (no `request.data`, no content).

## 7. Staging disaster-recovery drill (**must pass before production GO**)

- [ ] Use a real Atlas backup + real R2 backup + the independent deletion log.
- [ ] Create account → entries → private media → record ciphertext fingerprints.
- [ ] Simulate loss in **staging only**; restore Mongo + R2; replay deletions; `dr:consistency`.
- [ ] Fresh browser context → Recovery Key + new Diary Password → all entries decrypt → media OK.
- [ ] Deleted account/entry do **not** reappear; checksums match.
- [ ] Record measured detection/provision/restore/reconcile/app-recovery times and the actual RPO/RTO.

## 8. Privacy, retention, deletion

- [ ] Privacy copy states: deletion is prompt from the live service and ages out of backups on the provider cycle — **not** immediate from backups.
- [ ] Retention values in the copy match Atlas/R2 settings confirmed above.
- [ ] Account deletion + restore + deletion-log replay tested in staging (no resurrection).

## 9. Release gate

- [ ] Rollback runbook (`PRODUCTION_ROLLBACK_RUNBOOK.md`) reviewed by the on-call.
- [ ] Deploy on Vercel (app → docs); watch Sentry/Atlas/R2 for 30 minutes.
- [ ] Post-deploy smoke: health, sign-in, encrypted unlock + read, image upload/read, export ZIP.
- [ ] Record deployment id, env changes, snapshot ids, and the confirmed deletion-log checkpoint.

## Sign-off

| Area | Verified by | Date | Evidence |
|---|---|---|---|
| Atlas backup/PITR | | | snapshot id |
| R2 backup bucket + tokens | | | mirror run id |
| Deletion log | | | export `complete:true` |
| Monitoring heartbeats | | | monitor names |
| Staging DR | | | drill log |
| Rollback | | | reviewed |
