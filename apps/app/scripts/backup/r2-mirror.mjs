#!/usr/bin/env node
/**
 * Mirror the primary R2 bucket into a SEPARATE backup bucket.
 *
 * Why: R2 has no managed point-in-time restore. Recovery depends on an
 * independent copy in a different bucket, ideally under separate credentials.
 * This tool only READS the primary bucket and WRITES the backup bucket — it
 * never deletes or modifies originals, and it never deletes backup objects
 * (append-only safety; remove stale backups only via a documented lifecycle
 * policy). Re-running is idempotent: an object whose stored source SHA-256
 * already matches is skipped.
 *
 * For every object it:
 *   1. downloads the source body and computes SHA-256,
 *   2. writes it to the backup bucket preserving key, content type, cache
 *      control, content encoding/disposition and custom metadata, stamped with
 *      `withink-sha256` + `withink-source-etag`,
 *   3. re-HEADs the backup object and verifies length + stored checksum.
 * Any mismatch marks the run a failure (exit 1) and is listed in the metadata.
 *
 * Credentials: source uses R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY; the backup
 * bucket should use a DEDICATED, least-privilege key
 * (R2_BACKUP_ACCESS_KEY_ID/R2_BACKUP_SECRET_ACCESS_KEY), falling back to the
 * source key only for local drills. Nothing secret is ever logged.
 *
 * Local-only unless `--allow-remote` AND DR_ALLOW_REMOTE=1.
 *
 * Usage:
 *   R2_BUCKET_NAME=withink R2_BACKUP_BUCKET=withink-dr-backup \
 *   R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... \
 *   node scripts/backup/r2-mirror.mjs --metadata-out ./backup-metadata/objects.json
 */

import fs from "node:fs";
import path from "node:path";

import { createS3Client, isLocalEndpoint, redactUri } from "./lib.mjs";
import { mirrorBuckets } from "./r2-mirror-lib.mjs";

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index !== -1 ? process.argv[index + 1] : fallback;
}
function flag(name) {
  return process.argv.includes(`--${name}`);
}

const allowRemote = flag("allow-remote");
const dryRun = flag("dry-run");
const prefix = arg("prefix", "");
const endpoint =
  arg("endpoint") ||
  process.env.R2_ENDPOINT ||
  (process.env.R2_ACCOUNT_ID
    ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
    : "");
const sourceBucket = arg("source-bucket") || process.env.R2_BUCKET_NAME || "";
const backupBucket =
  arg("backup-bucket") || process.env.R2_BACKUP_BUCKET || "";
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
const backupAccessKeyId =
  process.env.R2_BACKUP_ACCESS_KEY_ID || accessKeyId;
const backupSecretAccessKey =
  process.env.R2_BACKUP_SECRET_ACCESS_KEY || secretAccessKey;
const metadataOut = arg("metadata-out", "");

if (!endpoint || !sourceBucket || !backupBucket) {
  console.error(
    "Required: R2_BUCKET_NAME (source), R2_BACKUP_BUCKET (backup) and an endpoint/account id",
  );
  process.exit(2);
}
if (sourceBucket === backupBucket) {
  console.error("[r2-mirror] source and backup buckets must differ");
  process.exit(2);
}
if (!isLocalEndpoint(endpoint) && !(allowRemote && process.env.DR_ALLOW_REMOTE === "1")) {
  console.error(
    "[r2-mirror] refusing a remote endpoint without --allow-remote + DR_ALLOW_REMOTE=1",
  );
  process.exit(2);
}
if (!accessKeyId || !secretAccessKey) {
  console.error("[r2-mirror] missing source credentials in the environment");
  process.exit(2);
}

const startedAt = new Date().toISOString();
const source = await createS3Client({
  endpoint,
  region: "auto",
  forcePathStyle: isLocalEndpoint(endpoint),
  accessKeyId,
  secretAccessKey,
});
const backup =
  backupAccessKeyId && backupSecretAccessKey
    ? await createS3Client({
        endpoint,
        region: "auto",
        forcePathStyle: isLocalEndpoint(endpoint),
        accessKeyId: backupAccessKeyId,
        secretAccessKey: backupSecretAccessKey,
      })
    : source;

const commands = await import("@aws-sdk/client-s3");

let totals;
let failures;
let objectCount;
try {
  const result = await mirrorBuckets({
    source,
    backup,
    sourceBucket,
    backupBucket,
    commands,
    prefix,
    dryRun,
  });
  totals = result.totals;
  failures = result.failures;
  objectCount = result.objectCount;
} catch (error) {
  console.error(`[r2-mirror] failed to list/copy: ${error?.message || error}`);
  process.exit(1);
}

console.log(
  `[r2-mirror] ${sourceBucket} -> ${backupBucket} via ${redactUri(endpoint)} ` +
    `(${objectCount} object(s), prefix="${prefix}")`,
);

const completedAt = new Date().toISOString();
const status = totals.failed === 0 ? "success" : "failure";
console.log(
  `[r2-mirror] ${status}: copied ${totals.copied}, skipped ${totals.skipped}, ` +
    `failed ${totals.failed} (scanned ${totals.scanned}, ${totals.bytes} bytes)` +
    `${dryRun ? " — dry-run" : ""}`,
);
if (failures.length > 0) {
  console.error(`[r2-mirror] failed keys (first 20):`);
  for (const key of failures.slice(0, 20)) console.error(`  - ${key}`);
}

if (metadataOut) {
  // Shape compatible with dr:status's strict whitelist (target/provider/
  // status/timestamps/objectCount). Extra fields are safe, non-secret counts.
  const record = {
    target: "objects",
    provider: "r2",
    status,
    startedAt,
    completedAt,
    objectCount: totals.copied + totals.skipped,
    copied: totals.copied,
    skipped: totals.skipped,
    failed: totals.failed,
    bytes: totals.bytes,
  };
  fs.mkdirSync(path.dirname(path.resolve(metadataOut)), { recursive: true });
  fs.writeFileSync(metadataOut, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`[r2-mirror] wrote ${metadataOut}`);
}

process.exit(status === "success" ? 0 : 1);
