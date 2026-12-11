/**
 * Isolated Playwright web server.
 *
 * Boots a throwaway MongoDB container and a `next dev` server on port 3100
 * with a fully synthetic environment. It HARD-REFUSES a non-local Mongo URI,
 * so an E2E run can never read or write production data even if `.env.local`
 * (which points at Atlas) is present. `@next/env` does not override
 * pre-existing `process.env` values, so the values set here win.
 *
 * Started by playwright.config.ts `webServer.command`; killed by Playwright on
 * teardown, which stops the container via the signal handlers below.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
// The workspace-local Next CLI. Resolve it explicitly so E2E never depends on a
// globally installed `next` shim from PATH being the same version the workspace
// (and its build) uses.
const nextBin = join(scriptDir, "..", "node_modules", "next", "dist", "bin", "next");

const PORT = process.env.E2E_PORT || "3100";
const MONGO_HOST = "127.0.0.1";
const MONGO_PORT = process.env.E2E_MONGO_PORT || "27018";
const MONGO_URI =
  process.env.E2E_MONGODB_URI ||
  `mongodb://${MONGO_HOST}:${MONGO_PORT}/?replicaSet=rs0`;
const CONTAINER = "withink-e2e-mongo";
const DB_NAME = "withink_dev"; // IS_PROD=false derives this name.

function fail(message) {
  console.error(`\n[e2e-server] ${message}\n`);
  // Surface the reason as a check-run annotation. The job log itself is not
  // readable without repository admin rights, so a bare exit code is useless
  // for diagnosing a CI-only failure.
  console.log(
    `::error::${String(message)
      .replace(/%/g, "%25")
      .replace(/\r/g, "%0D")
      .replace(/\n/g, "%0A")
      .slice(0, 1000)}`,
  );
  process.exit(1);
}

// --- Hard safety guard: local Mongo only ---------------------------------
// The host must end after the optional port; `localhost.evil.com` must not
// prefix-match a local target.
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(?:\/|$|\?)/.test(MONGO_URI)) {
  fail(
    `Refusing to start: E2E MONGODB_URI must be a local mongodb:// URI, got ${MONGO_URI.replace(/\/\/[^@]*@/, "//***@")}`,
  );
}

function docker(args, opts = {}) {
  const res = spawnSync("docker", args, {
    stdio: opts.inherit ? "inherit" : "pipe",
    encoding: "utf8",
  });
  if (res.error) fail(`Docker is not available: ${res.error.message}`);
  return res;
}

async function waitForPort(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const open = await new Promise((resolve) => {
      const socket = net.createConnection({
        host: MONGO_HOST,
        port: Number(port),
      });
      socket.setTimeout(1000);
      socket.once("connect", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => resolve(false));
      socket.once("timeout", () => {
        socket.destroy();
        resolve(false);
      });
    });
    if (open) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  fail(`Timed out waiting for MongoDB on ${MONGO_HOST}:${port}`);
}

async function startMongo() {
  console.log("[e2e-server] starting isolated MongoDB replica set…");
  docker(["rm", "-f", CONTAINER]);
  // Single-node replica set: Better Auth uses multi-document transactions,
  // which standalone mongod does not support. Same port inside the container
  // as on the host so the replica-set member address stays consistent.
  const run = docker([
    "run",
    "-d",
    "--name",
    CONTAINER,
    "-p",
    `${MONGO_PORT}:${MONGO_PORT}`,
    "mongo:7",
    "--replSet",
    "rs0",
    "--bind_ip_all",
    "--port",
    MONGO_PORT,
  ]);
  if (run.status !== 0) {
    const logs = docker(["logs", CONTAINER]);
    const ps = docker(["ps", "-a"]);
    fail(
      [
        "Could not start MongoDB container:",
        run.stderr,
        "docker logs:",
        logs.stdout || logs.stderr,
        "docker ps:",
        ps.stdout,
      ].join("\n"),
    );
  }
  await waitForPort(MONGO_PORT, 120_000);

  // Initiate the replica set (idempotent: ignore "already initialized").
  docker([
    "exec",
    CONTAINER,
    "mongosh",
    "--quiet",
    "--port",
    MONGO_PORT,
    "--eval",
    `try { rs.initiate({_id:"rs0",members:[{_id:0,host:"${MONGO_HOST}:${MONGO_PORT}"}]}) } catch (e) {}`,
  ]);

  // Wait until this node is the writable primary before any app connection.
  const { MongoClient } = await import("mongodb");
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const client = new MongoClient(MONGO_URI, {
      serverSelectionTimeoutMS: 2000,
    });
    try {
      await client.connect();
      const hello = await client.db("admin").command({ hello: 1 });
      if (hello.isWritablePrimary) return;
    } catch {
      /* not ready yet */
    } finally {
      await client.close().catch(() => {});
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  fail("MongoDB replica set did not elect a primary in time");
}

async function resetDatabase() {
  const { MongoClient } = await import("mongodb");
  const client = new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    await client.db(DB_NAME).dropDatabase();
    console.log(`[e2e-server] dropped ${DB_NAME} for a clean run.`);
  } finally {
    await client.close();
  }
}

function stopMongo() {
  docker(["rm", "-f", CONTAINER]);
}

// Production build + `next start` is the default: dev-mode Next 16 has
// intermittent client-reference-manifest / router-initialization bugs under
// E2E load. Set E2E_DEV=1 for a quicker, less stable dev loop.
const PROD = process.env.E2E_DEV !== "1";

const env = {
  ...process.env,
  NODE_ENV: PROD ? "production" : "development",
  NEXT_TELEMETRY_DISABLED: "1",
  IS_PROD: "false",
  MONGODB_URI: MONGO_URI,
  BETTER_AUTH_URL: `http://localhost:${PORT}`,
  BETTER_AUTH_SECRET:
    process.env.BETTER_AUTH_SECRET ||
    "e2e-only-secret-value-at-least-32-characters",
  ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || "0".repeat(64),
  GOOGLE_CLIENT_ID: "e2e-google-client-id",
  GOOGLE_CLIENT_SECRET: "e2e-google-client-secret",
  R2_ACCOUNT_ID: "e2e-account",
  R2_ACCESS_KEY_ID: "e2e-access-key",
  R2_SECRET_ACCESS_KEY: "e2e-secret-key",
  R2_BUCKET_NAME: "e2e-bucket",
  R2_PUBLIC_URL: `http://localhost:${PORT}/r2`,
  RESEND_API_KEY: "re_e2e_dummy_key",
  EMAIL_FROM: "withink <noreply@example.com>",
  CONTACT_EMAIL: "team@example.com",
  // Keep the session on the DB path so cookie-cache staleness can't mask bugs.
  NEXT_TEST_DISABLE_SESSION_CACHE: "1",
  // Many synthetic accounts are created per run; disable only Better Auth's
  // endpoint limiter. Application recovery/password limiters stay active.
  NEXT_TEST_DISABLE_AUTH_RATE_LIMIT: "1",
  // Suppress outbound email so signup doesn't block on a synthetic Resend key.
  NEXT_TEST_DISABLE_EMAIL: "1",
  // Never contact a real Upstash instance during E2E.
  NEXT_TEST_DISABLE_REDIS: "1",
  // Never talk to monitoring / billing / push in E2E.
  NEXT_PUBLIC_SENTRY_DSN: "",
  SENTRY_DSN: "",
  // Never attempt a Sentry source-map upload during the E2E build.
  SENTRY_AUTH_TOKEN: "",
  SENTRY_ORG: "",
  SENTRY_PROJECT: "",
  // Dodo product ids are optional but reject empty strings, and we must override
  // any real ids from `.env.local`. Dummies keep billing on the Free tier.
  DODO_API_KEY: "e2e-test-only-dodo-key",
  DODO_WEBHOOK_SECRET: "e2e-dodo-webhook-secret",
  DODO_PRODUCT_PLUS_MONTHLY: "e2e-product-plus-monthly",
  DODO_PRODUCT_PLUS_YEARLY: "e2e-product-plus-yearly",
  DODO_PRODUCT_PRO_MONTHLY: "e2e-product-pro-monthly",
  DODO_PRODUCT_PRO_YEARLY: "e2e-product-pro-yearly",
  CRON_ENABLED: "false",
};

let server;
try {
  await startMongo();
  await resetDatabase();
} catch (err) {
  fail(err?.stack || String(err));
}

if (PROD) {
  // Reuse a prior build when the app code has not changed (test-only edits),
  // so the E2E loop stays fast. A full run rebuilds.
  const reuse =
    process.env.E2E_REUSE_BUILD === "1" &&
    fs.existsSync(".next/BUILD_ID");
  if (reuse) {
    console.log("[e2e-server] reusing existing production build…");
  } else {
    console.log(
      "[e2e-server] building production bundle (this takes a few minutes)…",
    );
    const build = spawnSync(
      process.execPath,
      [join(scriptDir, "build.mjs")],
      {
        env,
        stdio: "inherit",
      },
    );
    if (build.status !== 0) fail("Production build failed");
  }
} else {
  // A dev server killed mid-compile leaves `.next` with half-written client
  // reference manifests ("manifest does not exist" invariant errors).
  try {
    fs.rmSync(".next", { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}

server = spawn(
  process.execPath,
  [
    nextBin,
    ...(PROD
      ? ["start", "-p", PORT]
      : ["dev", "--webpack", "--port", PORT]),
  ],
  { env, stdio: "inherit" },
);

let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  try {
    server?.kill("SIGTERM");
  } catch {
    /* ignore */
  }
  stopMongo();
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
process.on("exit", () => {
  if (!stopping) stopMongo();
});

server.on("exit", (code) => shutdown(code ?? 0));
