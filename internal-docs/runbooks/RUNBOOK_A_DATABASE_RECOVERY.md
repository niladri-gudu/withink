# Runbook A — Database Recovery

Status: **Documented.** No production/staging restore has been executed. Every
provider-console action below is **BLOCKED / NOT RUN** until an authorized
operator performs it in the named environment.

The database holds **ciphertext only** for zero-knowledge accounts. Restoring it
never requires (and must never receive) a Diary Password, Recovery Key, master
key, or plaintext entry. A restore is a byte-for-byte copy of ciphertext plus
non-secret metadata.

---

## 1. Preconditions

| Requirement | Detail |
|---|---|
| Authorization | Written approval naming the exact environment and database (`withink_prod` / `withink_dev`). |
| Role | Atlas **Project Backup Manager** or **Project Owner**. Read-only diagnosis needs `Project Read Only`. |
| Secret channel | The operator supplies `MONGODB_URI` through the approved secret manager. Never copy it from a committed file and never paste it into a ticket or chat. |
| Isolated target | Restore into a **fresh** database or cluster first. Never restore over live data without the no-overwrite guard. |
| Evidence | Record timestamps, snapshot ids, row counts, and checksums in the incident log. |

Provider tiers (verify the actual tier in Atlas — do not assume):

| Tier | Backup | Retention | PITR |
|---|---|---|---|
| Free / M0 | Daily snapshot (private preview) | Last **4** | No |
| Flex | Daily snapshot | Last **8** | No |
| M10+ | Cloud Backup (continuous or snapshot) | Configurable | Yes, if continuous is enabled |

> The repository does **not** prove which tier production uses. Confirm it in
> the Atlas console before choosing a recovery point.

---

## 2. Detect a database failure

Signals:

- `/api/health` stays 200 (it is dependency-free by design) while journal
  requests fail with explicit DB errors — do **not** expect the liveness probe
  to page on DB faults.
- Sentry: `MongoServerSelectionError`, `MongoNetworkError`, timeout spans.
- Atlas alerts: connections, disk %, replication lag.
- `dr:status` reports `database: MISSING` or `STALE`.

Triage: Atlas metrics first, then Sentry traces. A cache (Redis) blip is not a
database outage.

---

## 3. Select a recovery point

1. Determine the target time **T** (last known-good write).
2. In Atlas: **Backup → Snapshots** (or **Continuous Backup → Restore** for
   M10+ PITR). Record the snapshot id and timestamp.
3. Prefer the newest snapshot at or before **T**. For an account-deletion
   incident, capture the deletion manifest (Runbook E) **before** restoring.
4. Never pick a snapshot newer than the incident if corruption was introduced
   before it.

---

## 4. Restore into an isolated environment

### 4a. Atlas managed restore (preferred for M10+)

Console: **Backup → Restore →** choose the snapshot → restore to a **new
cluster** or a new database in an isolated project. CLI equivalent:

```sh
# Requires an authorized Atlas API key; never echo the key.
atlas backups restore <clusterName> <snapshotId> \
  --targetClusterName <isolated-cluster> \
  --targetGroupId <projectId>
```

### 4b. Portable dump/restore (any tier)

The repository tooling refuses non-local targets by design. For an authorized
staging/production run, either use the provider console/jump host, or run the
reviewed commands there and attest the output.

Local verification of the procedure (synthetic data, disposable `mongo:7`):

```sh
pnpm --filter @withink/app dr:mongo-verify -- --metadata-out ./backup-metadata/mongo.json
```

Operator-supplied dump (run only on an authorized host with the real URI in the
environment — the URI is never printed):

```sh
mongodump --uri "$MONGODB_URI" --db withink_prod --archive=withink_prod.gz --gzip
```

Restore into a **fresh** database name:

```sh
mongorestore --uri "$MONGODB_URI" --gzip --archive=withink_prod.gz \
  --nsFrom='withink_prod.*' --nsTo='withink_restore.*'
```

---

## 5. Validate the restored database

Run against the isolated restore target:

```sh
pnpm --filter @withink/app dr:consistency -- \
  --mongo-uri "$RESTORE_MONGODB_URI" --db withink_restore \
  --bucket "$R2_BUCKET_NAME" --public-base "$R2_PUBLIC_URL" \
  --env-prefix "" --json-out ./backup-metadata/consistency.json
```

Expected:

- Collections present: `user`, `account`, `session`, `verification`, `entries`,
  `clientencryptionsettings`, `locksettings`, `notebooks`, `letters`, `feedback`,
  `billingaccounts`, notification collections.
- `entries` indexes: `userId_1_date_1` (unique), `userId_1_notebookId_1_date_-1`,
  `userId_1_deletedAt_1_updatedAt_1`.
- No plaintext, master key, recovery code, or Diary Password in the archive
  (proven by `dr:mongo-verify` on synthetic data).
- Ciphertext checksums match the backup manifest.
- Account ↔ entry ↔ settings linkage intact.
- Tombstones (`deletedAt`) preserved.

Application compatibility:

1. Deploy the **same or newer** code version that wrote the snapshot.
2. Run an additive migration only if the schema advanced (see
   `migrate-phase4b.mjs` for the local-only pattern).
3. Never drop `rev`, `deletedAt`, or their indexes during recovery.
4. Boot the app against the restore target in an isolated project and confirm
   `/api/health` plus a real encrypted unlock (Runbook C §6).

---

## 6. Deletion reconciliation (required before promotion)

A backup at T0 cannot know about deletions at T1. Apply the deletion manifest
exported for the outage window:

```sh
# Dry-run first (default):
pnpm --filter @withink/app dr:reconcile -- \
  --manifest ./deletions.json --mongo-uri "$RESTORE_MONGODB_URI" \
  --db withink_restore

# Apply after reviewing the dry-run counts:
pnpm --filter @withink/app dr:reconcile -- \
  --manifest ./deletions.json --mongo-uri "$RESTORE_MONGODB_URI" \
  --db withink_restore --apply --confirm withink_restore \
  --with-objects --bucket "$R2_BUCKET_NAME" --endpoint "$R2_ENDPOINT" --env-prefix ""
```

If no manifest exists for the outage window, the restore is **PARTIAL** on the
no-resurrection guarantee. Record that explicitly; do not silently promote.

---

## 7. Promote (authorized only)

1. Take a fresh backup of the current target (even if degraded) for forensics.
2. Repoint the application's `MONGODB_URI` to the validated restore target.
3. Redeploy/restart; env changes require a new deployment.
4. Confirm `/api/health`, sign-in, encrypted unlock, and a read of a known entry.
5. Watch Sentry and Atlas for 30 minutes.
6. Preserve the old database (read-only) until the incident is closed.

---

## 8. Expected outputs

- `dr:mongo-verify`: `16/16 checks passed` (synthetic, local).
- `dr:consistency`: `PASS — no actionable inconsistencies found`, or an exact
  list of orphaned/missing references.
- `dr:reconcile`: `would delete N account document(s), M entry document(s), K object(s)`
  in dry-run, then `deleted …` after `--apply`.

## 9. Do not

- Do not restore over the live database.
- Do not skip the deletion manifest.
- Do not introduce a client-side decryption step into the restore.
- Do not log the URI, snapshot id in a public channel, or any secret.
- Do not claim a restore succeeded without a browser-level decrypt check.
