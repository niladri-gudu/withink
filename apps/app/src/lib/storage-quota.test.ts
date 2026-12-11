import { beforeEach, describe, expect, it, vi } from "vitest";

// An in-memory Redis double. `eval` reproduces the reservation script's
// read-check-increment semantics synchronously, so `Promise.all` callers
// contend exactly as they do against a real single-threaded Redis.
const h = vi.hoisted(() => {
  const store = new Map<string, number>();
  let unavailable = false;

  const redis = {
    get: vi.fn(async (key: string) => {
      if (unavailable) throw new Error("redis down");
      return store.has(key) ? store.get(key)! : null;
    }),
    eval: vi.fn(async (script: string, keys: string[], args: string[]) => {
      if (unavailable) throw new Error("redis down");
      const key = keys[0]!;

      // Release script: subtract without going below zero.
      if (script.includes("DECRBY")) {
        const size = Number(args[0]);
        const used = store.get(key) ?? 0;
        if (used >= size) store.set(key, used - size);
        return 1;
      }

      // Reserve script: seed, check, then increment.
      const size = Number(args[0]);
      const limit = Number(args[1]);
      const baseline = Number(args[2]);
      if (!store.has(key)) store.set(key, baseline);
      const used = store.get(key)!;
      if (used + size > limit) return -1;
      const next = used + size;
      store.set(key, next);
      return next;
    }),
  };

  return {
    store,
    redis,
    setUnavailable: (value: boolean) => {
      unavailable = value;
    },
  };
});

vi.mock("@/lib/redis", () => ({ redis: h.redis }));
vi.mock("@/lib/r2-list", () => ({ listAllObjects: vi.fn() }));
vi.mock("@/config/env", () => ({
  env: { IS_PROD: false, R2_BUCKET_NAME: "test-bucket" },
}));
vi.mock("@/server/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn() },
}));

import { listAllObjects } from "@/lib/r2-list";

import {
  QuotaBackendUnavailableError,
  releaseStorageBytes,
  reserveStorageBytes,
} from "./storage-quota";

const MB = 1024 * 1024;
const LIMIT = 100 * MB;

describe("storage quota reservation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.store.clear();
    h.setUnavailable(false);
    // 60MB already stored for the user, discovered from the bucket listing.
    // Only the journal prefix holds objects; the other prefixes are empty.
    vi.mocked(listAllObjects).mockImplementation(
      async (_bucket: string, prefix: string) =>
        (prefix.includes("journal/") ? [{ size: 60 * MB }] : []) as never,
    );
  });

  it("seeds the counter from object storage when Redis has no value", async () => {
    const result = await reserveStorageBytes("user-1", 10 * MB, LIMIT);

    expect(result).toEqual({
      success: true,
      usedBytes: 70 * MB,
      limitBytes: LIMIT,
    });
    expect(h.store.get("media:used:user-1")).toBe(70 * MB);
  });

  it("rejects a reservation that would cross the limit without charging it", async () => {
    h.store.set("media:used:user-1", 95 * MB);

    const result = await reserveStorageBytes("user-1", 10 * MB, LIMIT);

    expect(result).toEqual({
      success: false,
      usedBytes: 95 * MB,
      limitBytes: LIMIT,
    });
    expect(h.store.get("media:used:user-1")).toBe(95 * MB);
  });

  it("serializes concurrent reservations so only what fits is allowed", async () => {
    // 60MB used, 20MB each, 100MB limit → exactly two can be admitted.
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        reserveStorageBytes("user-1", 20 * MB, LIMIT),
      ),
    );

    expect(results.filter((r) => r.success)).toHaveLength(2);
    expect(h.store.get("media:used:user-1")).toBe(100 * MB);
  });

  it("never decrements below zero when a reservation is released twice", async () => {
    h.store.set("media:used:user-1", 5 * MB);

    // The release guard only subtracts the reservation when it is still present.
    await releaseStorageBytes("user-1", 10 * MB);
    expect(h.store.get("media:used:user-1")).toBe(5 * MB);

    await releaseStorageBytes("user-1", 5 * MB);
    expect(h.store.get("media:used:user-1")).toBe(0);
  });

  it("fails closed when Redis cannot be read", async () => {
    h.setUnavailable(true);

    await expect(
      reserveStorageBytes("user-1", 10 * MB, LIMIT),
    ).rejects.toBeInstanceOf(QuotaBackendUnavailableError);
  });

  it("fails closed when the reservation script cannot run", async () => {
    h.redis.eval.mockRejectedValueOnce(new Error("redis down"));

    await expect(
      reserveStorageBytes("user-1", 10 * MB, LIMIT),
    ).rejects.toBeInstanceOf(QuotaBackendUnavailableError);
  });
});
