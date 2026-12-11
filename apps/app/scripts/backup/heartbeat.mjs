#!/usr/bin/env node
/**
 * Run a DR/monitoring check and ping a Better Stack heartbeat ONLY on success.
 *
 * The guiding rule: never let a monitoring script report success when a command
 * failed. The wrapped check's exit code is authoritative — a non-zero exit
 * means NO heartbeat is sent (so the missing ping alerts), and the wrapper
 * itself exits non-zero.
 *
 * The heartbeat URL is a secret (it contains a token). It is taken from
 * HEARTBEAT_URL or --url, never printed, and never placed in an error message.
 *
 * Usage:
 *   HEARTBEAT_URL="https://uptime.betterstack.com/api/v1/heartbeat/…" \
 *   node scripts/backup/heartbeat.mjs -- \
 *     node scripts/backup/status.mjs --runs-dir ./backup-metadata --rpo-minutes 1440
 *
 * Exit codes:
 *   0  check passed and the heartbeat was accepted
 *   1  the wrapped check failed (no heartbeat sent)
 *   2  the check passed but the heartbeat request failed (investigate network)
 *   3  usage/config error
 */

import { spawnSync } from "node:child_process";

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index !== -1 ? process.argv[index + 1] : fallback;
}

const separator = process.argv.indexOf("--");
const checkArgs = separator !== -1 ? process.argv.slice(separator + 1) : [];
const url = process.env.HEARTBEAT_URL || arg("url", "");
const method = (arg("method", "GET") || "GET").toUpperCase();
const timeoutMs = Number(arg("timeout-ms", "10000"));

if (checkArgs.length === 0) {
  console.error(
    "[heartbeat] usage: heartbeat.mjs [--url URL] -- <check command …>",
  );
  process.exit(3);
}
if (!url) {
  console.error("[heartbeat] HEARTBEAT_URL (or --url) is required");
  process.exit(3);
}

// Run the wrapped check with stdio inherited so its output reaches the log.
const [command, ...args] = checkArgs;
const result = spawnSync(command, args, { stdio: "inherit", env: process.env });
if (result.error) {
  console.error(`[heartbeat] could not run check: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  console.error(
    `[heartbeat] check exited ${result.status}; heartbeat NOT sent (this is intentional).`,
  );
  process.exit(result.status ?? 1);
}

try {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const response = await fetch(url, { method, signal: controller.signal });
  clearTimeout(timer);
  if (!response.ok) {
    console.error(
      `[heartbeat] check passed but the heartbeat returned HTTP ${response.status}; investigate.`,
    );
    process.exit(2);
  }
  console.log("[heartbeat] check passed; heartbeat sent.");
  process.exit(0);
} catch (error) {
  // Never include the URL (it is a token) in the error.
  console.error(
    `[heartbeat] check passed but the heartbeat request failed: ${
      error?.name === "AbortError" ? "timeout" : "network error"
    }`,
  );
  process.exit(2);
}
