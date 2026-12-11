# Runbook B — R2 Object Recovery

Status: **Documented.** The production bucket's versioning, lifecycle and
backup-bucket configuration are **BLOCKED / NOT RUN** (provider console only).

---

## 1. What lives in R2

Object keys are `[dev-]{journal|avatars|system}/<userId>/<path>`:

| Category | Content | Server-readable reference |
|---|---|---|
| `journal/` | Images embedded in journal entries | **No** — only inside encrypted entry HTML/JSON |
| `avatars/` | Profile portrait | Yes — `user.image` |
| `system/` | Feedback/issue screenshots | Yes — `feedback.imageUrl` |

Because journal references are encrypted, the server **cannot** verify that a
journal object is still referenced or that a referenced object still exists.
That is by design and is why the consistency checker reports journal objects as
"unverifiable" rather than guessing.

---

## 2. Provider capabilities (verify in the console)

- **Cloudflare R2 object versioning** entered open beta in early 2026: per-bucket
  opt-in, overwrites create a new version, deletes create a **delete marker**,
  and prior versions are recoverable by copying them back or removing the marker.
  Beta limitations include no object lock and no versioning for multipart uploads
  above a size threshold. Once enabled it cannot be disabled without deleting all
  versions, and noncurrent versions count toward storage (use a lifecycle rule to
  expire them).
- **Lifecycle rules** can expire current objects, abort incomplete multipart
  uploads, and expire noncurrent versions.
- R2 does **not** provide a managed point-in-time restore of the bucket.

Current bucket settings: **UNVERIFIED.** Do not assume versioning is enabled.

---

## 3. Recommended recovery strategy

Two layers, in order of preference:

1. **Separate backup bucket (provider-agnostic, deterministic).** Mirror every
   object to `withink-dr-backup` on a schedule (daily + before risky changes).
   This works regardless of the versioning beta and gives an explicit recovery
   point. Small incremental cost; document it.
2. **Versioning (optional, beta).** Enable it only after deciding how account
   deletion will purge *all versions* (see §6). It protects against accidental
   overwrite/delete without a separate copy.

The isolated drill proves layer 1:

```sh
pnpm --filter @withink/app dr:r2-verify -- --metadata-out ./backup-metadata/objects.json
```

It seeds synthetic objects, copies them to a backup bucket, overwrites/deletes
in the primary, proves the backup copies retain the original SHA-256, restores
them, and re-runs the consistency checker. **It is a local S3-mock simulation
(`adobe/s3mock`), not Cloudflare R2.**

---

## 4. Detect missing or corrupted objects

- Users report broken images in the editor (the `/api/media/<key>` proxy 404s).
- Sentry: `NoSuchKey` / `NotFound` from the media proxy (no object body is ever
  logged).
- Consistency checker (read-only, keys/metadata only):

```sh
DR_ALLOW_REMOTE=1 R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… \
pnpm --filter @withink/app dr:consistency -- \
  --allow-remote --mongo-uri "$MONGODB_URI" --db withink_prod \
  --bucket "$R2_BUCKET_NAME" --endpoint "$R2_ENDPOINT" \
  --public-base "$R2_PUBLIC_URL" --env-prefix "" --json-out report.json
```

The report lists exactly the orphaned objects and the missing
`user.image`/`feedback.imageUrl` references. Journal objects are counted per
user as unverifiable.

---

## 5. Restore objects

### 5a. From the backup bucket

```sh
# List what the backup holds for one user without printing credentials.
aws s3 ls "s3://$R2_BACKUP_BUCKET/journal/$USER_ID/" \
  --endpoint-url "$R2_ENDPOINT"

# Copy a specific object back (server-side copy within R2).
aws s3 cp "s3://$R2_BACKUP_BUCKET/journal/$USER_ID/<file>" \
  "s3://$R2_BUCKET_NAME/journal/$USER_ID/<file>" --endpoint-url "$R2_ENDPOINT"
```

A recursive copy is also valid but must be excluded from logs that could reveal
keys; prefer per-object copies for a targeted recovery.

### 5b. From versioning (only if verified enabled)

```sh
# Find the last good version id (do not paste signed URLs anywhere).
aws s3api list-object-versions --bucket "$R2_BUCKET_NAME" \
  --prefix "journal/$USER_ID/" --endpoint-url "$R2_ENDPOINT"

# Restore a prior version by copying it over the key.
aws s3api copy-object --bucket "$R2_BUCKET_NAME" \
  --key "journal/$USER_ID/<file>" \
  --copy-source "$R2_BUCKET_NAME/journal/$USER_ID/<file>?versionId=<id>" \
  --endpoint-url "$R2_ENDPOINT"

# If a delete marker hides it, remove the marker (needs its version id).
aws s3api delete-object --bucket "$R2_BUCKET_NAME" \
  --key "journal/$USER_ID/<file>" --version-id "<delete-marker-id>" \
  --endpoint-url "$R2_ENDPOINT"
```

---

## 6. Validate checksums

Before and after a restore, compute SHA-256 of the object bytes and compare to
the backup manifest. The drill emits `objectCount` and per-object checksums; the
consistency checker never reads bodies. For an operator spot-check:

```sh
aws s3 cp "s3://$R2_BUCKET_NAME/journal/$USER_ID/<file>" - \
  --endpoint-url "$R2_ENDPOINT" | sha256sum
```

Expected: the same digest recorded at backup time.

---

## 7. Orphaned objects

An object whose `<userId>` no longer exists in the `user` collection is orphaned
(account-deletion residue or prior failed cleanup). Do **not** bulk-delete from
the report blindly:

1. Confirm the account is intentionally gone (not a transient restore gap).
2. Use the deletion reconciliation tool (Runbook E) with the account manifest.
3. Re-run the consistency checker; orphan count must reach 0.

---

## 8. Versioning vs. "delete means delete" (important)

If versioning is enabled, the app's account-deletion path (a plain
`DeleteObjects` call) only creates **delete markers** — the object versions
remain until a lifecycle rule expires them. That conflicts with the privacy
promise unless handled. Choose one:

- **No versioning + separate backup bucket** (recommended until deletion is
  version-aware), or
- Versioning with a lifecycle rule that expires noncurrent versions within the
  documented window, and an account-deletion step that explicitly deletes all
  versions (`list-object-versions` → delete each `VersionId`).

Document the chosen policy in the privacy policy's retention section.

---

## 9. Do not

- Do not log signed URLs, access keys, or object bodies.
- Do not assume versioning is on.
- Do not delete orphaned objects without confirming the owning account is gone.
- Do not treat the local S3-mock drill as proof of production R2 recovery.
