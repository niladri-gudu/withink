#!/usr/bin/env node
/**
 * Cross-system consistency checker: MongoDB references vs. object storage.
 *
 * Reads ONLY object keys/metadata and non-secret database fields. It never
 * decrypts journal content and never prints object bodies, signed URLs, or
 * credentials.
 *
 * What it can prove:
 *   - No object belongs to a user that no longer exists (deletion residue /
 *     cross-system drift).
 *   - Every server-readable reference (`user.image`, `feedback.imageUrl`)
 *     resolves to an existing object in the right tenant's namespace.
 *   - Object keys match the environment prefix expected for this target.
 *
 * What it CANNOT prove (by design): whether an encrypted entry references a
 * journal image that is missing from the bucket. Those references live inside
 * the ciphertext and require the user's master key.
 *
 * Usage (local S3 mock):
 *   R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… \
 *   node scripts/backup/consistency-check.mjs \
 *     --mongo-uri mongodb://127.0.0.1:27020/ --db withink_p4c_r2 \
 *     --endpoint http://127.0.0.1:9100 --bucket withink-dr-primary \
 *     --public-base https://assets.withink.me --env-prefix ""
 *
 * Production (read-only, explicitly authorized):
 *   DR_ALLOW_REMOTE=1 R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… \
 *   node scripts/backup/consistency-check.mjs \
 *     --allow-remote --db withink_prod --env-prefix "" --json-out report.json
 */

import fs from "node:fs";
import path from "node:path";

import { MongoClient } from "mongodb";

import {
  buildServerRefs,
  classifyConsistency,
  normalizeUsers,
} from "./consistency-lib.mjs";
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
const mongoUri =
  arg("mongo-uri") || process.env.MONGODB_URI || "";
const dbName = arg("db") || "";
const bucket = arg("bucket") || process.env.R2_BUCKET_NAME || "";
const endpoint =
  arg("endpoint") ||
  process.env.R2_ENDPOINT ||
  (process.env.R2_ACCOUNT_ID
    ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
    : "");
const publicBase =
  arg("public-base") || process.env.R2_PUBLIC_URL || "";
const envPrefix =
  arg("env-prefix") ?? (process.env.IS_PROD === "true" ? "" : "dev-");
const prefix = arg("prefix") || "";
const jsonOut = arg("json-out");

if (!mongoUri || !dbName || !bucket || !endpoint || !publicBase) {
  console.error(
    "Missing required inputs: --mongo-uri, --db, --bucket, --endpoint, --public-base",
  );
  process.exit(2);
}
if (!/^[a-z0-9_]+$/i.test(dbName)) {
  console.error(`Unsafe database name: ${dbName}`);
  process.exit(2);
}
if (!["", "dev-"].includes(envPrefix)) {
  console.error(`--env-prefix must be "" or "dev-"`);
  process.exit(2);
}

try {
  assertLocalMongoUri(mongoUri, { allowRemote });
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

const localEndpoint = isLocalEndpoint(endpoint);
if (!localEndpoint && !(allowRemote && process.env.DR_ALLOW_REMOTE === "1")) {
  console.error(
    "Refusing a remote object-storage endpoint. Set DR_ALLOW_REMOTE=1 and " +
      "pass --allow-remote only for an authorized read-only staging/production run.",
  );
  process.exit(2);
}

const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
if (!accessKeyId || !secretAccessKey) {
  console.error("R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY are required");
  process.exit(2);
}

const client = await createS3Client({
  endpoint,
  region: "auto",
  forcePathStyle: localEndpoint,
  accessKeyId,
  secretAccessKey,
});

const mongo = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 8_000 });
let report;
try {
  console.log(
    `[consistency] mongo=${redactUri(mongoUri)} db=${dbName} endpoint=${
      localEndpoint ? endpoint : "(remote)"
    } bucket=${bucket} prefix=${envPrefix || "(none)"}`,
  );

  await mongo.connect();
  await mongo.db("admin").command({ ping: 1 });
  const db = mongo.db(dbName);

  const users = normalizeUsers(await db.collection("user").find({}).toArray());
  const feedback = await db.collection("feedback").find({}).toArray();
  const objects = await listAllObjects(client, bucket, prefix);

  report = classifyConsistency({
    objects,
    users,
    serverRefs: buildServerRefs({ users, feedback }),
    expectedEnvPrefix: envPrefix,
    publicBase,
  });
  report.generatedAt = new Date().toISOString();
  report.target = { database: dbName, bucket, envPrefix };
  report.provider = localEndpoint ? "local-s3" : "cloudflare-r2";
} catch (error) {
  console.error(`[consistency] failed: ${error?.message || error}`);
  process.exit(1);
} finally {
  await mongo.close().catch(() => {});
}

console.log("\nSummary");
for (const [key, value] of Object.entries(report.summary)) {
  console.log(`  ${key}: ${JSON.stringify(value)}`);
}

const sections = [
  ["Orphaned objects (owner account missing)", report.orphanedObjects],
  ["Missing server-readable references", report.missingReferences],
  ["Cross-tenant references", report.crossTenantReferences],
  ["Environment-prefix mismatches", report.envPrefixMismatches],
  ["Unparsable object keys", report.unparsableKeys],
];
for (const [title, items] of sections) {
  if (!items.length) continue;
  console.log(`\n${title}:`);
  for (const item of items.slice(0, 100)) {
    console.log(`  - ${typeof item === "string" ? item : JSON.stringify(item)}`);
  }
  if (items.length > 100) console.log(`  … and ${items.length - 100} more`);
}

console.log(
  `\nJournal objects unverifiable by design: ${report.journalObjectsUnverifiable.count}` +
    " (encrypted references; requires the user's master key)",
);

if (jsonOut) {
  fs.mkdirSync(path.dirname(jsonOut), { recursive: true });
  fs.writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n[consistency] report written to ${jsonOut}`);
}

if (!report.ok) {
  console.error(
    `\n[consistency] FAIL — ${report.orphanedObjects.length + report.missingReferences.length + report.crossTenantReferences.length + report.envPrefixMismatches.length + report.unparsableKeys.length} actionable finding(s)`,
  );
  process.exit(1);
}
console.log("\n[consistency] PASS — no actionable inconsistencies found");
