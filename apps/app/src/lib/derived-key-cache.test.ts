import { describe, expect, it, vi } from "vitest";

import { createDerivedKeyCache, passwordCacheTag } from "./derived-key-cache";

const SALT = "ab".repeat(16);

/**
 * Regression: "correct sanctuary password rejected after a wrong attempt"
 * (e598e4a). The derived-key cache used to key on `(iterations, salt)` only,
 * so the wrong attempt's key was returned for the correct password and the
 * unlock failed without a reload. These tests fail if the cache key loses its
 * password binding.
 */
describe("derived key cache (I7: wrong-then-right unlock)", () => {
  it("never reuses a key derived for a different password", async () => {
    const derive = vi.fn(async (password: string) => `key:${password}`);
    const cache = createDerivedKeyCache(derive);

    const wrong = await cache.keyFor("wrong-password", SALT, 600_000);
    const right = await cache.keyFor("correct-password", SALT, 600_000);

    expect(wrong).toBe("key:wrong-password");
    expect(right).toBe("key:correct-password");
    expect(right).not.toBe(wrong);
    expect(derive).toHaveBeenCalledTimes(2);
  });

  it("hits the cache for the same credentials", async () => {
    const derive = vi.fn(async (password: string) => `key:${password}`);
    const cache = createDerivedKeyCache(derive);

    const first = await cache.keyFor("quiet-river-stone", SALT, 600_000);
    const second = await cache.keyFor("quiet-river-stone", SALT, 600_000);

    expect(second).toBe(first);
    expect(derive).toHaveBeenCalledTimes(1);
    expect(cache.size).toBe(1);
  });

  it("evicts only the failed password, so the retry re-derives", async () => {
    const derive = vi.fn(async (password: string) => `key:${password}`);
    const cache = createDerivedKeyCache(derive);

    await cache.keyFor("wrong", SALT, 600_000);
    await cache.keyFor("right", SALT, 600_000);
    await cache.evict("wrong", SALT, 600_000);

    expect(cache.size).toBe(1);
    const right = await cache.keyFor("right", SALT, 600_000);
    expect(right).toBe("key:right");
    expect(derive).toHaveBeenCalledTimes(2);

    // The evicted password re-derives instead of resurfacing a stale key.
    await cache.keyFor("wrong", SALT, 600_000);
    expect(derive).toHaveBeenCalledTimes(3);
  });

  it("isolates the same password across salts and iterations", async () => {
    const derive = vi.fn(
      async (password: string, salt: string, iterations: number) =>
        `${password}|${salt}|${iterations}`,
    );
    const cache = createDerivedKeyCache(derive);

    const a = await cache.keyFor("p", SALT, 600_000);
    const b = await cache.keyFor("p", SALT, 100_000);
    const c = await cache.keyFor("p", "cd".repeat(16), 600_000);

    expect(new Set([a, b, c]).size).toBe(3);
    expect(derive).toHaveBeenCalledTimes(3);
  });

  it("distinguishes a large deterministic set of passwords", async () => {
    const derive = vi.fn(async (password: string) => password);
    const cache = createDerivedKeyCache(derive);

    // Deterministic LCG, no randomness: 256 distinct passwords never collide.
    const passwords: string[] = [];
    let state = 1;
    for (let i = 0; i < 256; i += 1) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      passwords.push(`pw-${state.toString(36)}`);
    }
    expect(new Set(passwords).size).toBe(256);

    for (const password of passwords) {
      expect(await cache.keyFor(password, SALT, 600_000)).toBe(password);
    }
    expect(cache.size).toBe(256);
    expect(derive).toHaveBeenCalledTimes(256);
  });

  it("never uses the plaintext password as the cache tag", async () => {
    const tag = await passwordCacheTag("quiet-river-stone");
    expect(tag).not.toContain("quiet");
    expect(tag).not.toBe("quiet-river-stone");
    expect(tag.length).toBeGreaterThanOrEqual(16);
    expect(await passwordCacheTag("quiet-river-stone")).toBe(tag);

    const other = await passwordCacheTag("quiet-river-stone!");
    expect(other).not.toBe(tag);
  });
});

/**
 * Mutation guard (controlled fault injection for e598e4a).
 *
 * A real revert cannot be isolated on this dirty tree, so this reproduces the
 * historical implementation inline — a cache keyed on `(iterations, salt)`
 * only — and proves the assertion above actually discriminates. If a future
 * change ever drops the password binding, the "never reuses a key" test goes
 * red for exactly this reason.
 */
describe("mutation guard: the pre-fix cache key", () => {
  function createRegressedCache<TKey>(
    derive: (password: string) => Promise<TKey>,
  ) {
    const cache = new Map<string, TKey>();
    return async function keyFor(
      password: string,
      saltHex: string,
      iterations: number,
    ) {
      const key = `${iterations}:${saltHex}`; // password deliberately omitted
      const cached = cache.get(key);
      if (cached !== undefined) return cached;
      const derived = await derive(password);
      cache.set(key, derived);
      return derived;
    };
  }

  it("returns the wrong key for a correct password after a failed attempt", async () => {
    const regressed = createRegressedCache(
      async (password) => `key:${password}`,
    );
    const wrong = await regressed("wrong-password", SALT, 600_000);
    const right = await regressed("correct-password", SALT, 600_000);

    // The historical bug: the correct password receives the wrong attempt's key.
    expect(right).toBe(wrong);
    expect(right).not.toBe("key:correct-password");

    // The shipped cache does not collapse the two, so the regression test
    // above is not vacuous.
    const fixed = createDerivedKeyCache(
      async (password: string) => `key:${password}`,
    );
    const fixedWrong = await fixed.keyFor("wrong-password", SALT, 600_000);
    const fixedRight = await fixed.keyFor("correct-password", SALT, 600_000);
    expect(fixedRight).not.toBe(fixedWrong);
    expect(fixedRight).toBe("key:correct-password");
  });
});
