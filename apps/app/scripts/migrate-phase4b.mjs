#!/usr/bin/env node
/**
 * Phase 4B data migration — optimistic-concurrency revisions and tombstones.
 *
 * Backfills two additive fields on existing `entries` documents:
 *   - `rev`       → 0 when absent (legacy rows behave as revision 0)
 *   - `deletedAt` → null when absent (all existing rows are live)
 *
 * Optionally purges deletion tombstones older than a retention window.
 *
 * Safety: this refuses any non-local MongoDB URI. Migrations must run against
 * an isolated/test database, never production. The update is additive and
 * idempotent — re-running it changes nothing.
 *
 * Usage:
 *   MONGODB_URI=mongodb://127.0.0.1:27017 MONGODB_DB=withink \
 *     node scripts/migrate-phase4b.mjs [--dry-run]
 *
 *   MONGODB_URI=... node scripts/migrate-phase4b.mjs --purge-tombstones --days=30
 */
import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017";
const dbName = process.env.MONGODB_DB || "withink";
const dryRun = process.argv.includes("--dry-run");
const purge = process.argv.includes("--purge-tombstones");
const daysArg = process.argv.find((arg) => arg.startsWith("--days="));
const retentionDays = daysArg ? Number(daysArg.split("=")[1]) : 30;

function fail(message) {
  console.error(`\n[migrate-phase4b] ${message}\n`);
  process.exit(1);
}

// Hard local-only guard: never let this run against a production cluster.
// The host must end after the optional port: `localhost.evil.com` or
// `127.0.0.1.attacker.tld` are rejected, not prefix-matched.
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(?:\/|$|\?)/.test(uri)) {
  fail("Refusing to run against a non-local MongoDB URI.");
}
if (!/^[A-Za-z0-9_-]+$/.test(dbName)) {
  fail(`Unsafe database name: ${dbName}`);
}
if (purge && (!Number.isFinite(retentionDays) || retentionDays < 1)) {
  fail("--days must be a positive number.");
}

const RETENTION_MS = retentionDays * 24 * 60 * 60 * 1000;

// A valid revision is a number. Everything else — missing, null, a string from
// a malformed import — is backfilled to 0. Valid numeric revisions are never
// touched (`$not: {$type: "number"}` excludes them).
const NEEDS_REV = {
  $or: [
    { rev: { $exists: false } },
    { rev: { $not: { $type: "number" } } },
  ],
};
const NEEDS_DELETED_AT = { deletedAt: { $exists: false } };

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
try {
  await client.connect();
  const db = client.db(dbName);
  const entries = db.collection("entries");

  console.log(
    `[migrate-phase4b] ${dryRun ? "DRY RUN " : ""}database="${dbName}" uri=${uri.replace(/\/\/[^@]*@/, "//***@")}`,
  );

  if (dryRun) {
    const missingRev = await entries.countDocuments(NEEDS_REV);
    const missingDeletedAt = await entries.countDocuments(NEEDS_DELETED_AT);
    console.log(
      `  would set rev=0 on ${missingRev} row(s); deletedAt=null on ${missingDeletedAt} row(s)`,
    );
  } else {
    const revResult = await entries.updateMany(NEEDS_REV, {
      $set: { rev: 0 },
    });
    const deletedResult = await entries.updateMany(NEEDS_DELETED_AT, {
      $set: { deletedAt: null },
    });
    console.log(
      `  rev=0 on ${revResult.modifiedCount} row(s); deletedAt=null on ${deletedResult.modifiedCount} row(s)`,
    );

    // Supporting index for tombstone sweeps and live-entry reads.
    await entries.createIndex({ userId: 1, deletedAt: 1, updatedAt: 1 });
    console.log("  ensured index { userId, deletedAt, updatedAt }");
  }

  if (purge) {
    const cutoff = new Date(Date.now() - RETENTION_MS);
    if (dryRun) {
      const count = await entries.countDocuments({
        deletedAt: { $ne: null, $lt: cutoff },
      });
      console.log(
        `  would purge ${count} tombstone(s) older than ${cutoff.toISOString()}`,
      );
    } else {
      const result = await entries.deleteMany({
        deletedAt: { $ne: null, $lt: cutoff },
      });
      console.log(
        `  purged ${result.deletedCount} tombstone(s) older than ${cutoff.toISOString()}`,
      );
    }
  }

  console.log("[migrate-phase4b] done.");
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
} finally {
  await client.close();
}
