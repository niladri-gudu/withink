#!/usr/bin/env node
/**
 * Write a writer-health checkpoint to the deletion-log bucket.
 *
 * A checkpoint asserts "the deletion log is complete through `coveredThrough`".
 * `dr:export-deletions` fails closed (exit 2, PARTIAL) when the latest valid
 * checkpoint is older than the recovery window, so an outage of the deletion
 * writer cannot be mistaken for "nothing was deleted". Run this after EVERY
 * successful database backup and on a schedule at least as often as the
 * acceptable detection window (see MONITORING.md).
 *
 * Writes to `checkpoints/<compact-ISO>.json`; the key is unique per timestamp,
 * so this is append-only and repeatable.
 *
 * Usage:
 *   node scripts/backup/write-deletion-checkpoint.mjs \
 *     [--covered-through 2026-12-02T12:00:00.000Z] [--dry-run]
 */

import {
  createS3Client,
  isLocalEndpoint,
  redactUri,
} from "./lib.mjs";
import { DELETION_LOG_SCHEMA_VERSION } from "./deletion-log-lib.mjs";

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index !== -1 ? process.argv[index + 1] : fallback;
}
function flag(name) {
  return process.argv.includes(`--${name}`);
}

const allowRemote = flag("allow-remote");
const dryRun = flag("dry-run");
const coveredThrough = arg("covered-through", new Date().toISOString());
const endpoint =
  arg("endpoint") ||
  process.env.DELETION_LOG_ENDPOINT ||
  (process.env.DELETION_LOG_ACCOUNT_ID || process.env.R2_ACCOUNT_ID
    ? `https://${process.env.DELETION_LOG_ACCOUNT_ID || process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
    : "");
const bucket = arg("bucket") || process.env.DELETION_LOG_BUCKET || "";
const accessKeyId =
  process.env.DELETION_LOG_ACCESS_KEY_ID || process.env.R2_ACCESS_KEY_ID;
const secretAccessKey =
  process.env.DELETION_LOG_SECRET_ACCESS_KEY ||
  process.env.R2_SECRET_ACCESS_KEY;

if (Number.isNaN(Date.parse(coveredThrough))) {
  console.error("--covered-through must be an ISO-8601 timestamp");
  process.exit(2);
}
if (!dryRun && (!endpoint || !bucket || !accessKeyId || !secretAccessKey)) {
  console.error(
    "[write-checkpoint] write mode requires DELETION_LOG_BUCKET and credentials",
  );
  process.exit(2);
}
if (!isLocalEndpoint(endpoint) && !(allowRemote && process.env.DR_ALLOW_REMOTE === "1")) {
  if (!dryRun) {
    console.error(
      "[write-checkpoint] refusing a remote endpoint without --allow-remote + DR_ALLOW_REMOTE=1",
    );
    process.exit(2);
  }
}

const compact = coveredThrough.replace(/[:.]/g, "-");
const key = `checkpoints/${compact}.json`;
const checkpoint = {
  schemaVersion: DELETION_LOG_SCHEMA_VERSION,
  coveredThrough,
  writtenAt: new Date().toISOString(),
};

if (dryRun) {
  console.log(
    `[write-checkpoint] would write ${key} (coveredThrough ${coveredThrough}) — dry-run`,
  );
  process.exit(0);
}

try {
  const s3 = await createS3Client({
    endpoint,
    region: "auto",
    forcePathStyle: isLocalEndpoint(endpoint),
    accessKeyId,
    secretAccessKey,
  });
  const { PutObjectCommand } = await import("@aws-sdk/client-s3");
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: JSON.stringify(checkpoint),
      ContentType: "application/json",
    }),
  );
  console.log(
    `[write-checkpoint] wrote ${key} to ${bucket} via ${redactUri(endpoint)} ` +
      `(coveredThrough ${coveredThrough})`,
  );
} catch (error) {
  console.error(`[write-checkpoint] failed: ${error?.message || error}`);
  process.exit(1);
}
