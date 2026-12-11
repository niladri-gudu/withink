#!/usr/bin/env node
/**
 * Export the durable, append-only deletion log into a recovery manifest.
 *
 * Reads every immutable event object under `v1/` plus writer-health checkpoints
 * under `checkpoints/`, folds them in timestamp order (so delete->restore and
 * out-of-order retries are correct), and writes:
 *   - <out>        the version-1 deletion manifest consumed by dr:reconcile
 *   - <meta-out>   a secret-free completeness sidecar
 *
 * Exit codes:
 *   0  complete  — history for the recovery window is available
 *   2  PARTIAL   — manifest written but history is incomplete (missing/stale
 *                  checkpoint, malformed events, or event-id conflicts)
 *   1  error     — could not read the log at all
 *
 * Dry-run/safety: the object endpoint must be local unless `--allow-remote` is
 * passed AND DR_ALLOW_REMOTE=1, mirroring the other DR tools. Credentials are
 * read only from the environment and are never printed.
 *
 * Usage:
 *   DELETION_LOG_BUCKET=… R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… \
 *   node scripts/backup/export-deletion-manifest.mjs \
 *     --out ./deletions.json --checkpoint-max-age-minutes 1440
 */

import fs from "node:fs";
import path from "node:path";

import {
  buildManifest,
  dedupeEvents,
  evaluateCompleteness,
  parseEvent,
  summarizeDeletionLog,
} from "./deletion-log-lib.mjs";
import {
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
const endpoint =
  arg("endpoint") ||
  process.env.DELETION_LOG_ENDPOINT ||
  (process.env.DELETION_LOG_ACCOUNT_ID || process.env.R2_ACCOUNT_ID
    ? `https://${process.env.DELETION_LOG_ACCOUNT_ID || process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
    : "");
const bucket = arg("bucket") || process.env.DELETION_LOG_BUCKET || "";
const accessKeyId =
  process.env.DELETION_LOG_ACCESS_KEY_ID || process.env.R2_ACCESS_KEY_ID;
const secretAccessKey =
  process.env.DELETION_LOG_SECRET_ACCESS_KEY ||
  process.env.R2_SECRET_ACCESS_KEY;
const outPath = arg("out", "deletions.json");
const metaPath = arg("meta-out", `${outPath}.meta.json`);
const maxAgeMinutes = Number(arg("checkpoint-max-age-minutes", "60"));

if (!endpoint || !bucket) {
  console.error(
    "Required: DELETION_LOG_BUCKET (or --bucket) and an R2/DELETION_LOG account id (or --endpoint)",
  );
  process.exit(2);
}
if (!isLocalEndpoint(endpoint) && !(allowRemote && process.env.DR_ALLOW_REMOTE === "1")) {
  console.error(
    "[export-deletions] refusing a remote endpoint without --allow-remote + DR_ALLOW_REMOTE=1",
  );
  process.exit(2);
}
if (!accessKeyId || !secretAccessKey) {
  console.error("[export-deletions] missing API credentials in the environment");
  process.exit(2);
}

const s3 = await createS3Client({
  endpoint,
  region: "auto",
  forcePathStyle: isLocalEndpoint(endpoint),
  accessKeyId,
  secretAccessKey,
});

async function getText(key) {
  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const response = await s3.send(
    new GetObjectCommand({ Bucket: bucket, Key: key }),
  );
  return response.Body.transformToString();
}

async function getJson(key) {
  return JSON.parse(await getText(key));
}

const generatedAt = new Date().toISOString();
console.log(
  `[export-deletions] bucket=${bucket} endpoint=${redactUri(endpoint)} ` +
    `window=${maxAgeMinutes}m`,
);

let events;
let checkpoints;
try {
  const eventObjects = await listAllObjects(s3, bucket, "v1/");
  const checkpointObjects = await listAllObjects(s3, bucket, "checkpoints/");

  const parsed = [];
  for (const object of eventObjects) {
    try {
      const raw = await getText(object.key);
      parsed.push({ ...parseEvent(raw), key: object.key });
    } catch (error) {
      parsed.push({
        ok: false,
        key: object.key,
        errors: [`unreadable: ${error?.name || "error"}`],
      });
    }
  }

  const deduped = dedupeEvents(parsed);
  events = deduped;

  checkpoints = [];
  for (const object of checkpointObjects) {
    try {
      checkpoints.push(await getJson(object.key));
    } catch {
      checkpoints.push({ schemaVersion: -1 }); // invalid on purpose
    }
  }

  const completeness = evaluateCompleteness({
    checkpoints,
    generatedAt,
    maxAgeMinutes,
    malformed: deduped.malformed,
    conflicts: deduped.conflicts,
  });

  const manifest = buildManifest(deduped.events, { generatedAt });
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(
    metaPath,
    `${JSON.stringify(
      {
        ...summarizeDeletionLog({ ...deduped, completeness }),
        generatedAt,
        manifest: path.basename(outPath),
      },
      null,
      2,
    )}\n`,
  );

  const summary = summarizeDeletionLog({ ...deduped, completeness });
  console.log(`[export-deletions] ${JSON.stringify(summary)}`);
  console.log(
    `[export-deletions] wrote ${outPath} (${manifest.accounts.length} account(s), ` +
      `${manifest.entries.length} entr(y/ies)) and ${metaPath}`,
  );

  if (!completeness.complete) {
    console.error("[export-deletions] PARTIAL — history is incomplete:");
    for (const reason of completeness.reasons) console.error(`  - ${reason}`);
    process.exit(2);
  }
  console.log("[export-deletions] complete — deletion history covers the window.");
} catch (error) {
  console.error(`[export-deletions] failed: ${error?.message || error}`);
  process.exit(1);
}
