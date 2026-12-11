#!/usr/bin/env node
/**
 * Backup-health evaluator for monitoring / alerting.
 *
 * Reads backup run records emitted by the backup tooling or an operator
 * pipeline and reports freshness against an RPO, the most recent failure, and
 * (optionally) the age of the last verified restore.
 *
 * It never reads a database or a bucket and cannot leak a secret: run records
 * pass through a strict field whitelist.
 *
 * Usage:
 *   node scripts/backup/status.mjs --runs-dir ./backup-metadata \
 *     --rpo-minutes 60 --rto-minutes 240 --restore-max-age-minutes 20160
 *
 * Exit codes: 0 healthy (or --warn-only), 1 unhealthy, 2 usage error.
 */

import fs from "node:fs";
import path from "node:path";

import {
  evaluateBackupStatus,
  formatBackupStatus,
} from "./status-lib.mjs";

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index !== -1 ? process.argv[index + 1] : fallback;
}
const asNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const runsFile = arg("runs");
const runsDir = arg("runs-dir");
const jsonOut = arg("json-out");
const warnOnly = process.argv.includes("--warn-only");
const rpoMinutes = asNumber(arg("rpo-minutes"), 60);
const rtoMinutes = asNumber(arg("rto-minutes"), 240);
const restoreMaxAgeMinutes = asNumber(arg("restore-max-age-minutes"), 0);

if (!runsFile && !runsDir) {
  console.error("Provide --runs <file> or --runs-dir <dir>");
  process.exit(2);
}

const runs = [];
function ingest(value, source) {
  try {
    if (Array.isArray(value)) {
      runs.push(...value);
    } else if (value && typeof value === "object") {
      runs.push(value);
    } else {
      console.error(`[status] ignoring ${source}: not a run record`);
    }
  } catch (error) {
    console.error(`[status] ignoring ${source}: ${error.message}`);
  }
}

if (runsFile) {
  ingest(JSON.parse(fs.readFileSync(runsFile, "utf8")), runsFile);
}
if (runsDir) {
  for (const name of fs.readdirSync(runsDir).sort()) {
    if (!name.endsWith(".json")) continue;
    const full = path.join(runsDir, name);
    try {
      ingest(JSON.parse(fs.readFileSync(full, "utf8")), full);
    } catch (error) {
      console.error(`[status] skipping ${name}: ${error.message}`);
    }
  }
}

if (runs.length === 0) {
  console.error("[status] no backup run records found");
  process.exit(warnOnly ? 0 : 1);
}

const report = evaluateBackupStatus({
  runs,
  now: Date.now(),
  rpoMinutes,
  rtoMinutes,
  restoreMaxAgeMinutes,
});
report.runCount = runs.length;

console.log(formatBackupStatus(report));

if (jsonOut) {
  fs.mkdirSync(path.dirname(jsonOut), { recursive: true });
  fs.writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n[status] report written to ${jsonOut}`);
}

if (!report.healthy && !warnOnly) process.exit(1);
