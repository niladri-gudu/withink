#!/usr/bin/env node
/**
 * Phase 4C — object-storage backup & recovery drill.
 *
 * ISOLATED SIMULATION against a disposable local MinIO container and a
 * disposable local MongoDB. It does NOT touch Cloudflare R2 or production.
 *
 * It proves the provider-agnostic object-recovery strategy that does not depend
 * on R2 object versioning (which is still beta as of early 2026):
 *
 *   - Every object under the user namespaces is copied to a SEPARATE backup
 *     bucket. A backup copy is byte-identical (checksum-verified).
 *   - After an accidental overwrite and deletion in the primary bucket, the
 *     original bytes are still recoverable from the backup bucket.
 *   - Restoring from the backup bucket returns the primary to the exact
 *     original checksums.
 *   - The cross-system consistency checker runs against the synthetic DB and
 *     reports orphaned objects and missing server-readable references.
 *
 * Status: local simulation only. It is NOT proof that the production R2 bucket
 * has a backup bucket, versioning, or lifecycle rules configured.
 *
 * Usage:
 *   node scripts/backup/r2-verify.mjs [--metadata-out <path>]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { MongoClient } from "mongodb";

import {
  classifyConsistency,
  buildServerRefs,
  normalizeUsers,
} from "./consistency-lib.mjs";
import {
  createRecorder,
  createS3Client,
  docker,
  sha256,
  waitForPort,
} from "./lib.mjs";

const S3_PORT = Number(process.env.R2_VERIFY_S3_PORT || 9100);
const MONGO_PORT = Number(process.env.R2_VERIFY_MONGO_PORT || 27020);
const HOST = "127.0.0.1";
const S3_CONTAINER = "withink-phase4c-s3-verify";
const MONGO_CONTAINER = "withink-phase4c-r2-mongo-verify";
const MONGO_URI = `mongodb://${HOST}:${MONGO_PORT}/`;
const MONGO_DB = "withink_p4c_r2";
const PRIMARY = "withink-dr-primary";
const BACKUP = "withink-dr-backup";
const PUBLIC_BASE = "https://assets.example.test";

// The S3 mock accepts any credentials; these are synthetic and meaningless.
const S3_ACCESS_KEY = "withink-dr-access";
const S3_SECRET_KEY = "withink-dr-secret";

const recorder = createRecorder("r2-verify");

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index !== -1 ? process.argv[index + 1] : undefined;
}
const metadataOut = argValue("--metadata-out");

const s3 = await createS3Client({
  endpoint: `http://${HOST}:${S3_PORT}`,
  region: "us-east-1",
  forcePathStyle: true,
  accessKeyId: S3_ACCESS_KEY,
  secretAccessKey: S3_SECRET_KEY,
});

const {
  CreateBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
  ListBucketsCommand,
} =
  await import("@aws-sdk/client-s3");

/** The TCP port opens before Tomcat finishes booting; probe a real S3 call. */
async function waitForS3Ready(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await s3.send(new ListBucketsCommand({}));
      return;
    } catch (error) {
      if (Date.now() >= deadline) {
        throw new Error(`S3 mock did not become ready: ${error.message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

async function put(bucket, key, bytes, contentType = "application/octet-stream") {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: bytes,
      ContentType: contentType,
    }),
  );
}

async function getBytes(bucket, key) {
  const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  return Buffer.from(await response.Body.transformToByteArray());
}

async function copyObject(sourceBucket, key, targetBucket) {
  const encoded = key.split("/").map(encodeURIComponent).join("/");
  await s3.send(
    new CopyObjectCommand({
      Bucket: targetBucket,
      Key: key,
      CopySource: `${sourceBucket}/${encoded}`,
    }),
  );
}

async function remove(bucket, key) {
  await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

async function listKeys(bucket) {
  const { ListObjectsV2Command } = await import("@aws-sdk/client-s3");
  const response = await s3.send(new ListObjectsV2Command({ Bucket: bucket }));
  return (response.Contents || []).map((object) => object.Key).sort();
}

function seedObjects() {
  const marker = (label) => Buffer.from(`withink-p4c-${label}-${"x".repeat(48)}`);
  return {
    "journal/u1/image-a.webp": marker("A"),
    "journal/u1/image-b.png": marker("B"),
    "avatars/u1/avatar/avatar.jpg": marker("C"),
    "system/u1/feedback/shot.png": marker("D"),
    "journal/deleted-user/ghost.webp": marker("E"),
  };
}

async function seedMongo(db) {
  await db.collection("user").insertMany([
    {
      _id: "u1",
      id: "u1",
      name: "Drill One",
      email: "u1@example.invalid",
      image: "/api/media/avatars/u1/avatar/avatar.jpg",
    },
    {
      _id: "u2",
      id: "u2",
      name: "Drill Two",
      email: "u2@example.invalid",
      // Deliberately missing object — exercises missing-reference detection.
      image: "/api/media/avatars/u2/avatar/missing.jpg",
    },
  ]);
  await db.collection("feedback").insertOne({
    userId: "u1",
    email: "u1@example.invalid",
    category: "bug",
    subject: "Synthetic",
    message: "Synthetic",
    imageUrl: `${PUBLIC_BASE}/system/u1/feedback/shot.png`,
    status: "pending",
  });
  await db.collection("clientencryptionsettings").insertOne({
    userId: "u1",
    isClientEncrypted: true,
    encryptionSalt: "a".repeat(32),
    verificationCiphertext: `${"a".repeat(24)}:${"b".repeat(96)}`,
    kdfIterations: 600_000,
    recoveryCiphertext: `${"c".repeat(24)}:${"d".repeat(96)}`,
    recoverySalt: "e".repeat(32),
    recoveryCodeHash: "f".repeat(64),
    recoveryCreatedAt: new Date(),
  });
  await db.collection("entries").insertOne({
    userId: "u1",
    date: "2026-11-01",
    title: `${"1".repeat(24)}:${"2".repeat(96)}`,
    contentHtml: `${"3".repeat(24)}:${"4".repeat(96)}`,
    contentText: `${"5".repeat(24)}:${"6".repeat(96)}`,
    contentJson: `${"7".repeat(24)}:${"8".repeat(96)}`,
    rev: 1,
    deletedAt: null,
  });
}

async function runConsistency(db) {
  const { ListObjectsV2Command } = await import("@aws-sdk/client-s3");
  const listing = await s3.send(new ListObjectsV2Command({ Bucket: PRIMARY }));
  const objects = (listing.Contents || []).map((object) => ({
    key: object.Key,
    size: object.Size ?? 0,
  }));
  const users = normalizeUsers(await db.collection("user").find({}).toArray());
  const feedback = await db.collection("feedback").find({}).toArray();
  return classifyConsistency({
    objects,
    users,
    serverRefs: buildServerRefs({ users, feedback }),
    expectedEnvPrefix: "",
    publicBase: PUBLIC_BASE,
  });
}

async function main() {
  console.log(
    "[r2-verify] starting disposable S3 mock (adobe/s3mock) + MongoDB (local only)…",
  );
  docker(["rm", "-f", S3_CONTAINER]);
  docker(["rm", "-f", MONGO_CONTAINER]);

  docker([
    "run",
    "-d",
    "--name",
    S3_CONTAINER,
    "-p",
    `${S3_PORT}:9090`,
    "adobe/s3mock:latest",
  ]);
  docker([
    "run",
    "-d",
    "--name",
    MONGO_CONTAINER,
    "-p",
    `${MONGO_PORT}:27017`,
    "mongo:7",
    "--bind_ip_all",
  ]);

  await Promise.all([
    waitForPort(HOST, S3_PORT, 120_000),
    waitForPort(HOST, MONGO_PORT, 60_000),
  ]);
  await waitForS3Ready(120_000);

  const mongo = new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  let metadata;
  try {
    await mongo.connect();
    await mongo.db("admin").command({ ping: 1 });
    const db = mongo.db(MONGO_DB);
    await db.dropDatabase();

    await s3.send(new CreateBucketCommand({ Bucket: PRIMARY }));
    await s3.send(new CreateBucketCommand({ Bucket: BACKUP }));
    recorder.record("primary and backup buckets created", true);

    const seeds = seedObjects();
    const originalChecksums = {};
    for (const [key, bytes] of Object.entries(seeds)) {
      await put(PRIMARY, key, bytes);
      originalChecksums[key] = sha256(bytes);
    }
    const seededKeys = await listKeys(PRIMARY);
    recorder.record("synthetic objects seeded", seededKeys.length === 5, `${seededKeys.length} objects`);

    let checksumsOk = true;
    for (const [key, expected] of Object.entries(originalChecksums)) {
      if (sha256(await getBytes(PRIMARY, key)) !== expected) checksumsOk = false;
    }
    recorder.record("seed checksums read back exactly", checksumsOk);

    await seedMongo(db);

    // Baseline consistency: expect one orphan and one missing reference.
    const baseline = await runConsistency(db);
    recorder.record(
      "consistency detects orphaned object",
      baseline.orphanedObjects.length === 1 &&
        baseline.orphanedObjects[0].key === "journal/deleted-user/ghost.webp",
    );
    recorder.record(
      "consistency detects missing server-readable reference",
      baseline.missingReferences.length === 1 &&
        baseline.missingReferences[0].key === "avatars/u2/avatar/missing.jpg",
    );
    recorder.record(
      "consistency reports journal objects as unverifiable (not missing)",
      baseline.summary.journalObjectsUnverifiable === 2,
      `${baseline.summary.journalObjectsUnverifiable} journal objects`,
    );
    recorder.record(
      "consistency finds no cross-tenant references",
      baseline.crossTenantReferences.length === 0,
    );

    // Object backup: copy every primary object to the isolated backup bucket.
    for (const key of seededKeys) {
      await copyObject(PRIMARY, key, BACKUP);
    }
    let backupChecksumsOk = true;
    for (const [key, expected] of Object.entries(originalChecksums)) {
      if (sha256(await getBytes(BACKUP, key)) !== expected) backupChecksumsOk = false;
    }
    recorder.record(
      "backup bucket holds byte-identical copies",
      backupChecksumsOk,
      `${(await listKeys(BACKUP)).length} objects`,
    );

    // Simulate accidental loss: overwrite B, delete A and C in the primary.
    await put(PRIMARY, "journal/u1/image-b.png", Buffer.from("CORRUPTED-OVERWRITE"));
    await remove(PRIMARY, "journal/u1/image-a.webp");
    await remove(PRIMARY, "avatars/u1/avatar/avatar.jpg");
    recorder.record(
      "primary bucket lost the originals (overwrite + delete)",
      sha256(await getBytes(PRIMARY, "journal/u1/image-b.png")) !==
        originalChecksums["journal/u1/image-b.png"],
    );

    // The backup still holds the pristine bytes.
    let backupRecoverable = true;
    for (const key of [
      "journal/u1/image-a.webp",
      "journal/u1/image-b.png",
      "avatars/u1/avatar/avatar.jpg",
    ]) {
      if (sha256(await getBytes(BACKUP, key)) !== originalChecksums[key]) {
        backupRecoverable = false;
      }
    }
    recorder.record(
      "backup copies survive the primary loss with original checksums",
      backupRecoverable,
    );

    // Restore: copy the backup copies back over the primary.
    for (const key of seededKeys) {
      await copyObject(BACKUP, key, PRIMARY);
    }
    let restoredChecksumsOk = true;
    for (const [key, expected] of Object.entries(originalChecksums)) {
      if (sha256(await getBytes(PRIMARY, key)) !== expected) restoredChecksumsOk = false;
    }
    recorder.record("restore returns primary to original checksums", restoredChecksumsOk);

    // Consistency after restore should equal the baseline findings exactly.
    const after = await runConsistency(db);
    recorder.record(
      "consistency after restore matches baseline findings",
      JSON.stringify(after.summary) === JSON.stringify(baseline.summary),
    );
    recorder.record(
      "checker does not silently discard orphan/deleted data",
      after.orphanedObjects.length === 1 && after.missingReferences.length === 1,
    );

    metadata = {
      generatedAt: new Date().toISOString(),
      target: "objects",
      provider: "local-simulation-s3mock",
      completedAt: new Date().toISOString(),
      restoreVerifiedAt: new Date().toISOString(),
      primaryBucket: PRIMARY,
      backupBucket: BACKUP,
      objectCount: seededKeys.length,
      recoveredObjects: 3,
      baselineFindings: baseline.summary,
      status: recorder.results.every((result) => result.ok) ? "success" : "failure",
    };
  } finally {
    try {
      await mongo.db(MONGO_DB).dropDatabase();
    } catch {
      /* best-effort */
    }
    await mongo.close().catch(() => {});
    docker(["rm", "-f", S3_CONTAINER]);
    docker(["rm", "-f", MONGO_CONTAINER]);
  }

  if (metadataOut && metadata) {
    fs.mkdirSync(path.dirname(metadataOut), { recursive: true });
    fs.writeFileSync(metadataOut, `${JSON.stringify(metadata, null, 2)}\n`);
    console.log(`[r2-verify] metadata written to ${metadataOut}`);
  }

  if (!recorder.finish()) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`\n[r2-verify] ${error?.stack || String(error)}\n`);
  try {
    docker(["rm", "-f", S3_CONTAINER]);
    docker(["rm", "-f", MONGO_CONTAINER]);
  } catch {
    /* ignore */
  }
  process.exit(1);
});
