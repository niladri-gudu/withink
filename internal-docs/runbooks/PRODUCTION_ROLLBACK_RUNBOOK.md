# Production Rollback Runbook — Withink

Purpose: restore service safely after a bad release or data incident **without**
compromising the zero-knowledge model or resurrecting deleted data.

This is the on-call quick path. The detailed procedures live in
`internal-docs/runbooks/` (A database, B objects, C full DR, D account recovery,
E deletion/retention). Read them before a destructive step.

**Non-negotiables**
- Never read, log, or move journal plaintext, Recovery Keys, master keys, or
  passwords. All journal data is ciphertext end-to-end; recovery is proven only
  by a real browser decrypt.
- Never restore over the live database. Restore into an isolated namespace,
  validate, then switch `MONGODB_URI`.
- Never claim recovery success without (a) the deletion log reconciled and
  (b) a fresh browser completing the real Recovery-Key flow.
- Preserve additive Phase 4B fields (`rev`, `deletedAt`) and their indexes —
  never drop them; older code tolerates them.

---

## Decision matrix

| Symptom | Go to |
|---|---|
| New deploy broken, previous version fine | §1 (Vercel rollback) |
| Migration/backfill failed mid-run | §2 |
| Need to revert application code only | §3 |
| Corruption / data loss in MongoDB | §4 (restore) |
| Missing/lost media objects | §5 (R2) |
| Restore done but deletions may reappear | §6 (reconcile) |
| Post-restore sign-in/recovery questions | §7 |

---

## 1. Failed deployment (fast path)

1. Vercel → app project → **Deployments** → previous known-good → **Promote**
   (instant, no rebuild). Repeat for the docs project if affected.
2. Post-promote smoke: `/api/health` 200; sign in; unlock + read a known entry;
   upload/read an image.
3. Watch Sentry and Vercel logs 15–30 min.
4. Record: failed deployment id, promoted-to id, reason.
- If the bad deploy already ran a **write** migration, rollback alone may not be
  enough → §2.

## 2. Database migration failure

Migrations are **additive** (`scripts/migrate-phase4b.mjs`, local-only guard).
1. Stop the migration; capture the failing revision/collections.
2. Re-run the migration's **dry-run** to see what remains (idempotent).
3. If a partial write must be undone: take/replace from the **pre-migration
   snapshot** into an isolated target, validate (`dr:consistency`, collection +
   index parity), then switch. Do not `deleteMany` by hand on live.
4. Roll back code with §1. New fields are ignored by older code.
5. Re-run `dr:consistency` after the fix.

## 3. Application rollback (code)

1. Use §1 (Vercel Promoted rollback) — preferred over rebuilding.
2. Cloudflare/proxy and Next headers change only with the code; verify security
   headers (CSP, HSTS) and `/api/health` after promotion.
3. Confirm the deletion-log writer and DR tooling are unaffected (they are
   versioned in-repo and env-gated).

## 4. Database restore

Follow **RUNBOOK_A** in full. Summary:
1. **Freeze writes** (maintenance banner / scale down) — RUNBOOK_C §2.
2. Choose a restore point ≤ last-known-good. Prefer one **after** the last known
   deletion when possible.
3. Restore into an **isolated** namespace (Atlas restore-to-new-cluster or
   `mongorestore` to a fresh DB).
4. Validate: collection set, indexes (including `{userId,date}` unique and
   tombstone indexes), `dr:consistency` PASS.
5. **Reconcile deletions** → §6 (mandatory before promotion).
6. Browser decrypt check → §7.
7. Switch `MONGODB_URI`, redeploy, watch 30 min, keep the old DB read-only for a
   rollback window.

## 5. R2 recovery

Follow **RUNBOOK_B**. Summary:
1. Restore objects from the **separate backup bucket** (produced by
   `dr:r2-mirror`) or, only if versioning is verified, the prior version.
2. Verify SHA-256 against the mirror manifest (`withink-sha256` metadata) /
   `dr:r2-mirror` report.
3. Re-run `dr:consistency` until 0 orphans/missing.
4. Private media must still resolve through `/api/media/<key>` with session +
   unlock + ownership; never make `journal/` public as a shortcut.

## 6. Deletion reconciliation (no-resurrection)

A restored snapshot predates some deletions. Reconcile **before** promotion:
1. Export from the independent deletion log:
   ```sh
   pnpm --filter @withink/app dr:export-deletions -- \
     --out ./deletions.json --checkpoint-max-age-minutes 1440
   ```
   Exit `0` = complete; exit `2` = **PARTIAL** (inspect `deletions.json.meta.json`).
2. Repair gaps if a process died mid-write:
   ```sh
   pnpm --filter @withink/app dr:backfill-deletions -- --mongo-uri "$RESTORE_URI" --db withink_restore
   ```
3. Dry-run apply against the restore target, review counts:
   ```sh
   pnpm --filter @withink/app dr:reconcile -- --manifest ./deletions.json \
     --meta ./deletions.json.meta.json --mongo-uri "$RESTORE_URI" --db withink_restore
   ```
4. Apply (requires exact `--confirm`):
   ```sh
   pnpm --filter @withink/app dr:reconcile -- --manifest ./deletions.json \
     --meta ./deletions.json.meta.json --mongo-uri "$RESTORE_URI" --db withink_restore \
     --apply --confirm withink_restore --with-objects --bucket "$R2_BUCKET_NAME" \
     --endpoint "$R2_ENDPOINT" --env-prefix ""
   ```
   If history is PARTIAL, `--apply` is **refused** unless you pass
   `--allow-partial` — then record PARTIAL in the incident log and do **not**
   claim full no-resurrection.
5. Re-run `dr:consistency` and confirm the manifest's accounts/entries are gone.

## 7. User-facing recovery validation

After any restore, prove the user experience with a real browser:
1. Open a **completely fresh** browser context (no local state).
2. Sign in with a test account's email/password.
3. Complete **Recovery Key + new Diary Password** (real UI, no bypass).
4. Confirm all expected entries decrypt; private media loads; reload keeps the
   new password; the old password is rejected.
5. Confirm a deleted account/entry from the manifest does **not** appear.
6. Compare ciphertext fingerprints to the pre-incident record where available.

Record RPO/RTO actually observed; do not reuse the local Playwright drill
duration as a production RTO.

---

## Incident record (required fields)

- Time detected / time service restored.
- What failed and the root cause (best known).
- Deploy/snapshot/mirror ids used; deletion-log export completeness.
- Whether a deletion manifest was complete; if PARTIAL, who accepted it.
- Browser recovery validation result (fresh context).
- Follow-ups with owners.
