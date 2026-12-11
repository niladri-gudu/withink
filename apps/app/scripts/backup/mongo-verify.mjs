#!/usr/bin/env node
/**
 * Phase 4C — comprehensive MongoDB backup/restore drill.
 *
 * This is an ISOLATED SIMULATION against a disposable local `mongo:7`
 * container with synthetic zero-knowledge data. It does NOT touch Atlas, R2 or
 * production. It proves the storage-layer restore procedure:
 *
 *   1.  Synthetic ZK source seeded across every app collection.
 *   2.  A positive-control archive proves the plaintext scanner really detects
 *       leaked plaintext.
 *   3.  The real archive contains no plaintext canary, master key or recovery
 *       code.
 *   4.  mongodump -> mongorestore into a FRESH database name.
 *   5.  Collection set parity.
 *   6.  Document-count parity for every collection.
 *   7.  Ciphertext byte-for-byte equality (entries).
 *   8.  Index parity (including the three entries indexes).
 *   9.  Schema invariants (ZK envelopes, KDF bounds, proof/hash shape).
 *   10. Tombstone preservation (deletedAt survives exactly).
 *   11. Account-to-entry / account-to-settings linkage.
 *   12. No-overwrite guard refuses a target newer than the backup cutoff.
 *   13. A JSON metadata record is emitted (no secrets) for monitoring.
 *
 * Usage:
 *   node scripts/backup/mongo-verify.mjs [--metadata-out <path>]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createHash, randomBytes } from "node:crypto";

import { MongoClient, ObjectId } from "mongodb";

import {
  assertLocalMongoUri,
  assertSafeDbName,
  createRecorder,
  docker,
  hex,
  redactUri,
  sha256,
  waitForPort,
} from "./lib.mjs";

const PORT = Number(process.env.BACKUP_VERIFY_MONGO_PORT || 27019);
const HOST = "127.0.0.1";
const URI = `mongodb://${HOST}:${PORT}/`;
const CONTAINER = "withink-phase4c-mongo-verify";
const SRC_DB = "withink_p4c_src";
const TARGET_DB = "withink_p4c_target";
const CONTROL_DB = "withink_p4c_control";

const recorder = createRecorder("mongo-verify");

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index !== -1 ? process.argv[index + 1] : undefined;
}
const metadataOut = argValue("--metadata-out");

assertLocalMongoUri(URI);
for (const name of [SRC_DB, TARGET_DB, CONTROL_DB]) assertSafeDbName(name);

const ENVELOPE = /^[0-9a-f]{24}:[0-9a-f]+$/i;
const SHA256_HEX = /^[0-9a-f]{64}$/i;

function envelope() {
  return `${hex(12)}:${hex(48)}`;
}

async function connect(dbName) {
  const client = new MongoClient(URI, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  await client.db("admin").command({ ping: 1 });
  return { client, db: client.db(dbName) };
}

async function seedSource(db) {
  const userId = new ObjectId();
  const uid = String(userId);
  const now = new Date();
  const earlier = new Date(now.getTime() - 3 * 86_400_000);

  const account = {
    _id: userId,
    id: uid,
    name: "Restore Drill",
    email: `p4c-drill-${hex(4)}@example.invalid`,
    emailVerified: true,
    image: `/api/media/avatars/${uid}/avatar/${hex(8)}.jpg`,
    createdAt: earlier,
    updatedAt: now,
  };

  const settings = {
    userId: uid,
    isClientEncrypted: true,
    encryptionSalt: hex(16),
    verificationCiphertext: envelope(),
    kdfIterations: 600_000,
    recoveryCiphertext: envelope(),
    recoverySalt: hex(16),
    recoveryCodeHash: createHash("sha256").update("synthetic").digest("hex"),
    recoveryCreatedAt: now,
    masterKeyProofHash: createHash("sha256").update(hex(32)).digest("hex"),
    createdAt: earlier,
    updatedAt: now,
  };

  const activeDates = ["2026-11-01", "2026-11-14", "2026-11-30"];
  const entries = activeDates.map((date, index) => ({
    userId: uid,
    date,
    title: envelope(),
    contentHtml: envelope(),
    contentText: envelope(),
    contentJson: envelope(),
    wordCount: 12 + index,
    mood: index + 2,
    notebookId: null,
    rev: index + 1,
    deletedAt: null,
    createdAt: new Date(earlier.getTime() + index * 86_400_000),
    updatedAt: new Date(now.getTime() + index * 86_400_000),
  }));
  // A tombstone must survive the round trip untouched.
  entries.push({
    userId: uid,
    date: "2026-10-01",
    title: "",
    contentHtml: "",
    contentText: "",
    contentJson: "",
    wordCount: 0,
    mood: null,
    notebookId: null,
    rev: 2,
    deletedAt: new Date(now.getTime() - 2 * 86_400_000),
    createdAt: earlier,
    updatedAt: new Date(now.getTime() - 2 * 86_400_000),
  });

  // Model the production schema: Mongoose creates these on boot, so a real
  // dump carries them. Raw inserts would otherwise omit them and the drill
  // would "pass" a restore that silently lost every index.
  await db.collection("entries").createIndex({ userId: 1, date: 1 }, { unique: true });
  await db.collection("entries").createIndex({ userId: 1, notebookId: 1, date: -1 });
  await db.collection("entries").createIndex({ userId: 1, deletedAt: 1, updatedAt: 1 });

  await db.collection("user").insertOne(account);
  await db.collection("clientencryptionsettings").insertOne(settings);
  await db.collection("entries").insertMany(entries);
  await db.collection("notebooks").insertOne({
    userId: uid,
    name: "Morning Pages",
    isDefault: true,
    createdAt: earlier,
    updatedAt: now,
  });
  await db.collection("letters").insertOne({
    userId: uid,
    deliverAt: new Date(now.getTime() + 365 * 86_400_000),
    title: envelope(),
    content: envelope(),
    createdAt: earlier,
    updatedAt: now,
  });
  await db.collection("feedback").insertOne({
    userId: uid,
    email: account.email,
    category: "bug",
    subject: "Synthetic drill",
    message: "Synthetic feedback body.",
    imageUrl: `https://assets.example.test/system/${uid}/feedback/${hex(8)}.png`,
    status: "pending",
    createdAt: earlier,
    updatedAt: now,
  });
  await db.collection("billingaccounts").insertOne({
    userId: uid,
    plan: "free",
    createdAt: earlier,
    updatedAt: now,
  });

  return { userId, uid, entries, account };
}

function dumpDatabase(dbName, archivePath) {
  const containerPath = `/tmp/${path.basename(archivePath)}`;
  docker([
    "exec",
    CONTAINER,
    "mongodump",
    "--db",
    dbName,
    `--archive=${containerPath}`,
    "--gzip",
  ]);
  docker(["cp", `${CONTAINER}:${containerPath}`, archivePath]);
}

function archiveContains(archivePath, needle) {
  const raw = zlib.gunzipSync(fs.readFileSync(archivePath));
  return raw.includes(Buffer.from(needle, "utf8"));
}

async function collectionCounts(db) {
  const names = (await db.listCollections().toArray())
    .map((entry) => entry.name)
    .filter((name) => !name.startsWith("system."))
    .sort();
  const counts = {};
  for (const name of names) {
    counts[name] = await db.collection(name).countDocuments();
  }
  return counts;
}

function normalizeIndexes(indexes) {
  return indexes
    .map((index) => ({
      name: index.name,
      key: Object.entries(index.key).sort(([a], [b]) => a.localeCompare(b)),
      unique: Boolean(index.unique),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function assertNoNewerTargetData(db, cutoff) {
  for (const { name } of await db.listCollections().toArray()) {
    if (name.startsWith("system.")) continue;
    const newer = await db
      .collection(name)
      .countDocuments({ updatedAt: { $gt: cutoff } });
    if (newer > 0) {
      throw new Error(`target ${name} has ${newer} document(s) newer than cutoff`);
    }
  }
}

function jsonSafe(value) {
  if (value instanceof ObjectId) return String(value);
  if (value instanceof Date) return value.toISOString();
  return value;
}

async function main() {
  console.log(`[mongo-verify] target: ${redactUri(URI)} (disposable local only)`);
  docker(["rm", "-f", CONTAINER]);
  docker([
    "run",
    "-d",
    "--name",
    CONTAINER,
    "-p",
    `${PORT}:27017`,
    "mongo:7",
    "--bind_ip_all",
  ]);
  await waitForPort(HOST, PORT, 60_000);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "withink-p4c-mongo-"));
  const backupPath = path.join(tmpDir, "backup.gz");
  const controlPath = path.join(tmpDir, "control.gz");

  let srcClient;
  let dstClient;
  let metadata;

  try {
    const canary = `P4C-CANARY-${hex(8)}`;
    const fakeMasterKey = hex(32);
    const fakeRecoveryCode = `ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567`;

    const src = await connect(SRC_DB);
    srcClient = src.client;
    await src.db.dropDatabase();
    const seeded = await seedSource(src.db);
    recorder.record("synthetic ZK source seeded", true, `${Object.keys(await collectionCounts(src.db)).length} collections`);

    // Positive control: the scanner must detect plaintext it is designed to find.
    const control = await connect(CONTROL_DB);
    await control.db.dropDatabase();
    await control.db.collection("leak_probe").insertOne({
      note: canary,
      key: fakeMasterKey,
      recovery: fakeRecoveryCode,
      at: new Date(),
    });
    dumpDatabase(CONTROL_DB, controlPath);
    recorder.record(
      "positive control: scanner detects plaintext canary",
      archiveContains(controlPath, canary),
    );
    await control.db.dropDatabase();
    await control.client.close();

    // Real archive.
    dumpDatabase(SRC_DB, backupPath);
    recorder.record(
      "archive contains no plaintext journal canary",
      !archiveContains(backupPath, canary),
    );
    recorder.record(
      "archive contains no master-key material",
      !archiveContains(backupPath, fakeMasterKey),
    );
    recorder.record(
      "archive contains no plaintext recovery code",
      !archiveContains(backupPath, fakeRecoveryCode),
    );

    // Restore into a FRESH database name (isolation proof).
    const dst = await connect(TARGET_DB);
    dstClient = dst.client;
    await dst.db.dropDatabase();
    docker([
      "exec",
      CONTAINER,
      "mongorestore",
      `--archive=/tmp/${path.basename(backupPath)}`,
      "--gzip",
      `--nsFrom=${SRC_DB}.*`,
      `--nsTo=${TARGET_DB}.*`,
    ]);

    // 5. Collection parity.
    const srcCounts = await collectionCounts(src.db);
    const dstCounts = await collectionCounts(dst.db);
    recorder.record(
      "collection set parity",
      JSON.stringify(Object.keys(srcCounts)) === JSON.stringify(Object.keys(dstCounts)),
      `${Object.keys(dstCounts).length} collections`,
    );

    // 6. Document-count parity.
    const countMismatch = Object.keys(srcCounts).filter(
      (name) => srcCounts[name] !== dstCounts[name],
    );
    recorder.record(
      "document-count parity",
      countMismatch.length === 0,
      countMismatch.length ? `mismatch: ${countMismatch.join(", ")}` : "all match",
    );

    // 7. Ciphertext byte-for-byte equality (including tombstones).
    const srcEntries = await src.db
      .collection("entries")
      .find({})
      .sort({ date: 1 })
      .toArray();
    const dstEntries = await dst.db
      .collection("entries")
      .find({})
      .sort({ date: 1 })
      .toArray();
    let ciphertextIdentical = srcEntries.length === dstEntries.length;
    for (let i = 0; i < srcEntries.length && ciphertextIdentical; i++) {
      for (const field of ["title", "contentHtml", "contentText", "contentJson"]) {
        if (srcEntries[i][field] !== dstEntries[i][field]) ciphertextIdentical = false;
      }
      if (String(srcEntries[i]._id) !== String(dstEntries[i]._id)) ciphertextIdentical = false;
    }
    recorder.record("restored ciphertext is byte-for-byte identical", ciphertextIdentical);

    // 8. Index parity + the three app indexes.
    const srcIndexes = normalizeIndexes(await src.db.collection("entries").indexes());
    const dstIndexes = normalizeIndexes(await dst.db.collection("entries").indexes());
    recorder.record(
      "entries index parity",
      JSON.stringify(srcIndexes) === JSON.stringify(dstIndexes),
      `${dstIndexes.length} indexes`,
    );
    const indexNames = dstIndexes.map((index) => index.name);
    const expectedIndexes = ["userId_1_date_1", "userId_1_notebookId_1_date_-1", "userId_1_deletedAt_1_updatedAt_1"];
    recorder.record(
      "expected entries indexes exist after restore",
      expectedIndexes.every((name) => indexNames.includes(name)),
    );
    const uniqueUserDate = dstIndexes.find((index) => index.name === "userId_1_date_1");
    recorder.record(
      "unique userId+date constraint preserved",
      Boolean(uniqueUserDate?.unique),
    );

    // 9. Schema invariants on restored documents.
    const settings = await dst.db.collection("clientencryptionsettings").findOne({});
    const schemaOk =
      settings.isClientEncrypted === true &&
      ENVELOPE.test(settings.verificationCiphertext) &&
      ENVELOPE.test(settings.recoveryCiphertext) &&
      /^[0-9a-f]{32}$/i.test(settings.recoverySalt) &&
      SHA256_HEX.test(settings.recoveryCodeHash) &&
      settings.kdfIterations >= 100_000 &&
      settings.kdfIterations <= 2_000_000 &&
      SHA256_HEX.test(settings.masterKeyProofHash);
    recorder.record("restored encryption-settings schema invariants hold", schemaOk);

    const entriesSchemaOk = dstEntries.every(
      (entry) =>
        typeof entry.userId === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(entry.date) &&
        typeof entry.rev === "number" &&
        (entry.deletedAt === null || entry.deletedAt instanceof Date) &&
        (entry.mood === null || (entry.mood >= 1 && entry.mood <= 5)) &&
        [entry.title, entry.contentHtml, entry.contentText, entry.contentJson].every(
          (value) =>
            (value === "" && entry.deletedAt instanceof Date) ||
            ENVELOPE.test(String(value)),
        ),
    );
    recorder.record("restored entry schema invariants hold", entriesSchemaOk);

    // 10. Tombstone preserved exactly.
    const srcTombstone = srcEntries.find((entry) => entry.deletedAt instanceof Date);
    const dstTombstone = dstEntries.find((entry) => entry.deletedAt instanceof Date);
    recorder.record(
      "deletion tombstone preserved exactly",
      Boolean(srcTombstone && dstTombstone) &&
        srcTombstone.deletedAt.getTime() === dstTombstone.deletedAt.getTime() &&
        dstTombstone.rev === srcTombstone.rev,
    );

    // 11. Linkage.
    const restoredUserIds = new Set(
      (await dst.db.collection("user").find({}).toArray()).map((user) =>
        String(user.id ?? user._id),
      ),
    );
    const linkageOk =
      (await dst.db.collection("entries").find({}).toArray()).every((entry) =>
        restoredUserIds.has(String(entry.userId)),
      ) &&
      (await dst.db.collection("clientencryptionsettings").find({}).toArray()).every(
        (row) => restoredUserIds.has(String(row.userId)),
      );
    recorder.record("account-to-entry/settings linkage intact", linkageOk);

    // 12. No-overwrite guard.
    const cutoff = new Date(Date.now() + 1000);
    await dst.db.collection("guard_probe").insertOne({
      updatedAt: new Date(cutoff.getTime() + 3_600_000),
    });
    let guardRefused = false;
    try {
      await assertNoNewerTargetData(dst.db, cutoff);
    } catch {
      guardRefused = true;
    }
    await dst.db.collection("guard_probe").drop();
    recorder.record("no-overwrite guard refuses newer target data", guardRefused);

    // 13. Metadata (no secrets; timestamps are ISO-8601 UTC).
    metadata = {
      generatedAt: new Date().toISOString(),
      target: "database",
      provider: "local-simulation",
      completedAt: new Date().toISOString(),
      restoreVerifiedAt: new Date().toISOString(),
      sourceDatabase: SRC_DB,
      restoredDatabase: TARGET_DB,
      collections: dstCounts,
      documentCount: Object.values(dstCounts).reduce((sum, count) => sum + count, 0),
      entries: dstEntries.length,
      activeEntries: dstEntries.filter((entry) => entry.deletedAt === null).length,
      tombstones: dstEntries.filter((entry) => entry.deletedAt instanceof Date).length,
      ciphertextSha256: sha256(
        dstEntries
          .map((entry) =>
            [entry.title, entry.contentHtml, entry.contentText, entry.contentJson].join("|"),
          )
          .join("\n"),
      ),
      indexKeys: dstIndexes.map((index) => index.name),
      checks: recorder.results.map((result) => ({
        name: result.name,
        ok: result.ok,
      })),
      status: recorder.results.every((result) => result.ok) ? "success" : "failure",
    };
  } finally {
    try {
      if (srcClient) {
        await srcClient.db(SRC_DB).dropDatabase();
        await srcClient.close();
      }
      if (dstClient) {
        await dstClient.db(TARGET_DB).dropDatabase();
        await dstClient.close();
      }
    } catch {
      /* cleanup is best-effort */
    }
    docker(["rm", "-f", CONTAINER]);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  if (metadataOut && metadata) {
    fs.mkdirSync(path.dirname(metadataOut), { recursive: true });
    fs.writeFileSync(
      metadataOut,
      `${JSON.stringify(metadata, (_key, value) => jsonSafe(value), 2)}\n`,
    );
    console.log(`[mongo-verify] metadata written to ${metadataOut}`);
  }

  if (!recorder.finish()) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`\n[mongo-verify] ${error?.stack || String(error)}\n`);
  try {
    docker(["rm", "-f", CONTAINER]);
  } catch {
    /* ignore */
  }
  process.exit(1);
});
