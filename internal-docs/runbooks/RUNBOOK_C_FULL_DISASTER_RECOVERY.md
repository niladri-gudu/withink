# Runbook C — Full Disaster Recovery

Status: **Documented.** No production failover has been executed. Provider
actions are **BLOCKED / NOT RUN** until authorized.

Use this runbook when the database **and/or** object storage is lost, corrupted,
or inconsistent. Database-only recovery is Runbook A; object-only recovery is
Runbook B.

---

## 1. Incident declaration

| Severity | Example | Response |
|---|---|---|
| SEV-1 | Journal reads/writes failing for many users; suspected data loss | Declare immediately; page on-call. |
| SEV-2 | Degraded reads; a subset of media failing | Same-day response. |
| SEV-3 | Single-account corruption | Support-led, no broad page. |

Declare in the incident channel. Record: start time, suspected cause,
affected environments, and the last known-good write time **T**.

### Roles

| Role | Responsibility |
|---|---|
| Incident Commander (IC) | Owns the timeline, decisions, and go/no-go for promotion. |
| Database operator | Atlas snapshots/PITR, restore, validation (Runbook A). |
| Storage operator | R2 backup bucket / versioning recovery (Runbook B). |
| Security lead | Confirms no plaintext/key was exposed; approves credential rotation if needed. |
| Comms | Status page and user updates. |

One person may hold multiple roles in a small team — name them explicitly.

---

## 2. Freeze writes

1. Put the app in maintenance mode (or scale to zero) **before** restoring, so no
   new ciphertext lands in a database that is about to be replaced.
2. Record **T** = the newest write you intend to keep.
3. Do not delete the degraded database or bucket; preserve for forensics.

---

## 3. Coordinate database and object recovery

MongoDB and R2 cannot be restored independently without checking consistency:

- Restoring MongoDB to **T1** and R2 to **T2** (T1 ≠ T2) can produce entries that
  reference objects created after T1, or objects deleted after T1 that the
  restored database expects.
- Choose the **same recovery point** where possible. If the providers only expose
  different points, pick the earlier of the two for both, then reconcile.

Order of operations:

1. Restore the **database** first (Runbook A) into an isolated target.
2. Restore **objects** to the matching point (Runbook B).
3. Apply the **deletion manifest** (Runbook E) to both.
4. Run the **consistency checker** (below).
5. Only then promote.

The checker cannot verify journal-image references (they are encrypted), so:

- Missing server-readable references (`user.image`, `feedback.imageUrl`) are
  hard failures.
- Orphaned objects are hard failures (deletion residue or drift).
- Journal objects are reported **per user** as unverifiable; a user-visible
  broken image is the only definitive signal. Where possible, spot-check a
  sample of known entries in a real browser after promotion (step 6).

---

## 4. Recovery verification

```sh
# Database round-trip (synthetic, local) — proves the procedure itself:
pnpm --filter @withink/app dr:mongo-verify -- --metadata-out ./backup-metadata/mongo.json

# Cross-system consistency against the isolated restore target:
pnpm --filter @withink/app dr:consistency -- \
  --mongo-uri "$RESTORE_MONGODB_URI" --db withink_restore \
  --bucket "$R2_BUCKET_NAME" --endpoint "$R2_ENDPOINT" \
  --public-base "$R2_PUBLIC_URL" --env-prefix "" --json-out ./backup-metadata/consistency.json
```

Acceptance before promotion:

- `dr:mongo-verify` → `16/16 checks passed`.
- `dr:consistency` → `PASS`.
- Ciphertext checksums match the backup manifest.
- Indexes and collection set match (Runbook A §5).
- Deletion manifest applied (or explicitly recorded as unavailable → PARTIAL).

---

## 5. Prove client-side decryption

A database restore that no browser can decrypt is not a recovery. Before
promotion, prove the end-to-end path on an isolated environment:

```sh
# Real Chromium + real WebCrypto + real mongodump/mongorestore.
# Destructive: it drops the disposable harness database. Run it ALONE.
DR_DRILL=1 pnpm --filter @withink/app exec playwright test e2e/dr
```

The drill creates an encrypted account, writes/syncs entries, dumps the DB,
drops it, restores it, destroys the browser, recovers on a fresh browser with the
Recovery Key and a new Diary Password, decrypts every entry, and proves the
ciphertext fingerprints are unchanged and the old password is rejected.

**This drill proves the procedure on synthetic data in an isolated harness — it
is not proof that the production snapshot/Bucket is recoverable.** After a real
restore, ask a willing internal test account (with a Recovery Key) to unlock one
entry in a browser against the restored environment.

The server must never see plaintext or the master key at any step. If any log,
trace, or tool output contains plaintext journal content or key material, stop
the recovery and treat it as a security incident.

---

## 6. Controlled return to service

1. Promotion approval from the IC and Security lead (written).
2. Repoint `MONGODB_URI` / R2 config to the validated targets; redeploy.
3. Canary: sign in, unlock an encrypted diary, read a known entry, upload and
   read back a small image, export a ZIP.
4. Watch Sentry, Atlas, and R2 for 30 minutes: 5xx rate, DB errors, `NoSuchKey`.
5. Announce on the status page.
6. Run `dr:status` with the new backup metadata; confirm HEALTHY.
7. Schedule a post-incident restore re-verification and file the incident report.

---

## 7. RPO / RTO targets (proposed, not measured)

| Configuration | RPO | RTO (proposed) |
|---|---|---|
| Atlas M10+ continuous backup + R2 backup bucket | minutes | 2–4 h |
| Atlas daily snapshot (Flex, 8 retained) + R2 backup bucket | ≤ 24 h | 4–8 h |
| Atlas daily snapshot (M0, 4 retained) | ≤ 24 h | 4–8 h |
| No provider backup (current repo evidence) | **unbounded** | **not achievable** |

These are targets with trade-offs, not measured results. Measure RTO in the
first authorized staging drill (restore + validate + browser decrypt) and record
the actual number in the Phase 4C report's measurement table.

## 8. Do not

- Do not promote a restored database before the consistency and deletion checks.
- Do not attempt to "decrypt" anything server-side to validate.
- Do not rotate production credentials during recovery unless the Security lead
  confirms exposure.
- Do not mark the incident resolved until a real browser decrypt succeeds.
