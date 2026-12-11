#!/usr/bin/env node
/**
 * Phase 4B migration drill.
 *
 * Runs the real `migrate-phase4b.mjs` against a disposable local `mongo:7` with
 * representative synthetic fixtures, then proves:
 *
 *   1. dry-run reports exact counts and writes nothing
 *   2. apply backfills `rev`/`deletedAt` and creates the index
 *   3. a second dry-run reports zero work
 *   4. a second apply modifies nothing (idempotent)
 *   5. valid numeric revisions are never overwritten
 *   6. existing tombstones are preserved
 *   7. malformed revisions (null/string) are normalized
 *   8. no documents are deleted by the additive migration
 *   9. non-local URIs are refused (including suffix-bypass hosts)
 *  10. `--purge-tombstones --dry-run` never deletes
 *
 * Local-only: refuses any non-local URI and drops its own container.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { MongoClient } from "mongodb";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const migrateScript = join(scriptDir, "migrate-phase4b.mjs");

const PORT = Number(process.env.PHASE4B_MIGRATION_PORT || 27022);
const URI = `mongodb://127.0.0.1:${PORT}/`;
const DB = "withink_phase4b_migration";
const CONTAINER = "withink-phase4b-migration";

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}
function fail(message) {
  console.error(`\n[phase4b-migration] ${message}\n`);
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

if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(?:\/|$|\?)/.test(URI)) {
  fail("Refusing to run against a non-local MongoDB URI");
}

function runMigration(env = {}, args = []) {
  return spawnSync(process.execPath, [migrateScript, ...args], {
    encoding: "utf8",
    env: { ...process.env, MONGODB_URI: URI, MONGODB_DB: DB, ...env },
  });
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

const client = await connectWithRetry();
try {
  const db = client.db(DB);
  await db.dropDatabase();
  const entries = db.collection("entries");

  const OLD_DELETION = new Date("2020-01-01T00:00:00.000Z");
  await entries.insertMany([
    // Legacy: neither additive field exists.
    { userId: "u1", date: "2026-01-01", title: "legacy-no-rev" },
    // Existing valid revision: must not be overwritten.
    {
      userId: "u1",
      date: "2026-01-02",
      title: "existing-rev",
      rev: 5,
      deletedAt: null,
    },
    // Existing tombstone: must be preserved by the additive migration.
    {
      userId: "u1",
      date: "2026-01-03",
      title: "",
      rev: 2,
      deletedAt: OLD_DELETION,
    },
    // Normal active entries on other accounts.
    {
      userId: "u2",
      date: "2026-01-04",
      title: "active",
      rev: 3,
      deletedAt: null,
    },
    // Malformed revisions: null and a string must normalize to 0.
    { userId: "u2", date: "2026-01-05", title: "null-rev", rev: null },
    { userId: "u3", date: "2026-01-06", title: "string-rev", rev: "7" },
    // A valid rev with a missing deletedAt.
    { userId: "u3", date: "2026-01-07", title: "missing-deleted-at", rev: 1 },
    // Duplicate userId+date pair: the additive migration must not delete either.
    {
      userId: "u4",
      date: "2026-01-08",
      title: "duplicate-a",
      rev: 0,
      deletedAt: null,
    },
    {
      userId: "u4",
      date: "2026-01-08",
      title: "duplicate-b",
      rev: 0,
      deletedAt: null,
    },
  ]);
  const seedCount = await entries.countDocuments();

  // 1. Dry run: exact counts, no writes.
  const dry1 = runMigration({}, ["--dry-run"]);
  record(
    "dry-run succeeds and reports exact counts",
    dry1.status === 0 &&
      dry1.stdout.includes("would set rev=0 on 3 row(s)") &&
      dry1.stdout.includes("deletedAt=null on 4 row(s)"),
  );
  record(
    "dry-run writes nothing",
    (await entries.countDocuments({ rev: { $exists: false } })) === 1 &&
      (await entries.countDocuments({ deletedAt: { $exists: false } })) === 4,
  );

  // 2. Apply.
  const apply1 = runMigration();
  record(
    "apply backfills rev/deletedAt and creates the index",
    apply1.status === 0 &&
      apply1.stdout.includes("rev=0 on 3 row(s)") &&
      apply1.stdout.includes("deletedAt=null on 4 row(s)") &&
      apply1.stdout.includes("ensured index"),
  );

  const legacy = await entries.findOne({ date: "2026-01-01" });
  const existing = await entries.findOne({ date: "2026-01-02" });
  const tombstone = await entries.findOne({ date: "2026-01-03" });
  const active = await entries.findOne({ date: "2026-01-04" });
  const nullRev = await entries.findOne({ date: "2026-01-05" });
  const stringRev = await entries.findOne({ date: "2026-01-06" });
  const missingDel = await entries.findOne({ date: "2026-01-07" });

  record(
    "legacy row gains rev=0 and deletedAt=null",
    legacy?.rev === 0 && legacy?.deletedAt === null,
  );
  record(
    "valid numeric revisions are not overwritten",
    existing?.rev === 5 && active?.rev === 3,
  );
  record(
    "existing tombstones are preserved",
    tombstone?.deletedAt instanceof Date &&
      tombstone.deletedAt.getTime() === OLD_DELETION.getTime() &&
      tombstone.rev === 2,
  );
  record(
    "malformed revisions normalize to 0",
    nullRev?.rev === 0 && stringRev?.rev === 0,
  );
  record(
    "a valid rev with missing deletedAt is backfilled to null",
    missingDel?.rev === 1 && missingDel?.deletedAt === null,
  );
  record(
    "no documents are deleted",
    (await entries.countDocuments()) === seedCount,
  );
  record(
    "duplicate date rows are both retained",
    (await entries.countDocuments({ userId: "u4", date: "2026-01-08" })) === 2,
  );

  const indexes = await entries.indexes();
  const index = indexes.find(
    (entry) =>
      entry.key.userId === 1 &&
      entry.key.deletedAt === 1 &&
      entry.key.updatedAt === 1,
  );
  record("expected index exists", Boolean(index));

  // 3. Second dry run: nothing left to do.
  const dry2 = runMigration({}, ["--dry-run"]);
  record(
    "second dry-run reports no work",
    dry2.status === 0 &&
      dry2.stdout.includes("would set rev=0 on 0 row(s)") &&
      dry2.stdout.includes("deletedAt=null on 0 row(s)"),
  );

  // 4. Second apply: zero modifications, document count unchanged.
  const apply2 = runMigration();
  record(
    "second apply is a no-op (idempotent)",
    apply2.status === 0 &&
      apply2.stdout.includes("rev=0 on 0 row(s)") &&
      apply2.stdout.includes("deletedAt=null on 0 row(s)") &&
      (await entries.countDocuments()) === seedCount,
  );

  // 9. Refuse non-local targets, including suffix-bypass hosts.
  const evilSuffix = runMigration(
    { MONGODB_URI: "mongodb://localhost.evil.com:27017/" },
    ["--dry-run"],
  );
  const srv = runMigration(
    { MONGODB_URI: "mongodb+srv://cluster.example.com/app" },
    ["--dry-run"],
  );
  record(
    "non-local and suffix-bypass URIs are refused",
    evilSuffix.status !== 0 &&
      /Refusing to run against a non-local MongoDB URI/.test(
        evilSuffix.stderr,
      ) &&
      srv.status !== 0 &&
      /Refusing to run against a non-local MongoDB URI/.test(srv.stderr),
  );

  // 10. Purge dry-run never deletes the old tombstone.
  const purgeDry = runMigration({}, [
    "--purge-tombstones",
    "--days=30",
    "--dry-run",
  ]);
  record(
    "purge dry-run reports the tombstone without deleting it",
    purgeDry.status === 0 &&
      purgeDry.stdout.includes("would purge 1 tombstone") &&
      (await entries.countDocuments({ date: "2026-01-03" })) === 1,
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
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed`,
);
process.exit(failed.length === 0 ? 0 : 1);
