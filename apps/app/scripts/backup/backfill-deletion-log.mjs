#!/usr/bin/env node
/**
 * Backfill the deletion log from existing entry tombstones.
 *
 * The synchronous delete path records an event write-ahead-ish (after the
 * tombstone, using the tombstone timestamp). If the process died between the
 * tombstone write and the log append, this sweep repairs the gap: it reads
 * `entries` where `deletedAt != null` and appends any missing `entry.deleted`
 * event. The event id is derived from the tombstone's own `deletedAt`, so this
 * is idempotent with the synchronous write (create-only PUT -> duplicate).
 *
 * Accounts cannot be recovered this way: the account row is hard-deleted, so
 * the account-deletion event MUST be written by the runtime before deletion
 * (which it is). This limitation is stated in RUNBOOK_E.
 *
 * Dry-run by default. Local Mongo only unless --allow-remote + DR_ALLOW_REMOTE=1.
 *
 * Usage:
 *   node scripts/backup/backfill-deletion-log.mjs \
 *     --mongo-uri mongodb://127.0.0.1:27017 --db withink_prod \
 *     [--dry-run] [--limit 100000]
 */

import { MongoClient } from "mongodb";

import { buildEvent, eventObjectKey } from "./deletion-log-lib.mjs";
import {
  assertLocalMongoUri,
  createS3Client,
  isLocalEndpoint,
  redactUri,
} from "./lib.mjs";

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index !== -1 ? process.argv[index + 1] : fallback;
}
function flag(name) {
  return process.argv.includes(`--${name}`);
}

const allowRemote = flag("allow-remote");
const dryRun = flag("dry-run");
const mongoUri = arg("mongo-uri") || process.env.MONGODB_URI || "";
const dbName = arg("db") || "";
const limit = Number(arg("limit", "100000"));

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

if (!mongoUri || !dbName) {
  console.error("Required: --mongo-uri and --db");
  process.exit(2);
}
if (!dryRun && (!endpoint || !bucket || !accessKeyId || !secretAccessKey)) {
  console.error(
    "[backfill-deletions] write mode requires DELETION_LOG_BUCKET and credentials",
  );
  process.exit(2);
}
try {
  assertLocalMongoUri(mongoUri, { allowRemote });
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
if (!isLocalEndpoint(endpoint) && !(allowRemote && process.env.DR_ALLOW_REMOTE === "1")) {
  if (!dryRun) {
    console.error(
      "[backfill-deletions] refusing a remote endpoint without --allow-remote + DR_ALLOW_REMOTE=1",
    );
    process.exit(2);
  }
}

const s3 =
  !dryRun && endpoint && bucket
    ? await createS3Client({
        endpoint,
        region: "auto",
        forcePathStyle: isLocalEndpoint(endpoint),
        accessKeyId,
        secretAccessKey,
      })
    : null;

function isPreconditionFailure(error) {
  return (
    error?.name === "PreconditionFailed" ||
    error?.$metadata?.httpStatusCode === 412 ||
    error?.$metadata?.httpStatusCode === 409
  );
}

const mongo = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 8_000 });
const totals = { scanned: 0, written: 0, duplicate: 0, skipped: 0 };
try {
  await mongo.connect();
  await mongo.db("admin").command({ ping: 1 });
  const db = mongo.db(dbName);

  const tombstoneExists = await db
    .listCollections({ name: "entries" }, { nameOnly: true })
    .hasNext();
  if (!tombstoneExists) {
    console.log("[backfill-deletions] no `entries` collection; nothing to do.");
    process.exit(0);
  }

  const cursor = db
    .collection("entries")
    .find(
      { deletedAt: { $ne: null } },
      { projection: { userId: 1, date: 1, deletedAt: 1 } },
    )
    .limit(limit);

  for await (const row of cursor) {
    totals.scanned += 1;
    if (!row?.userId || !row?.date || !row?.deletedAt) {
      totals.skipped += 1;
      continue;
    }
    const built = buildEvent({
      kind: "entry.deleted",
      userId: String(row.userId),
      date: String(row.date),
      occurredAt: new Date(row.deletedAt).toISOString(),
    });
    if (!built.ok) {
      // A malformed row (bad id/date) is reported, not silently dropped.
      console.error(
        `[backfill-deletions] skip malformed tombstone ${row.userId}/${row.date}: ${built.errors.join(", ")}`,
      );
      totals.skipped += 1;
      continue;
    }
    if (dryRun) {
      totals.written += 1;
      continue;
    }
    try {
      const { PutObjectCommand } = await import("@aws-sdk/client-s3");
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: eventObjectKey(built.event),
          Body: JSON.stringify(built.event),
          ContentType: "application/json",
          IfNoneMatch: "*",
        }),
      );
      totals.written += 1;
    } catch (error) {
      if (isPreconditionFailure(error)) {
        totals.duplicate += 1;
      } else {
        throw error;
      }
    }
  }
} catch (error) {
  console.error(`[backfill-deletions] failed: ${error?.message || error}`);
  process.exit(1);
} finally {
  await mongo.close().catch(() => {});
}

console.log(
  `[backfill-deletions] ${dryRun ? "would write" : "wrote"} ${totals.written}, ` +
    `${totals.duplicate} already present, ${totals.skipped} skipped ` +
    `(scanned ${totals.scanned}) ${dryRun ? "— dry-run" : ""}`,
);
