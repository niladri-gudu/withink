import "server-only";

import { env } from "@/config/env";
import { redis } from "@/lib/redis";
import { listAllObjects } from "@/lib/r2-list";
import { logger } from "@/server/logger";

/**
 * Server-side storage-quota reservation.
 *
 * Uploads are presigned and streamed straight to R2, so the quota check must
 * happen before the URL is issued. Two guarantees matter:
 *
 *  1. The check and the charge are atomic. A plain read-then-write lets
 *     concurrent presigns all observe the same "used" value and each pass,
 *     multiplying a user's storage by the number of parallel requests.
 *  2. A failed quota backend fails *closed*. If we cannot prove the user is
 *     under quota we do not authorize the write.
 *
 * The counter lives in Redis as `media:used:{userId}`. When the key is absent
 * (first upload, or after the short TTL expires) it is seeded from the
 * authoritative R2 listing, so completed uploads are always accounted for.
 */

const USED_CACHE_TTL_SECONDS = 300;
const REDIS_TIMEOUT_MS = 2_000;

/** Thrown when the quota backend cannot be consulted; callers must fail closed. */
export class QuotaBackendUnavailableError extends Error {
  constructor(cause?: unknown) {
    super("Storage quota backend is unavailable.");
    this.name = "QuotaBackendUnavailableError";
    this.cause = cause;
  }
}

export type QuotaReservation =
  | { success: true; usedBytes: number; limitBytes: number }
  | { success: false; usedBytes: number; limitBytes: number };

/**
 * Every namespace an authenticated user can write to. Kept here so the quota
 * and the upload route cannot drift apart.
 */
export function userStoragePrefixes(userId: string): string[] {
  const envPrefix = env.IS_PROD ? "" : "dev-";
  return [
    `${envPrefix}journal/${userId}/`,
    `${envPrefix}avatars/${userId}/`,
    `${envPrefix}system/${userId}/`,
  ];
}

function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Redis ${label} timed out`)),
      REDIS_TIMEOUT_MS,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Authoritative usage straight from object storage. Used to seed the counter
 * when Redis has no value; a failure here propagates (fail closed).
 */
export async function getStorageUsageBytes(userId: string): Promise<number> {
  const objects = (
    await Promise.all(
      userStoragePrefixes(userId).map((prefix) =>
        listAllObjects(env.R2_BUCKET_NAME, prefix),
      ),
    )
  ).flat();
  return objects.reduce((total, object) => total + object.size, 0);
}

/**
 * Atomically reserves `size` bytes against `limit`, seeding the counter from
 * R2 the first time it is needed. Returns the new (reserved-inclusive) usage.
 *
 * The Lua script keeps the read-check-increment atomic inside Redis, which is
 * what prevents concurrent presigns from bypassing the quota.
 */
const RESERVE_SCRIPT = `
local key = KEYS[1]
local size = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local baseline = tonumber(ARGV[3])
local ttl = tonumber(ARGV[4])

if redis.call('EXISTS', key) == 0 then
  redis.call('SET', key, baseline)
end

local used = tonumber(redis.call('GET', key))
if used + size > limit then
  return -1
end

used = tonumber(redis.call('INCRBY', key, size))
redis.call('EXPIRE', key, ttl)
return used
`;

export async function reserveStorageBytes(
  userId: string,
  size: number,
  limitBytes: number,
): Promise<QuotaReservation> {
  if (!redis) {
    throw new QuotaBackendUnavailableError(new Error("Redis is not configured"));
  }

  const key = `media:used:${userId}`;

  // A miss means we must seed from the real bucket. Any Redis error while
  // reading is treated as unavailable rather than as a miss, so an outage
  // cannot silently reset the counter to zero.
  let baseline: number;
  try {
    const current = await withTimeout(redis.get<number>(key), `get ${key}`);
    baseline =
      typeof current === "number" && Number.isFinite(current)
        ? current
        : await getStorageUsageBytes(userId);
  } catch (error) {
    throw new QuotaBackendUnavailableError(error);
  }

  try {
    const result = await withTimeout(
      redis.eval(
        RESERVE_SCRIPT,
        [key],
        [
          String(size),
          String(limitBytes),
          String(baseline),
          String(USED_CACHE_TTL_SECONDS),
        ],
      ),
      `reserve ${key}`,
    );

    if (typeof result !== "number") {
      throw new Error("Reservation script returned an unexpected value");
    }

    if (result < 0) {
      // The script leaves the counter untouched on rejection.
      return { success: false, usedBytes: baseline, limitBytes };
    }

    return { success: true, usedBytes: result, limitBytes };
  } catch (error) {
    logger.error("Storage quota reservation failed", error as Error, { userId });
    throw new QuotaBackendUnavailableError(error);
  }
}

/**
 * Releases a reservation that could not be turned into a presigned URL.
 * Best-effort: a failure only means the short TTL will reconcile the counter.
 */
export async function releaseStorageBytes(
  userId: string,
  size: number,
): Promise<void> {
  if (!redis) return;

  const key = `media:used:${userId}`;
  try {
    await withTimeout(
      redis.eval(
        `
local key = KEYS[1]
local size = tonumber(ARGV[1])
local used = tonumber(redis.call('GET', key) or '0')
if used >= size then
  redis.call('DECRBY', key, size)
end
return 1
`,
        [key],
        [String(size)],
      ),
      `release ${key}`,
    );
  } catch (error) {
    logger.warn("Could not release storage reservation", { userId }, error as Error);
  }
}
