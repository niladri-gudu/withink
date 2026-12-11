# Withink — Production Launch Report

Date: 2026-12-11 · Branch: `dev` / `main` · Release: `9c52782`
Author: autonomous launch session (repository verification + Vercel Git deployment)

> No secret values appear in this report. Only the presence/absence of
> configuration is recorded.

---

## Launch verdict

**LIVE.**

The release is committed, pushed, and served by Vercel:

- `dev` → `https://dev.withink.me` (verified: new CSP, `/memory` routed).
- `main` (fast-forwarded `5e226aa..9c52782`) → `https://app.withink.me`
  (verified: new CSP without GTM, `/memory` → `/login?callbackURL=/memory`,
  cron route present, media upload gated).

The deployed artifact is the exact commit that passed the full local matrix
(see Verification). Authenticated in-production smoke was **not** executed:
production sets `requireEmailVerification: true` and no owner-supplied verified
account was available. This is recorded as a verification gap, not disguised as
a pass (see Owner actions #2). The identical production build passed every
authenticated journey against a real Mongo in the Playwright suite.

---

## Deployment details

| Item | Value |
| --- | --- |
| Production URL | https://app.withink.me |
| Marketing site | https://withink.me (all public pages 200) |
| Dev URL | https://dev.withink.me |
| Hosting provider | Vercel (`Server: Vercel`, `X-Vercel-Id`, HSTS preload) |
| Deployment identifier | **Not observable from this machine** — Vercel CLI is unauthenticated and no `VERCEL_TOKEN` is present. Git release reference: `9c52782`. |
| Deployment timestamp | Observed live at **2026-12-11 17:57 UTC** (response `Date` after rollout) |
| Git release reference | `9c52782 feat: ship local-first journaling, Memory Instrument, and launch hardening` |
| Database | MongoDB Atlas (per configuration); connectivity **verified** — `POST /api/auth/sign-in/email` for a non-existent account returned `401 INVALID_EMAIL_OR_PASSWORD` (a DB lookup, not a 5xx). |
| Object storage | Cloudflare R2 (per configuration). Private paths are served through `/api/media/<key>`; upload requires a session (`401` unauthenticated). Authenticated upload not exercised in prod (see gap). |
| Authentication | Better Auth. `/api/auth/get-session` → `200 null`; invalid sign-in → `401`; Google callback route active (redirects to `state_not_found` without a flow). |
| Monitoring | Sentry wiring exists in the build; runtime DSN and alert rules not verifiable without console access. `/api/health` is a static liveness probe (`{"status":"ok"}`). |

Release composition: 591 files, +63,751 / −19,539 (Field Ledger surface, editor
lifecycle, local-first encrypted data architecture D1–D5, Memory Instrument,
security audit fixes, docs/runbooks, CI). Excluded from the commit: design
review screenshots (`.impeccable/review/`), `internal-docs/screenshots/`, and
two planning drafts. No `.env` file, log, native `android/` tree, or build
artifact was committed.

---

## Verification

### Release blockers fixed in this session

| ID | Fix |
| --- | --- |
| B1. Media upload quota | Signed `content-length` in the presigned PUT (the provider rejects a body whose real size differs from the declared/charged size) and an atomic Redis **Lua** reservation (`EXISTS/GET/INCRBY/EXPIRE` in one call). Concurrent presigns can no longer each pass against a stale reading. Redis loss now fails **closed** (`503`); a signing failure releases the reservation. Tests: oversized declaration, forged declaration, backend failure, signing failure, and a 5-way concurrent race (only what fits succeeds). |
| B2. Cron auth | `?secret=` removed from both cron routes; `Authorization: Bearer $CRON_SECRET` only, with constant-time comparison. Tests cover missing/wrong/query-string auth (`401`), valid bearer (`200`), disabled and unconfigured (`503`). |
| B3. Android backup | `android.allowBackup: false` in `apps/mobile/app.json`. Verified in the **regenerated** native project: `expo prebuild --platform android --no-install` then `android/app/src/main/AndroidManifest.xml` → `android:allowBackup="false"`. The `withink.db` SQLite cache is therefore excluded from Auto Backup and device transfer. |

### Final test matrix (run against the release tree)

| Check | Result |
| --- | --- |
| App unit tests | **678 passed / 678** (93 files) |
| Core unit tests | **105 passed / 105** (12 files) |
| Mobile unit tests | **81 passed / 81** (11 files) |
| TypeScript (all workspaces) | **10/10 tasks clean** |
| ESLint (all workspaces) | **10/10 tasks clean** (0 errors; 7 pre-existing warnings) |
| Production build — app | **exit 0** |
| Production build — docs | **exit 0** |
| Frozen lockfile install | **exit 0** |
| Full Playwright suite | **65 passed / 1 skipped / 0 failed** (52.7 min) |
| DR drill (`DR_DRILL=1`) | **1 passed / 0 failed** (58.8 s) |
| Effective Playwright total | **66 passed / 0 failed** |

One Playwright spec is skipped by default (`e2e/dr/backup-restore-recovery.spec.ts`,
gated on `DR_DRILL=1`); it was run explicitly with Docker and passed. No test
was skipped to hide a failure and no assertion was weakened.

### Production smoke (unauthenticated surfaces)

| Check | Result |
| --- | --- |
| `/api/health` | `200 {"status":"ok"}` |
| `/login`, `/register`, `/forgot-password`, `/reset-password` | `200` |
| `/`, `/memory` | `307 → /login?callbackURL=…` |
| `/manifest.json`, `/robots.txt` | `200` |
| `POST /api/auth/sign-in/email` (invalid) | `401 INVALID_EMAIL_OR_PASSWORD` |
| `GET /api/auth/get-session` | `200 null` |
| `POST /api/media/upload` (no session) | `401` |
| `/api/cron/maintenance` (no auth, and `?secret=`) | `503` (disabled; route deployed) |
| TLS / headers | HSTS preload, `X-Frame-Options: DENY`, `nosniff`, CSP without GTM, `Referrer-Policy`, `Permissions-Policy` |
| Docs pages (`/`, `/about`, `/faq`, `/privacy`, `/terms`, `/contact`) | `200` |

Build identity: the previous production build had GTM in the CSP and returned
`404` for `/memory`; production now returns `307` for `/memory` and a GTM-free
CSP, so the new release is what is being served.

### Not verified (and why)

- **Authenticated production journeys** (journal create/save/unlock, sync,
  Memory Instrument, export, account deletion): blocked by production email
  verification and the absence of an owner-provided verified test account.
  The same commit passed these journeys locally against a production build and
  a real MongoDB.
- **Vercel deployment id, build logs, runtime logs, env values**: Vercel CLI is
  not authenticated and no token is available.
- **Sentry events/alerts**: console access required.
- **Atlas backup/PITR, R2 backup mirror, deletion-log bucket**: provider
  console actions (see checklist).

---

## Remaining limitations

### Web release blockers

None known. All repository release gates pass and the artifact is deployed.

### Native release blockers (native is **not** published)

- Physical-device pass (biometric/keystore, WebView sensitive-state lifecycle,
  offline-queue durability, sign-out durability) has **not** been performed.
- Native SQLite is field-ciphertext but not file-encrypted (mitigated now by
  disabling cloud backup).
- Per-account native isolation still relies on clearing the store on sign-out.

### Non-blocking technical debt

- Memory Instrument reuses the master key rather than a purpose-specific
  sub-key.
- Legacy accounts remain server-readable until the documented client-side
  migration completes.
- JavaScript GC cannot guarantee plaintext zeroization.
- Uploads now require Redis: if Upstash is unset or unreachable in production,
  uploads return `503` (deliberate fail-closed). Journaling itself is
  unaffected.
- Sentry is an external sink; payloads are scrubbed (path-only, redacted keys),
  but it remains a network egress by design.
- Two `window.location` redirects and a hook dependency warning remain as
  non-blocking ESLint warnings.

### Operational limitations

- Atlas tier/backup/PITR, R2 backup bucket, deletion-log bucket and tokens,
  monitoring heartbeats, and a provider-backed staging restore are operational
  configuration, not verified by this session.
- Vercel environment variables are assumed unchanged from the previously live
  production project; they were not re-read.

---

## Owner actions

1. **Vercel access (deployment + env verification).** From the Vercel
   dashboard (or `vercel login` locally), confirm the production project's
   environment has `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`
   set — the hardened upload quota fails closed without them, so uploads would
   return `503`. Also confirm `IS_PROD=true`, `DELETION_LOG_*` (if durable
   deletion logging is claimed), and `SENTRY_*`. Record the deployment id and
   keep the build log with this report.
2. **Authenticated production smoke.** Sign in (or provide a synthetic account
   whose verification email is completed) and exercise: create/save an entry,
   lock/unlock, reload persistence, an image upload + read, search, `/memory`,
   and account deletion on a throwaway account. This is the only uncovered
   release-gate class; everything else passed.
3. **Provider console items** from
   `internal-docs/runbooks/PRODUCTION_DEPLOYMENT_CHECKLIST.md` §2–§7:
   Atlas backup/PITR + restore test, R2 backup bucket and least-privilege
   tokens, dedicated deletion-log bucket (PutObject-only), monitoring
   heartbeats, and a provider-backed staging DR drill.
4. **Native release gate.** Run a physical-device pass before any store
   submission; native remains unreleased by design.

---

## Evidence index

- Security: `internal-docs/SECURITY_AUDIT_REPORT.md`,
  `SECURITY_ARCHITECTURE.md`
- Data architecture: `DATA_ARCHITECTURE_DESIGN.md`,
  `DATA_ARCHITECTURE_REFACTOR_REPORT.md`
- Editor lifecycle: `EDITOR_LIFECYCLE_DESIGN.md`,
  `EDITOR_LIFECYCLE_REFACTOR_REPORT.md`
- Memory Instrument: `MEMORY_INSTRUMENT_FINAL_REPORT.md`,
  `MEMORY_INSTRUMENT_EXECUTION.md`, `MEMORY_INSTRUMENT_DELETION_LEDGER.md`
- Operations: `internal-docs/runbooks/` (deployment checklist, rollback,
  database/R2/full DR, account recovery, deletion retention)
- Release commit: `9c52782` (branch `dev`; `main` fast-forwarded to it)
