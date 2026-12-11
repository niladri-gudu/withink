import type { MemoryDocument } from "@withink/core/memory";

/**
 * A dependency-free seam between the journal write path and the Memory
 * Instrument. The cache service must not import the search service (that
 * would create a cycle), so the instrument registers itself here and the
 * write path announces saves and deletions without knowing who listens.
 *
 * Everything is best-effort: the index is derived data, and a missed
 * notification is repaired by the staleness check on the next load.
 */
export interface MemoryIndexListener {
  recordSave(doc: MemoryDocument): void;
  recordDelete(date: string): void;
  flush?(): Promise<void>;
}

let active: MemoryIndexListener | null = null;

/** Register the instrument for the current unlock (or clear on lock). */
export function setActiveMemoryIndex(
  listener: MemoryIndexListener | null,
): void {
  active = listener;
}

export function notifyEntrySaved(doc: MemoryDocument): void {
  try {
    active?.recordSave(doc);
  } catch {
    // Derived data: never let the index break a journal save.
  }
}

export function notifyEntryDeleted(date: string): void {
  try {
    active?.recordDelete(date);
  } catch {
    // Derived data: never let the index break a delete.
  }
}

type ReleaseListener = () => void;
const releaseListeners = new Set<ReleaseListener>();

/**
 * Registers a cleanup hook for lock/sign-out/account-switch. The provider can
 * call {@link releaseMemoryIndex} without importing the search service (and
 * its engine chunk), so the decrypted corpus and master-key-bound instrument
 * are dropped the moment the diary locks.
 */
export function onMemoryIndexRelease(listener: ReleaseListener): () => void {
  releaseListeners.add(listener);
  return () => {
    releaseListeners.delete(listener);
  };
}

export function releaseMemoryIndex(): void {
  for (const listener of releaseListeners) {
    try {
      listener();
    } catch {
      // Never let derived-data cleanup break a lock/sign-out.
    }
  }
}
