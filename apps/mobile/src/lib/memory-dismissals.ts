import type { LocalStore } from "@withink/core";
import {
  addMemoryDismissals,
  parseMemoryDismissals,
} from "@withink/core/memory";

/**
 * Device-local dismissals for resurfaced memories.
 *
 * Callers: `screens/memory.tsx`. No existing mobile module stores dismissals
 * (`lib/memory-store.ts` is an unrelated in-memory `LocalStore` fallback).
 *
 * Schema: the `LocalStore` metadata bucket under `memory_dismissals`, holding
 * `{ [hitId]: epochMs }`. Expiry/parsing rules come from
 * `@withink/core/memory/dismissals`; the value never contains journal text.
 *
 * Mandate, verbatim: "Respect user dismissal and preferences." "Do not
 * duplicate ... logic in the mobile application."
 */

export const MOBILE_DISMISSALS_KEY = "memory_dismissals";

type MetadataStore = Pick<LocalStore, "getMetadata" | "putMetadata">;

export async function readMobileDismissals(
  store: MetadataStore,
  now: number = Date.now(),
): Promise<Set<string>> {
  try {
    return parseMemoryDismissals(
      await store.getMetadata(MOBILE_DISMISSALS_KEY),
      now,
    );
  } catch {
    return new Set();
  }
}

export async function dismissMobileMemories(
  store: MetadataStore,
  keys: readonly string[],
  now: number = Date.now(),
): Promise<void> {
  if (keys.length === 0) return;
  try {
    const raw = await store.getMetadata(MOBILE_DISMISSALS_KEY);
    await store.putMetadata(
      MOBILE_DISMISSALS_KEY,
      addMemoryDismissals(raw, keys, now),
    );
  } catch {
    // A failed preference write only costs a repeated suggestion.
  }
}
