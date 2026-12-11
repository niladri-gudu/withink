/**
 * Dismissals for resurfaced memories.
 *
 * Callers: `features/memory/components/memory-view.tsx` and
 * `memory-panels.tsx` (read/subscribe/dismiss); `memory-dismissals.test.ts`
 * exercises the pure helpers. No existing module stores per-account
 * dismissals (verified: no `withink:memory` keys or `features/memory` dir).
 *
 * Data: localStorage key `withink:memory:dismissed:<userId>` holding a JSON
 * object of `{ [hitId]: epochMs }`; same-tab change event
 * `withink:memory:dismissed:changed`. Device-local only, never synced.
 *
 * Per the mandate: "Respect user dismissal and preferences. Avoid repeatedly
 * displaying the same material" and "Do not create engagement loops".
 *
 * Resurfacing is only respectful if "not now" means "not now": a dismissed
 * item stays gone for this account on this device. Storage is device-local
 * (never synced, never sent to a server) and keyed by the account id so two
 * accounts in the same browser cannot hide each other's history.
 *
 * Entries expire after {@link DISMISSAL_TTL_MS}; without an expiry the list
 * would grow forever and old dismissals would silently suppress a memory that
 * the user never actually rejected.
 */

import {
  addMemoryDismissals,
  parseMemoryDismissals,
  pruneMemoryDismissals,
  type MemoryDismissalMap,
} from "@withink/core/memory";

const KEY_PREFIX = "withink:memory:dismissed:";
const CHANGE_EVENT = "withink:memory:dismissed:changed";

type DismissalMap = MemoryDismissalMap;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // Storage can be blocked entirely (privacy modes, embedded webviews).
    return null;
  }
}

function keyFor(userId: string): string {
  return `${KEY_PREFIX}${userId}`;
}

// The expiry and parsing rules are shared with the native client; this module
// owns only the browser storage snapshot and its change notification.
export function pruneDismissals(
  entries: DismissalMap,
  now: number = Date.now(),
): DismissalMap {
  return pruneMemoryDismissals(entries, now);
}

/** Parses a stored snapshot. Returns an empty set for anything unreadable. */
export function parseDismissals(
  raw: string | null | undefined,
  now: number = Date.now(),
): Set<string> {
  return parseMemoryDismissals(raw, now);
}

/** The raw snapshot, suitable for `useSyncExternalStore`. */
export function readDismissalsRaw(userId: string): string {
  try {
    return storage()?.getItem(keyFor(userId)) ?? "";
  } catch {
    return "";
  }
}

/** Hides these resurfaced items until the TTL expires. */
export function dismissMemories(
  userId: string,
  keys: readonly string[],
  now: number = Date.now(),
): void {
  const store = storage();
  if (!store || keys.length === 0) return;
  try {
    store.setItem(
      keyFor(userId),
      addMemoryDismissals(store.getItem(keyFor(userId)), keys, now),
    );
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // A full or blocked store means the dismissal is session-only.
  }
}

/** Subscribes to dismissal changes made in this tab and in other tabs. */
export function subscribeToDismissals(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent): void => {
    if (event.key === null || event.key.startsWith(KEY_PREFIX)) listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, listener);
  };
}
