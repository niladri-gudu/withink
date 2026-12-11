// Copies the diary-lock unlock-proof hash into client encryption settings.
//
// The Diary Lock (PIN) is being removed. Its `unlockProofHash` is still needed:
// it authorizes privileged zero-knowledge operations (changing the Diary
// Password, rotating the recovery key). This one-off script moves it to
// `clientencryptionsettings.masterKeyProofHash`.
//
// Idempotent:
//   - Only copies a non-empty `locksettings.unlockProofHash`.
//   - Never overwrites an already-set `masterKeyProofHash`.
//   - Creates nothing: accounts without client encryption settings are skipped.
//   - Leaves `locksettings` untouched (kept for one release as rollback data).
//
// Usage:
//   node scripts/migrate-unlock-proof-to-encryption.mjs           # dry run
//   node scripts/migrate-unlock-proof-to-encryption.mjs --apply   # write
//
// The MONGODB_URI is read from app/.env.local unless MONGODB_URI is set in the
// environment. Set IS_PROD=true to target `withink_prod`; otherwise
// `withink_dev`.
//
// Prints counts; exits non-zero on any failure.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(__dirname, "..");

function hasFlag(name) {
  return process.argv.includes(name);
}

function parseDotEnv(filePath) {
  const content = readFileSync(filePath, "utf8");
  const vars = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    vars[key] = value;
  }
  return vars;
}

function loadMongoUri() {
  const dotEnv = parseDotEnv(resolve(APP_DIR, ".env.local"));
  return process.env.MONGODB_URI || dotEnv.MONGODB_URI;
}

async function main() {
  const apply = hasFlag("--apply");
  const dbName = process.env.IS_PROD === "true" ? "withink_prod" : "withink_dev";
  const mongodbUri = loadMongoUri();

  if (!mongodbUri) {
    throw new Error(
      "MONGODB_URI not found. Set MONGODB_URI in the environment or app/.env.local.",
    );
  }

  console.log(`Connecting to MongoDB database "${dbName}" ...`);
  await mongoose.connect(mongodbUri, { dbName, bufferCommands: false });
  const db = mongoose.connection.db;

  const lockCol = db.collection("locksettings");
  const encCol = db.collection("clientencryptionsettings");

  const withProof = await lockCol
    .find(
      { unlockProofHash: { $ne: "", $exists: true } },
      { projection: { userId: 1, unlockProofHash: 1 } },
    )
    .toArray();
  console.log(`Source: ${withProof.length} lock setting(s) have a proof hash`);

  let updated = 0;
  let alreadySet = 0;
  let noEncryptionSettings = 0;

  for (const row of withProof) {
    const existing = await encCol.findOne(
      { userId: row.userId },
      { projection: { masterKeyProofHash: 1 } },
    );

    if (!existing) {
      noEncryptionSettings++;
      continue;
    }
    if (existing.masterKeyProofHash) {
      alreadySet++;
      continue;
    }

    if (apply) {
      await encCol.updateOne(
        { userId: row.userId, masterKeyProofHash: { $in: [null, ""] } },
        { $set: { masterKeyProofHash: row.unlockProofHash } },
      );
    }
    updated++;
  }

  console.log(
    `${apply ? "Copied" : "Would copy"} masterKeyProofHash: ${updated}`,
  );
  console.log(`Already set (left untouched): ${alreadySet}`);
  console.log(`Skipped (no client encryption settings): ${noEncryptionSettings}`);

  if (!apply) {
    console.log(
      "Dry run only — no changes were made. Re-run with --apply to write.",
    );
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
