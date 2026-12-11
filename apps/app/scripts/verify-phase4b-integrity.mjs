#!/usr/bin/env node
/**
 * Phase 4B integration drill — optimistic concurrency and tombstones.
 *
 * Exercises the exact Mongo query/update semantics the data layer relies on,
 * against a disposable local `mongo:7` container. Synthetic data only; it
 * refuses any non-local URI and never touches a real database.
 *
 *   1.  A save at the current revision increments `rev`.
 *   2.  A second save at the stale revision matches nothing (conflict).
 *   3.  Concurrent saves at the same revision: exactly one wins.
 *   4.  Delete stamps a tombstone and increments `rev`; repeat delete is a no-op.
 *   5.  A stale upsert against a tombstone cannot resurrect (duplicate key).
 *   6.  An explicit restore is allowed at the tombstone revision.
 *   7.  The manifest query surfaces tombstones (`deletedAt`).
 *   8.  Legacy rows missing `rev`/`deletedAt` match `{ deletedAt: null }`.
 *   9.  Migration backfills both fields; a re-run is idempotent.
 *   10. Retention purge removes old tombstones and keeps recent ones.
 */
import { spawnSync } from "node:child_process";

import { MongoClient } from "mongodb";

const PORT = Number(process.env.PHASE4B_MONGO_PORT || 27021);
const URI = `mongodb://127.0.0.1:${PORT}/`;
const DB = "withink_phase4b_verify";
const CONTAINER = "withink-phase4b-verify";

if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(URI)) {
  fail("Refusing to run against a non-local MongoDB URI");
}
if (!/^[a-z0-9_]+$/i.test(DB)) fail("Unsafe database name");

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}
function fail(message) {
  console.error(`\n[phase4b-verify] ${message}\n`);
  process.exit(1);
}
function docker(args) {
  const res = spawnSync("docker", args, { encoding: "utf8" });
  if (res.error) fail(`Docker is not available: ${res.error.message}`);
  if (res.status !== 0) {
    fail(`docker ${args.join(" ")} failed:\n${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

function startContainer() {
  docker(["rm", "-f", CONTAINER]);
  docker([
    "run",
    "-d",
    "--rm",
    "--name",
    CONTAINER,
    "-p",
    `${PORT}:27017`,
    "mongo:7",
  ]);
}

async function connectWithRetry() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const client = new MongoClient(URI, { serverSelectionTimeoutMS: 1000 });
      await client.connect();
      await client.db(DB).command({ ping: 1 });
      return client;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  fail("Mongo did not become ready");
}

const DAY = 24 * 60 * 60 * 1000;
const LIVE = { deletedAt: null };

startContainer();
const client = await connectWithRetry();
try {
  const db = client.db(DB);
  await db.dropDatabase();
  const entries = db.collection("entries");
  await entries.createIndex({ userId: 1, date: 1 }, { unique: true });

  const userId = "synthetic-user";
  const date = "2026-11-20";

  // 1. Current-revision save increments rev.
  await entries.insertOne({
    userId,
    date,
    title: "cipher-v1",
    rev: 0,
    deletedAt: null,
    updatedAt: new Date(),
  });
  const first = await entries.findOneAndUpdate(
    { userId, date, ...LIVE, rev: 0 },
    { $set: { title: "cipher-v2" }, $inc: { rev: 1 } },
    { returnDocument: "after" },
  );
  record("save at current revision succeeds", !!first && first.rev === 1);

  // 2. Stale-revision save matches nothing.
  const stale = await entries.findOneAndUpdate(
    { userId, date, ...LIVE, rev: 0 },
    { $set: { title: "clobber" }, $inc: { rev: 1 } },
    { returnDocument: "after" },
  );
  record("stale-revision save is rejected", stale === null);

  // 3. Concurrent saves at the same revision: exactly one wins.
  const [a, b] = await Promise.all([
    entries.findOneAndUpdate(
      { userId, date, ...LIVE, rev: 1 },
      { $set: { title: "writer-a" }, $inc: { rev: 1 } },
      { returnDocument: "after" },
    ),
    entries.findOneAndUpdate(
      { userId, date, ...LIVE, rev: 1 },
      { $set: { title: "writer-b" }, $inc: { rev: 1 } },
      { returnDocument: "after" },
    ),
  ]);
  record("concurrent same-revision writes: one wins", !!a !== !!b);

  // 4. Delete stamps a tombstone; repeat delete is a no-op.
  const beforeDelete = await entries.findOne({ userId, date });
  const deleted = await entries.findOneAndUpdate(
    { userId, date, ...LIVE },
    {
      $set: {
        deletedAt: new Date(),
        title: "",
        contentHtml: "",
        contentText: "",
        contentJson: "",
      },
      $inc: { rev: 1 },
    },
    { returnDocument: "after" },
  );
  const repeat = await entries.findOneAndUpdate(
    { userId, date, ...LIVE },
    { $set: { deletedAt: new Date() }, $inc: { rev: 1 } },
    { returnDocument: "after" },
  );
  record(
    "delete stamps a tombstone",
    !!deleted && deleted.deletedAt instanceof Date &&
      deleted.rev === beforeDelete.rev + 1,
  );
  record("repeat delete is idempotent (no live row)", repeat === null);

  // 5. A stale upsert cannot resurrect a tombstone (duplicate key).
  let resurrectBlocked = false;
  try {
    await entries.findOneAndUpdate(
      { userId, date, ...LIVE },
      {
        $set: { title: "ghost", contentHtml: "" },
        $setOnInsert: { userId, date },
        $inc: { rev: 1 },
      },
      { upsert: true },
    );
  } catch (error) {
    resurrectBlocked = error?.code === 11000;
  }
  record("stale upsert cannot resurrect a tombstone", resurrectBlocked);

  // 6. Explicit restore at the tombstone revision succeeds.
  const tombRev = deleted.rev;
  const restored = await entries.findOneAndUpdate(
    { userId, date, rev: tombRev, deletedAt: { $ne: null } },
    { $set: { title: "restored", deletedAt: null }, $inc: { rev: 1 } },
    { returnDocument: "after" },
  );
  record(
    "explicit restore at the tombstone revision succeeds",
    !!restored && restored.deletedAt === null && restored.rev === tombRev + 1,
  );

  // 7. Manifest surfaces tombstones.
  const tombDate = "2026-11-21";
  await entries.insertOne({
    userId,
    date: tombDate,
    title: "",
    rev: 1,
    deletedAt: new Date(),
    updatedAt: new Date(),
  });
  const manifest = await entries
    .find({ userId }, { projection: { date: 1, rev: 1, deletedAt: 1 } })
    .toArray();
  const tombRow = manifest.find((row) => row.date === tombDate);
  record("manifest includes a deleted marker", tombRow?.deletedAt != null);

  // 8+9. Legacy rows: null matching, then idempotent backfill.
  const legacyDate = "2026-11-22";
  await entries.insertOne({ userId, date: legacyDate, title: "legacy" });
  const legacyLive = await entries.findOne({
    userId,
    date: legacyDate,
    ...LIVE,
  });
  record("legacy row matches {deletedAt: null}", !!legacyLive);

  const backfillRev = await entries.updateMany(
    { rev: { $exists: false } },
    { $set: { rev: 0 } },
  );
  const backfillDel = await entries.updateMany(
    { deletedAt: { $exists: false } },
    { $set: { deletedAt: null } },
  );
  const rerunRev = await entries.updateMany(
    { rev: { $exists: false } },
    { $set: { rev: 0 } },
  );
  record(
    "migration backfills rev/deletedAt and is idempotent",
    backfillRev.modifiedCount === 1 &&
      backfillDel.modifiedCount === 1 &&
      rerunRev.modifiedCount === 0,
  );

  // 10. Retention purge keeps recent tombstones and removes old ones.
  const oldDate = "2026-10-01";
  const recentDate = "2026-11-30";
  await entries.insertMany([
    {
      userId,
      date: oldDate,
      rev: 1,
      deletedAt: new Date(Date.now() - 40 * DAY),
      updatedAt: new Date(),
    },
    {
      userId,
      date: recentDate,
      rev: 1,
      deletedAt: new Date(Date.now() - 2 * DAY),
      updatedAt: new Date(),
    },
  ]);
  const cutoff = new Date(Date.now() - 30 * DAY);
  const purged = await entries.deleteMany({
    deletedAt: { $ne: null, $lt: cutoff },
  });
  const oldGone = (await entries.countDocuments({ date: oldDate })) === 0;
  const recentKept = (await entries.countDocuments({ date: recentDate })) === 1;
  record(
    "retention purge removes only old tombstones",
    purged.deletedCount === 1 && oldGone && recentKept,
  );
} finally {
  await client.close();
  try {
    docker(["rm", "-f", CONTAINER]);
  } catch {
    // Best-effort cleanup.
  }
}

const failed = results.filter((row) => !row.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
