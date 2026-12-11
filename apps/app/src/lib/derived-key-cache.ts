/**
 * Memory-only cache of password-derived wrapper keys.
 *
 * The wrapper key only unwraps the master key; it never decrypts journal
 * content. Caching it (never persisting it) makes a re-unlock after an
 * auto-lock within the same tab instant, because PBKDF2 no longer re-runs.
 * The map is cleared on reload by design.
 *
 * The cache key MUST be password-bound. A historical bug keyed it on
 * `(iterations, salt)` alone, so a wrong first attempt cached a wrong key and
 * the correct password was then rejected without a reload. The one-way password
 * tag below keeps the plaintext secret out of a long-lived Map key while still
 * distinguishing attempts, without changing the KDF or the derived key.
 *
 * Extracted from the React provider so the invariant is testable directly:
 * same credentials hit, different passwords never collide.
 */

export interface DerivedKeyCache<TKey> {
  /** Returns the cached key for these credentials, deriving it once. */
  keyFor(password: string, saltHex: string, iterations: number): Promise<TKey>;
  /** Forgets a failed attempt so a retry never reuses its key. */
  evict(password: string, saltHex: string, iterations: number): Promise<void>;
  /** Drops every cached key (sign-out, account switch). */
  clear(): void;
  /** Number of cached entries (diagnostics/tests). */
  readonly size: number;
}

export function createDerivedKeyCache<TKey>(
  derive: (
    password: string,
    saltHex: string,
    iterations: number,
  ) => Promise<TKey>,
): DerivedKeyCache<TKey> {
  const cache = new Map<string, TKey>();

  async function cacheKey(
    password: string,
    saltHex: string,
    iterations: number,
  ): Promise<string> {
    return `${iterations}:${saltHex}:${await passwordCacheTag(password)}`;
  }

  return {
    async keyFor(password, saltHex, iterations) {
      const key = await cacheKey(password, saltHex, iterations);
      const cached = cache.get(key);
      if (cached !== undefined) return cached;
      const derived = await derive(password, saltHex, iterations);
      cache.set(key, derived);
      return derived;
    },
    async evict(password, saltHex, iterations) {
      cache.delete(await cacheKey(password, saltHex, iterations));
    },
    clear() {
      cache.clear();
    },
    get size() {
      return cache.size;
    },
  };
}

/**
 * A one-way tag for a password. SHA-256 where WebCrypto is available; two
 * independent 32-bit FNV-style hashes in older WebViews. Never the raw secret.
 */
export async function passwordCacheTag(password: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const digest = await subtle.digest(
      "SHA-256",
      new TextEncoder().encode(password),
    );
    return Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < password.length; i += 1) {
    const code = password.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + 0x9e37), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16)}${h2.toString(16)}`;
}
