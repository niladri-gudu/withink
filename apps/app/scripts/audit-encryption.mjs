// Read-only audit of migration state for the zero-knowledge rollout.
//
// Finds every account that still has plaintext entry rows and reports whether
// the account is marked encrypted. Two signals matter:
//   - isClientEncrypted = false with plaintext rows  → unmigrated (expected for
//     legacy accounts; the app forces MandatoryDiarySetup on next load).
//   - isClientEncrypted = true with plaintext rows   → INCONSISTENT. The
//     migration should have rewritten every row before flipping the flag, so
//     this indicates a partial/interrupted migration that needs review.
//
// Usage:
//   node scripts/audit-encryption.mjs [--db=withink_dev] [--limit=500] [--json]
//
// MONGODB_URI is read from the environment or app/.env.local, matching the
// other operational scripts. It never writes to the database.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(__dirname, "..");

// `iv:ciphertext` hex produced by lib/crypto-client encryptText().
const CIPHERTEXT = /^[0-9a-f]{24}:[0-9a-f]{32,}$/i;

function readArg(name) {
  const arg = process.argv.find((a) => a.startsWith(`${name}=`));
  return arg ? arg.slice(name.length + 1) : undefined;
}

function hasFlag(name) {
  return process.argv.includes(name);
}

function parseDotEnv(filePath) {
  try {
    const vars = {};
    for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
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
  } catch {
    return {};
  }
}

async function main() {
  const dbName = readArg("--db") || "withink_dev";
  const limit = Math.max(1, Number(readArg("--limit") || 500));
  const dotEnv = parseDotEnv(resolve(APP_DIR, ".env.local"));
  const mongodbUri = process.env.MONGODB_URI || dotEnv.MONGODB_URI;

  if (!mongodbUri) {
    throw new Error(
      "MONGODB_URI not found. Set MONGODB_URI in the environment or app/.env.local.",
    );
  }

  await mongoose.connect(mongodbUri, { dbName, bufferCommands: false });
  const db = mongoose.connection.db;

  const grouped = await db
    .collection("entries")
    .aggregate([
      {
        $match: {
          $or: [
            { contentHtml: { $not: CIPHERTEXT } },
            { contentText: { $not: CIPHERTEXT } },
          ],
        },
      },
      {
        $group: {
          _id: "$userId",
          plaintextEntries: { $sum: 1 },
          latestDate: { $max: "$date" },
        },
      },
      { $sort: { plaintextEntries: -1 } },
      { $limit: limit },
    ])
    .toArray();

  const settings = db.collection("clientencryptionsettings");
  const report = [];
  for (const row of grouped) {
    const setting = await settings.findOne(
      { userId: row._id },
      { projection: { isClientEncrypted: 1, recoveryCiphertext: 1 } },
    );
    report.push({
      userId: row._id,
      plaintextEntries: row.plaintextEntries,
      latestDate: row.latestDate,
      isClientEncrypted: !!setting?.isClientEncrypted,
      hasRecoveryKey: !!setting?.recoveryCiphertext,
    });
  }

  const inconsistent = report.filter((row) => row.isClientEncrypted);
  const unmigrated = report.filter((row) => !row.isClientEncrypted);
  const summary = {
    database: dbName,
    scannedAccounts: limit,
    accountsWithPlaintext: report.length,
    unmigratedAccounts: unmigrated.length,
    inconsistentEncryptedAccounts: inconsistent.length,
    plaintextEntries: report.reduce(
      (sum, row) => sum + row.plaintextEntries,
      0,
    ),
  };

  if (hasFlag("--json")) {
    console.log(JSON.stringify({ summary, report }, null, 2));
  } else {
    console.log(`Encryption migration audit — database "${dbName}"`);
    console.log(
      `Accounts with plaintext rows: ${summary.accountsWithPlaintext} ` +
        `(${summary.unmigratedAccounts} unmigrated, ` +
        `${summary.inconsistentEncryptedAccounts} inconsistent)`,
    );
    console.log(`Plaintext entry rows: ${summary.plaintextEntries}`);
    console.log("");
    if (report.length === 0) {
      console.log("No plaintext rows found. Every account is fully migrated.");
    } else {
      for (const row of report) {
        const state = row.isClientEncrypted
          ? "INCONSISTENT: marked encrypted"
          : "unmigrated (forced through setup on next load)";
        console.log(
          `  ${row.userId}  ${row.plaintextEntries} row(s)  ` +
            `latest ${row.latestDate ?? "?"}  ${state}` +
            `${row.hasRecoveryKey ? "  recovery-key" : "  NO recovery-key"}`,
        );
      }
    }
  }

  await mongoose.disconnect();

  // An encrypted account with plaintext rows is a real integrity failure;
  // unmigrated legacy accounts are expected until they next sign in.
  if (inconsistent.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error("Encryption audit failed:", err);
  process.exit(1);
});
