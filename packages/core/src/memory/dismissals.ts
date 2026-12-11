/**
 * Shared rules for resurfacing dismissals.
 *
 * Both clients store "not now" decisions on the device only, keyed by the
 * engine's hit id, and both must apply the same expiry so a dismissal cannot
 * silently suppress a memory forever. Keeping the rules here means web and
 * native cannot drift.
 *
 * Nothing in this module touches journal content: a dismissal key is a hit id
 * such as `on-this-day:2021-03-15`, and the value is the dismissal time.
 */

/** How long a dismissal hides an item before it may be offered again. */
export const MEMORY_DISMISSAL_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export type MemoryDismissalMap = Record<string, number>;

/**
 * Drops expired, future-dated, and malformed records. Accepts `unknown` so a
 * caller can pass a parsed JSON value straight from storage without trusting it.
 */
export function pruneMemoryDismissals(
  entries: unknown,
  now: number = Date.now(),
): MemoryDismissalMap {
  const out: MemoryDismissalMap = {};
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
    return out;
  }
  for (const [key, at] of Object.entries(entries as Record<string, unknown>)) {
    if (typeof at !== "number" || !Number.isFinite(at)) continue;
    if (now - at >= MEMORY_DISMISSAL_TTL_MS || at > now) continue;
    out[key] = at;
  }
  return out;
}

/** Parses a stored snapshot into the set of currently hidden hit ids. */
export function parseMemoryDismissals(
  raw: string | null | undefined,
  now: number = Date.now(),
): Set<string> {
  if (!raw) return new Set();
  try {
    return new Set(Object.keys(pruneMemoryDismissals(JSON.parse(raw), now)));
  } catch {
    return new Set();
  }
}

/**
 * Adds dismissals to a stored snapshot and returns the JSON to persist.
 * Expired records are pruned at the same time, so the snapshot stays small.
 */
export function addMemoryDismissals(
  raw: string | null | undefined,
  keys: readonly string[],
  now: number = Date.now(),
): string {
  let entries: MemoryDismissalMap = {};
  if (raw) {
    try {
      entries = pruneMemoryDismissals(JSON.parse(raw), now);
    } catch {
      entries = {};
    }
  }
  for (const key of keys) entries[key] = now;
  return JSON.stringify(entries);
}
