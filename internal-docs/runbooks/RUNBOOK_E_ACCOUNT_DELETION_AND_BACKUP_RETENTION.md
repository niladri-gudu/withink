# Runbook E — Account Deletion & Backup Retention

Status: **Documented.** Provider retention values are **BLOCKED / UNVERIFIED**
until confirmed in the Atlas and R2 consoles.

The hard requirement: **a restore must not silently resurrect a deleted account
or entry.** This runbook defines the semantics and the reconciliation step that
makes that true (or explicitly reports when it cannot be).

---

## 1. Deletion semantics (current implementation)

### Entry deletion

- Deletion is a **tombstone**: `deletedAt` is set, content is blanked, and `rev`
  increments. The manifest (`/api/sync/manifest`) reports the date as deleted, so
  other devices prune it and a stale queued push cannot re-create it.
- Tombstones are retained **30 days** and GC'd by `GET /api/cron/maintenance`
  (`TOMBSTONE_RETENTION_DAYS = 30`). The window must exceed any realistic offline
  period.
- Before the GC runs, the entry's *document* still exists (with blank content) so
  the deletion propagates. After GC, it is physically gone from the live DB.
- A backup taken before the deletion contains the pre-deletion ciphertext.

### Account deletion (`deleteAccountAction`)

Order of operations:

1. Re-authenticate credential accounts (password + rate limit).
2. Best-effort Dodo subscription cancellation.
3. Delete app collections: `entries`, `locksettings`,
   `clientencryptionsettings`, `feedback`, `letters`, `billingaccounts`.
4. Invalidate per-user Redis caches.
5. Delete all R2 objects under `[dev-]{journal|avatars|system}/<userId>/`.
6. Delete Better Auth rows: `user`, `session`, `account`, `verification`.

**Known risk (open):** the steps are not atomic. Mongo app rows are deleted
before R2; if R2 deletion fails, the action returns an error but the Mongo data
is already gone, leaving orphaned objects. The consistency checker surfaces these
orphans; the reconciliation tool can remove them. This ordering should be
hardened (soft-delete + async purge) before production scale.

---

## 2. Retention of deleted data in backups

A backup is a point-in-time copy; deleting from the live database does not delete
from existing backups.

| Store | Retention | Deleted data persists until |
|---|---|---|
| Atlas M0 snapshots | last **4** daily | ~4 days after snapshot (private preview; verify) |
| Atlas Flex snapshots | last **8** daily | ~8 days |
| Atlas M10+ Cloud Backup | configurable | per configured policy |
| R2 backup bucket | operator-defined | per lifecycle/retention rule |
| R2 versioning (if enabled) | noncurrent versions until lifecycle expires | per lifecycle rule |

**Do not claim immediate physical deletion from backups.** The accurate statement
is: *deleted data is removed from the live service promptly and ages out of
backups on the provider's retention cycle.* The privacy policy must say this.

---

## 3. Preventing resurrection after a restore

A backup at **T0** cannot know about a deletion at **T1 > T0**. Two mechanisms:

### 3a. Tombstones (entries, within the window)

If the restore point is **after** the tombstone was written, the restored entry
is already blanked/tombstoned and clients treat it as deleted. No action needed
beyond preserving `deletedAt`/`rev` (the restore tooling verifies this).

If the restore point is **before** the tombstone, the restored DB contains the
pre-deletion entry. It will reappear unless reconciled.

### 3b. Deletion manifest (accounts and old entries)

Export a deletion manifest for the outage window from the append-only deletion
log / provider audit feed:

```json
{
  "version": 1,
  "generatedAt": "2026-12-02T12:00:00.000Z",
  "accounts": [{ "userId": "…", "deletedAt": "2026-12-01T00:00:00.000Z" }],
  "entries": [
    { "userId": "…", "date": "2026-11-01", "deletedAt": "2026-12-01T00:00:00.000Z" }
  ]
}
```

Apply it to the isolated restore target (dry-run first):

```sh
pnpm --filter @withink/app dr:reconcile -- \
  --manifest ./deletions.json --mongo-uri "$RESTORE_MONGODB_URI" \
  --db withink_restore

# Review the reported counts, then:
pnpm --filter @withink/app dr:reconcile -- \
  --manifest ./deletions.json --mongo-uri "$RESTORE_MONGODB_URI" \
  --db withink_restore --apply --confirm withink_restore \
  --with-objects --bucket "$R2_BUCKET_NAME" --endpoint "$R2_ENDPOINT" --env-prefix ""
```

The tool:

- validates and deduplicates the manifest (version, ISO timestamps, date shape);
- deletes account-scoped documents across every app collection;
- deletes entry documents by `{userId, date}`;
- with `--with-objects`, deletes all object prefixes for deleted accounts.

It **cannot** map journal image objects to individual deleted entries (the
references are encrypted). After an entry-level deletion + restore, run the
consistency checker to surface any orphaned journal objects.

### 3c. When no manifest exists

If the deletion log for the outage window is unavailable, the restore is
**PARTIAL** on no-resurrection. State this explicitly in the incident record and
to the Security lead. Do not silently promote. Prefer a restore point **after**
the last known deletion when one is available.

### 3d. The durable deletion log (implemented)

The log is now a first-class, append-only store in **object storage**, not in
MongoDB — restoring the database must not roll deletion history back.

**Runtime writer** (`apps/app/src/server/deletion-log.ts`):

- Records `account.deleted`, `entry.deleted`, and `entry.restored`.
- Entry deletions/restores are written through `JournalService`; account
  deletion writes **before** destroying data (write-ahead). All writes are
  best-effort and never fail a user's deletion.
- Each event is an immutable object at
  `v1/<kind>/<userId>/<date|_>/<eventId>.json`, written with
  `IfNoneMatch: "*"` (create-only). The runtime exposes **no delete/overwrite**.
- The event id is deterministic, so retries and crash-then-backfill collapse onto
  the same object (idempotent, duplicate-detectable).
- No journal plaintext, ciphertext, Recovery Key, or master key is ever stored.

**Configuration** (all optional; unset => log disabled => recovery PARTIAL):

| Variable | Purpose |
|---|---|
| `DELETION_LOG_BUCKET` | Dedicated bucket (NOT the media bucket). |
| `DELETION_LOG_ACCOUNT_ID` | Optional account; falls back to `R2_ACCOUNT_ID`. |
| `DELETION_LOG_ACCESS_KEY_ID` / `DELETION_LOG_SECRET_ACCESS_KEY` | **PutObject-only** credentials. In production these MUST be a distinct, least-privilege token (no delete, no bucket-admin); see §7. |

**Operations:**

```sh
# After EVERY successful database backup: mark the log complete-through now.
pnpm --filter @withink/app dr:checkpoint -- --covered-through "$(date -u +%FT%T.000Z)"

# Repair events missed if a process died between tombstone write and log append.
pnpm --filter @withink/app dr:backfill-deletions -- \
  --mongo-uri "$MONGODB_URI" --db withink_prod     # dry-run; add write creds to apply

# Export the recovery manifest + completeness sidecar (exit 2 = PARTIAL).
pnpm --filter @withink/app dr:export-deletions -- \
  --out ./deletions.json --checkpoint-max-age-minutes 1440
```

`dr:reconcile` honours the sidecar: pass `--meta ./deletions.json.meta.json`.
An incomplete/unverified history is reported PARTIAL and `--apply` is refused
unless the operator passes `--allow-partial` (recorded in the incident log).
`--assume-complete` overrides when no sidecar exists (operator takes
responsibility).

**Known limitations (state them, do not paper over):**

- Account rows are hard-deleted, so a missed account event cannot be backfilled;
  the write-ahead write is the mitigation.
- Entry image objects cannot be mapped from an entry deletion (references are
  encrypted); run `dr:consistency` after reconciling entry deletions.
- Provider bucket creation, least-privilege credentials, and the checkpoint
  schedule are **BLOCKED** until an operator configures them (see
  `PRODUCTION_DEPLOYMENT_CHECKLIST.md`).

---

## 4. Account deletion after a restore

If a user requests deletion after a restore:

1. Run the normal in-app deletion (preferred) so the live DB and bucket are
   purged and caches invalidated.
2. Export the deletion to the append-only deletion log (or record it in the
   incident manifest) so a future restore can replay it.
3. Do not restore a deleted account from backup unless legally required and
   approved; doing so resurrects data the user asked to erase.

---

## 5. Legal / privacy implications

- Erasure is *from the live service promptly* and *from backups on the provider's
  retention cycle*. This must be stated accurately (see the privacy policy
  retention section).
- Encrypted backups mean an operator with backup access still cannot read the
  journal — the zero-knowledge guarantee survives retention.
- Deletion manifests contain **user ids and dates only** — never content, keys,
  or recovery material. Store them in the access-controlled operational store,
  not in the app database.
- A restore is an availability action, not a lawful basis to keep data a user
  deleted; always reconcile before promotion.

---

## 6. Verification checklist

- [ ] Manifest validates (`version: 1`, ISO timestamps, `YYYY-MM-DD` dates).
- [ ] Dry-run counts reviewed.
- [ ] `--apply` used with `--confirm <db>` matching the restore target.
- [ ] Object purge run for deleted accounts.
- [ ] Consistency checker PASS (no orphans).
- [ ] Restored DB contains no account/entry from the manifest.
- [ ] Incident record states whether a manifest was available.

## 7. Do not

- Do not hard-delete entries from the live DB without a tombstone (breaks
  propagation and lets stale clients resurrect).
- Do not run `--apply` without `--confirm` and a dry-run review.
- Do not claim backups are erased immediately.
- Do not put journal content, keys, or recovery codes in a deletion manifest.
