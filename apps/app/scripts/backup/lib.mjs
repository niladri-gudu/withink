/**
 * Shared helpers for the Phase 4C backup / disaster-recovery tooling.
 *
 * Everything here is deliberately dependency-light and side-effect free on
 * import so the same module can back the operational CLIs and the isolated
 * verification drills. It never reads a secret from disk; credentials come only
 * from the process environment supplied by the operator.
 *
 * Safety posture:
 *   - Mongo targets must be localhost unless DR_ALLOW_REMOTE=1 is set AND the
 *     caller passed an explicit --allow-remote flag.
 *   - Object-storage targets must be a local endpoint (MinIO in drills) unless
 *     the same explicit override is given for a real R2 endpoint.
 *   - No function here ever prints or returns a connection string with
 *     credentials attached.
 */

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import net from "node:net";

const LOCAL_MONGO_RE =
  /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(?:\/|$|\?)/;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

/** Refuse anything that is not a clearly local mongodb:// target. */
export function assertLocalMongoUri(uri, { allowRemote = false } = {}) {
  if (typeof uri !== "string" || uri.length === 0) {
    throw new Error("A MongoDB URI is required");
  }
  // mongodb+srv and Atlas hosts are never local.
  if (LOCAL_MONGO_RE.test(uri)) return;
  if (allowRemote && process.env.DR_ALLOW_REMOTE === "1") return;
  throw new Error(
    "Refusing a non-local MongoDB target. Set DR_ALLOW_REMOTE=1 and pass " +
      "--allow-remote to override for an authorized staging/production run.",
  );
}

/** Strip credentials before a URI is ever logged. */
export function redactUri(uri) {
  return String(uri).replace(/\/\/[^@/]*@/, "//***@");
}

/** Only simple database names may be interpolated into commands. */
export function assertSafeDbName(name) {
  if (!/^[a-z0-9_]+$/i.test(String(name))) {
    throw new Error(`Unsafe database name: ${name}`);
  }
  return name;
}

export function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

export function hex(bytes) {
  return Buffer.from(
    Array.from({ length: bytes }, () => Math.floor(Math.random() * 256)),
  ).toString("hex");
}

export function base32(bytes) {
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

/** Run a command and fail loudly with stderr on a non-zero exit. */
export function run(command, args, { inherit = false } = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    stdio: inherit ? "inherit" : "pipe",
  });
  if (result.error) {
    throw new Error(`${command} is not available: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed:\n${result.stderr || result.stdout}`,
    );
  }
  return result.stdout;
}

export function docker(args, opts) {
  return run("docker", args, opts);
}

export function waitForPort(host, port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.createConnection({ host, port: Number(port) });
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
        reject(new Error(`Timed out waiting for ${host}:${port}`));
        return;
      }
      setTimeout(attempt, 400);
    };
    attempt();
  });
}

/**
 * Parse an R2 object key into its ownership parts.
 *
 * Canonical shape (see `src/lib/media-url.ts` and `api/media/upload/route.ts`):
 *   [dev-]{journal|avatars|system}/<userId>/<...path...>
 */
export function parseObjectKey(key) {
  if (typeof key !== "string") return null;
  const match = /^(dev-)?(journal|avatars|system)\/([^/]+)\/(.+)$/.exec(key);
  if (!match) return null;
  return {
    envPrefix: match[1] ? "dev-" : "",
    category: match[2],
    userId: match[3],
    rest: match[4],
  };
}

/** True when an object key belongs to a user's namespace. */
export function objectOwnedBy(key, userId, envPrefix) {
  return ["journal", "avatars", "system"].some((category) =>
    key.startsWith(`${envPrefix}${category}/${userId}/`),
  );
}

/**
 * Mirror of `keyFromMediaUrl` for CLI use. Resolves both the authenticated
 * proxy path and the legacy public URL, returning the object key or null.
 */
export function keyFromMediaUrl(url, { publicBase }) {
  if (typeof url !== "string") return null;
  const clean = url.split(/[?#]/)[0] ?? "";
  const marker = "/api/media/";
  const index = clean.indexOf(marker);
  if (index !== -1) {
    const encoded = clean.slice(index + marker.length);
    try {
      return encoded
        .split("/")
        .map((segment) => decodeURIComponent(segment))
        .join("/");
    } catch {
      return null;
    }
  }
  const base = `${publicBase.replace(/\/$/, "")}/`;
  if (clean.startsWith(base)) {
    try {
      return decodeURIComponent(clean.slice(base.length));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Build an S3 client for either Cloudflare R2 (default) or a local MinIO
 * endpoint. Drill code passes `endpoint` explicitly; operational code reads
 * R2_ACCOUNT_ID from the environment.
 */
export async function createS3Client({
  endpoint,
  region = "auto",
  forcePathStyle = false,
  accessKeyId,
  secretAccessKey,
}) {
  const { S3Client } = await import("@aws-sdk/client-s3");
  if (!endpoint) throw new Error("An S3 endpoint is required");
  if (!accessKeyId || !secretAccessKey) {
    throw new Error("S3 credentials are required");
  }
  return new S3Client({
    region,
    endpoint,
    forcePathStyle,
    credentials: { accessKeyId, secretAccessKey },
  });
}

/** True when a URL points at a local host (MinIO in drills). */
export function isLocalEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return LOCAL_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/** List every object under a prefix, following 1,000-key pagination. */
export async function listAllObjects(client, bucket, prefix = "") {
  const { ListObjectsV2Command } = await import("@aws-sdk/client-s3");
  const objects = [];
  let continuationToken;
  do {
    const response = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      }),
    );
    for (const object of response.Contents || []) {
      objects.push({
        key: object.Key,
        size: object.Size ?? 0,
        etag: object.ETag,
        lastModified: object.LastModified,
      });
    }
    continuationToken = response.IsTruncated
      ? response.NextContinuationToken
      : undefined;
  } while (continuationToken);
  return objects;
}

/** Small result recorder shared by the drills. */
export function createRecorder(label = "check") {
  const results = [];
  return {
    results,
    record(name, ok, detail = "") {
      results.push({ name, ok, detail });
      console.log(
        `${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`,
      );
      return ok;
    },
    finish() {
      const failed = results.filter((result) => !result.ok);
      console.log(
        `\n[${label}] ${results.length - failed.length}/${results.length} checks passed`,
      );
      return failed.length === 0;
    },
  };
}
