#!/usr/bin/env node
/**
 * Apply a deletion manifest to a freshly restored database (and optionally its
 * object bucket) so a restore does not resurrect accounts or entries the user
 * deleted after the backup snapshot was taken.
 *
 * Dry-run by default. `--apply` also requires `--confirm <database-name>` so a
 * mistaken invocation cannot delete live data.
 *
 * Usage:
 *   node scripts/backup/reconcile-deletions.mjs \
 *     --manifest deletions.json \
 *     --mongo-uri mongodb://127.0.0.1:27030/ --db withink_p4c_restore --apply \
 *     --confirm withink_p4c_restore
 *
 * Add `--with-objects --endpoint … --bucket …` to purge the restored bucket's
 * account prefixes. Entry images cannot be mapped server-side (their references
 * are encrypted), so they are surfaced by the consistency checker instead of
 * being guessed at here.
 */

import fs from "node:fs";
import path from "node:path";

import { MongoClient } from "mongodb";

import {
  ACCOUNT_COLLECTIONS,
  summarizeDeletionManifest,
  validateDeletionManifest,
} from "./deletions-lib.mjs";
import {
  assertLocalMongoUri,
  createS3Client,
  isLocalEndpoint,
  listAllObjects,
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
const apply = flag("apply");
const withObjects = flag("with-objects");
const manifestPath = arg("manifest");
const mongoUri = arg("mongo-uri") || process.env.MONGODB_URI || "";
const dbName = arg("db") || "";
const confirm = arg("confirm") || "";
const endpoint =
  arg("endpoint") ||
  process.env.R2_ENDPOINT ||
  (process.env.R2_ACCOUNT_ID
    ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
    : "");
const bucket = arg("bucket") || process.env.R2_BUCKET_NAME || "";
const envPrefix =
  arg("env-prefix") ?? (process.env.IS_PROD === "true" ? "" : "dev-");
// Completeness gate: refuses to APPLY an incomplete deletion history unless the
// operator explicitly accepts PARTIAL. See export-deletion-manifest.mjs.
const metaPath = arg("meta");
const allowPartial = flag("allow-partial");
const assumeComplete = flag("assume-complete");

if (!manifestPath || !mongoUri || !dbName) {
  console.error("Required: --manifest, --mongo-uri, --db");
  process.exit(2);
}
if (!/^[a-z0-9_]+$/i.test(dbName)) {
  console.error(`Unsafe database name: ${dbName}`);
  process.exit(2);
}
if (apply && confirm !== dbName) {
  console.error(
    `Refusing to apply: --confirm must exactly match --db (${dbName}).`,
  );
  process.exit(2);
}
try {
  assertLocalMongoUri(mongoUri, { allowRemote });
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const validated = validateDeletionManifest(raw);
if (!validated.ok) {
  console.error("[reconcile] invalid deletion manifest:");
  for (const error of validated.errors) console.error(`  - ${error}`);
  process.exit(2);
}
const manifest = validated.manifest;
console.log(`[reconcile] manifest ${JSON.stringify(summarizeDeletionManifest(manifest))}`);
console.log(
  `[reconcile] target mongo=${redactUri(mongoUri)} db=${dbName} mode=${apply ? "APPLY" : "dry-run"}`,
);

// --- Completeness gate -----------------------------------------------------
// The manifest is only trustworthy for the recovery window if the export
// sidecar says the deletion history was complete. Absent or incomplete history
// is reported as PARTIAL; applying it requires explicit --allow-partial.
let completeness = { complete: false, reasons: [] };
if (metaPath) {
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    completeness = {
      complete: meta.complete === true,
      reasons: Array.isArray(meta.reasons) ? meta.reasons : [],
    };
  } catch (error) {
    console.error(
      `[reconcile] could not read --meta ${metaPath}: ${error?.message || error}`,
    );
    process.exit(2);
  }
} else if (assumeComplete) {
  completeness = { complete: true, reasons: [] };
} else {
  completeness = {
    complete: false,
    reasons: [
      "no completeness sidecar supplied (--meta <deletions.json.meta.json>)",
    ],
  };
}

if (!completeness.complete) {
  console.error("[reconcile] PARTIAL — deletion history is not verified:");
  for (const reason of completeness.reasons) console.error(`  - ${reason}`);
  if (apply && !allowPartial) {
    console.error(
      "[reconcile] refusing to --apply an unverified manifest. Pass " +
        "--allow-partial to proceed and record PARTIAL in the incident log.",
    );
    process.exit(3);
  }
}

function filterFor(collection, userId) {
  if (collection === "user") {
    return { $or: [{ id: userId }, { _id: userId }] };
  }
  if (collection === "verification") {
    return { $or: [{ value: userId }, { identifier: userId }] };
  }
  return { userId };
}

const mongo = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 8_000 });
const totals = { accountDocuments: 0, entryDocuments: 0, objects: 0 };
try {
  await mongo.connect();
  await mongo.db("admin").command({ ping: 1 });
  const db = mongo.db(dbName);

  // Accounts
  for (const account of manifest.accounts) {
    const userId = account.userId;
    for (const collection of ACCOUNT_COLLECTIONS) {
      const exists = await db.listCollections({ name: collection }, { nameOnly: true }).hasNext();
      if (!exists) continue;
      const filter = filterFor(collection, userId);
      if (apply) {
        const result = await db.collection(collection).deleteMany(filter);
        totals.accountDocuments += result.deletedCount ?? 0;
      } else {
        totals.accountDocuments += await db.collection(collection).countDocuments(filter);
      }
    }
  }

  // Entries
  for (const entry of manifest.entries) {
    const filter = { userId: entry.userId, date: entry.date };
    if (apply) {
      const result = await db.collection("entries").deleteMany(filter);
      totals.entryDocuments += result.deletedCount ?? 0;
    } else {
      totals.entryDocuments += await db.collection("entries").countDocuments(filter);
    }
  }

  // Objects (account prefixes only; entry images are encrypted references)
  if (withObjects && manifest.accounts.length > 0) {
    if (!endpoint || !bucket) {
      console.error("[reconcile] --with-objects requires --endpoint and --bucket");
      process.exit(2);
    }
    if (!isLocalEndpoint(endpoint) && !(allowRemote && process.env.DR_ALLOW_REMOTE === "1")) {
      console.error("[reconcile] refusing a remote object endpoint without --allow-remote + DR_ALLOW_REMOTE=1");
      process.exit(2);
    }
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    if (!accessKeyId || !secretAccessKey) {
      console.error("[reconcile] R2 credentials are required for --with-objects");
      process.exit(2);
    }
    const s3 = await createS3Client({
      endpoint,
      region: "auto",
      forcePathStyle: isLocalEndpoint(endpoint),
      accessKeyId,
      secretAccessKey,
    });
    const { DeleteObjectsCommand } = await import("@aws-sdk/client-s3");
    for (const account of manifest.accounts) {
      for (const category of ["journal", "avatars", "system"]) {
        const prefix = `${envPrefix}${category}/${account.userId}/`;
        const objects = await listAllObjects(s3, bucket, prefix);
        if (!apply) {
          totals.objects += objects.length;
          continue;
        }
        for (let i = 0; i < objects.length; i += 1000) {
          const batch = objects.slice(i, i + 1000);
          if (batch.length === 0) continue;
          await s3.send(
            new DeleteObjectsCommand({
              Bucket: bucket,
              Delete: { Objects: batch.map((object) => ({ Key: object.key })) },
            }),
          );
          totals.objects += batch.length;
        }
      }
    }
    if (manifest.entries.length > 0) {
      console.log(
        "[reconcile] note: entry image objects cannot be mapped without the " +
          "user's key; run consistency-check.mjs afterwards to surface any " +
          "orphaned journal objects.",
      );
    }
  }
} catch (error) {
  console.error(`[reconcile] failed: ${error?.message || error}`);
  process.exit(1);
} finally {
  await mongo.close().catch(() => {});
}

console.log(
  `[reconcile] ${apply ? "deleted" : "would delete"} ` +
    `${totals.accountDocuments} account document(s), ` +
    `${totals.entryDocuments} entry document(s), ` +
    `${totals.objects} object(s)`,
);
if (!apply) {
  console.log("[reconcile] dry-run only. Re-run with --apply --confirm <db> to delete.");
}
if (!completeness.complete) {
  console.log(
    "[reconcile] RESULT: PARTIAL — deleted accounts/entries are reconciled, " +
      "but deletions recorded during an unverified window may not be covered. " +
      "Record PARTIAL in the recovery log; do not claim full no-resurrection.",
  );
}
