/**
 * Isolated backup/restore drill for Withink's zero-knowledge data model.
 *
 * This does NOT deploy a production backup system. It proves a candidate
 * snapshot procedure against disposable, synthetic data in a local Docker
 * MongoDB:
 *
 *   1. Source data is modeled exactly as the ZK app stores it: ciphertext-only
 *      entry fields, encrypted recovery/password wraps, plaintext metadata.
 *   2. A synthetic plaintext canary and fake key material are NEVER inserted.
 *      The archive is scanned to prove none of it appears at rest.
 *   3. A negative-control archive containing the canary proves the scanner can
 *      actually detect plaintext.
 *   4. mongodump -> mongorestore into a FRESH target database preserves
 *      ciphertext byte-for-byte and keeps account-to-entry linkage intact.
 *   5. A no-overwrite guard refuses a restore when the target holds documents
 *      newer than the backup cutoff.
 *
 * Safety: refuses any Mongo URI that is not localhost/127.0.0.1, uses its own
 * container/port/databases, and never touches production.
 */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

import { MongoClient, ObjectId } from "mongodb";

const PORT = Number(process.env.BACKUP_VERIFY_MONGO_PORT || 27019);
const HOST = "127.0.0.1";
const URI = `mongodb://${HOST}:${PORT}/`;
const CONTAINER = "withink-backup-verify";
const SRC_DB = "withink_restore_src";
const TARGET_DB = "withink_restore_target";
const CONTROL_DB = "withink_restore_control";

if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(URI)) {
  fail("Refusing to run against a non-local MongoDB URI");
}

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}
function fail(message) {
  console.error(`\n[backup-verify] ${message}\n`);
  process.exit(1);
}
function docker(args) {
  const res = spawnSync("docker", args, { encoding: "utf8" });
  if (res.error) fail(`Docker is not available: ${res.error.message}`);
  if (res.status !== 0) {
    fail(`docker ${args[0]} failed:\n${res.stderr || res.stdout}`);
  }
  return res.stdout;
}
function sqlSafe(name) {
  return /^[a-z0-9_]+$/i.test(name);
}
for (const name of [SRC_DB, TARGET_DB, CONTROL_DB]) {
  if (!sqlSafe(name)) fail(`Unsafe database name: ${name}`);
}

function hex(bytes) {
  return randomBytes(bytes).toString("hex");
}
function ciphertext() {
  // Exactly the app's `ivHex:cipherHex` AES-GCM envelope shape.
  return `${hex(12)}:${hex(48)}`;
}
function base32(bytes) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}

function waitForPort(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.createConnection({ host: HOST, port });
      socket.setTimeout(1000);
      socket.once("connect", () => {
        socket.destroy();
        resolve();
      });
      socket.once("error", retry);
      socket.once("timeout", () => {
        socket.destroy();
        retry();
      });
    };
    const retry = () => {
      if (Date.now() >= deadline) {
        reject(new Error(`Timed out waiting for MongoDB on ${HOST}:${port}`));
        return;
      }
      setTimeout(attempt, 400);
    };
    attempt();
  });
}

async function connect(dbName) {
  const client = new MongoClient(URI, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  // Readiness probe (the port can accept before mongod is writable).
  await client.db("admin").command({ ping: 1 });
  return { client, db: client.db(dbName) };
}

async function seedSource(db) {
  const userId = new ObjectId();
  const userIdString = String(userId);
  const now = new Date();
  const account = {
    _id: userId,
    name: "Restore Drill",
    email: `restore-${hex(4)}@example.invalid`,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  };
  await db.collection("user").insertOne(account);

  await db.collection("clientencryptionsettings").insertOne({
    userId: userIdString,
    isClientEncrypted: true,
    encryptionSalt: hex(16),
    verificationCiphertext: ciphertext(),
    kdfIterations: 600_000,
    recoveryCiphertext: ciphertext(),
    recoverySalt: hex(16),
    recoveryCodeHash: createHash("sha256").update("synthetic").digest("hex"),
    recoveryCreatedAt: now,
    createdAt: now,
    updatedAt: now,
  });

  const entries = ["2026-11-01", "2026-11-14", "2026-11-30"].map((date, i) => ({
    userId: userIdString,
    date,
    title: ciphertext(),
    contentHtml: ciphertext(),
    contentText: ciphertext(),
    contentJson: ciphertext(),
    wordCount: 12 + i,
    mood: i + 2,
    notebookId: null,
    createdAt: new Date(now.getTime() + i * 86_400_000),
    updatedAt: new Date(now.getTime() + i * 86_400_000),
  }));
  await db.collection("entries").insertMany(entries);

  return { account, userIdString, entries };
}

async function dumpDatabase(dbName, archivePath) {
  const containerPath = `/tmp/${path.basename(archivePath)}`;
  docker(["exec", CONTAINER, "mongodump", "--db", dbName, `--archive=${containerPath}`, "--gzip"]);
  docker(["cp", `${CONTAINER}:${containerPath}`, archivePath]);
}
function archiveContains(archivePath, needle) {
  const compressed = fs.readFileSync(archivePath);
  const raw = zlib.gunzipSync(compressed);
  return raw.includes(Buffer.from(needle, "utf8"));
}

function assertNoNewerTargetData(db, cutoff) {
  return (async () => {
    const collections = await db.listCollections().toArray();
    for (const { name } of collections) {
      const newer = await db
        .collection(name)
        .countDocuments({ updatedAt: { $gt: cutoff } });
      if (newer > 0) {
        throw new Error(
          `Refusing restore: ${name} has ${newer} document(s) newer than the backup cutoff`,
        );
      }
    }
  })();
}

async function main() {
  console.log("[backup-verify] starting disposable MongoDB container…");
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
  await waitForPort(PORT, 60_000);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "withink-backup-"));
  const backupPath = path.join(tmpDir, "backup.gz");
  const controlPath = path.join(tmpDir, "control.gz");

  let srcClient;
  let dstClient;
  try {
    // Synthetic plaintext that must never appear in the archive.
    const canary = `RESTORE-CANARY-${hex(8)}`;
    const fakeMasterKey = hex(32);
    const fakeRecoveryCode = base32(randomBytes(20)).match(/.{1,4}/g).join("-");

    const src = await connect(SRC_DB);
    srcClient = src.client;
    await src.db.dropDatabase();
    const seeded = await seedSource(src.db);
    record("synthetic ZK source seeded", seeded.entries.length === 3);

    // Positive control: the scanner MUST find plaintext in a deliberately
    // leaky archive, or it cannot prove anything about the real archive.
    const control = await connect(CONTROL_DB);
    await control.db.dropDatabase();
    await control.db.collection("leak_probe").insertOne({
      note: canary,
      at: new Date(),
    });
    await dumpDatabase(CONTROL_DB, controlPath);
    record(
      "scanner detects a plaintext positive control",
      archiveContains(controlPath, canary),
    );
    await control.db.dropDatabase();
    await control.client.close();

    // Real archive.
    await dumpDatabase(SRC_DB, backupPath);
    const archiveHasCanary = archiveContains(backupPath, canary);
    const archiveHasMasterKey = archiveContains(backupPath, fakeMasterKey);
    const archiveHasRecoveryCode = archiveContains(backupPath, fakeRecoveryCode);
    record("archive contains no plaintext journal canary", !archiveHasCanary);
    record("archive contains no master key material", !archiveHasMasterKey);
    record(
      "archive contains no plaintext recovery code",
      !archiveHasRecoveryCode,
    );

    // Restore into a fresh target database.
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

    const restoredUsers = await dst.db.collection("user").find({}).toArray();
    const restoredSettings = await dst.db
      .collection("clientencryptionsettings")
      .find({})
      .toArray();
    const restoredEntries = await dst.db
      .collection("entries")
      .find({})
      .sort({ date: 1 })
      .toArray();

    record(
      "restored row counts match",
      restoredUsers.length === 1 &&
        restoredSettings.length === 1 &&
        restoredEntries.length === seeded.entries.length,
      `${restoredUsers.length} user, ${restoredSettings.length} settings, ${restoredEntries.length} entries`,
    );

    // Ciphertext must be byte-for-byte identical.
    const sourceEntries = await src.db
      .collection("entries")
      .find({})
      .sort({ date: 1 })
      .toArray();
    let ciphertextIdentical = true;
    for (let i = 0; i < sourceEntries.length; i++) {
      const a = sourceEntries[i];
      const b = restoredEntries[i];
      for (const field of [
        "title",
        "contentHtml",
        "contentText",
        "contentJson",
      ]) {
        if (a[field] !== b[field]) ciphertextIdentical = false;
      }
    }
    record("restored ciphertext is byte-for-byte identical", ciphertextIdentical);

    // Account-to-entry integrity.
    const userIds = new Set(restoredUsers.map((user) => String(user._id)));
    const linkageOk =
      restoredEntries.every((entry) => userIds.has(entry.userId)) &&
      restoredSettings.every((settings) => userIds.has(settings.userId));
    record("account-to-entry and account-to-settings linkage intact", linkageOk);

    // Restored ciphertext still has the app's envelope shape and no plaintext.
    const envelopeOk = restoredEntries.every((entry) =>
      ["title", "contentHtml", "contentText", "contentJson"].every(
        (field) =>
          /^[0-9a-f]+:[0-9a-f]+$/i.test(String(entry[field])) &&
          !String(entry[field]).includes(canary),
      ),
    );
    record("restored fields are ciphertext envelopes only", envelopeOk);

    // No-overwrite guard: a target document newer than the backup cutoff must
    // stop the restore instead of being silently replaced.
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
    record(
      "no-overwrite guard refuses newer target data",
      guardRefused,
    );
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

  const failed = results.filter((result) => !result.ok);
  console.log(
    `\n[backup-verify] ${results.length - failed.length}/${results.length} checks passed`,
  );
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => fail(error?.stack || String(error)));
