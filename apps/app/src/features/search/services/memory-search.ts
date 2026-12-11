import {
  MemoryInstrument,
  type MemoryDocument,
  type MemoryIndexStore,
} from "@withink/core/memory";
import type { CachedEntryMetadata } from "@withink/core/timeline";

import { webCryptoProvider } from "@/lib/crypto-client";
import { diaryCacheDB } from "@/lib/diary-cache-db";
import {
  onMemoryIndexRelease,
  setActiveMemoryIndex,
} from "@/lib/memory-index-bus";
import { diaryCacheService } from "@/features/journal/services/diary-cache-service";

import type { EntrySearchResult } from "../lib/search-results";

/**
 * Web adapter for the Memory Instrument.
 *
 * - The encrypted blob lives in the same account-scoped IndexedDB as the rest
 *   of the cache (`memory_index`).
 * - The corpus is the already-decrypted local timeline; nothing new leaves the
 *   device and no plaintext is persisted.
 * - The instrument is created per unlock key and registered on the write-path
 *   bus, so saves and deletes update it incrementally.
 */

const store: MemoryIndexStore = {
  read: () => diaryCacheDB.getMemoryIndex(),
  write: (value) => diaryCacheDB.putMemoryIndex(value),
  clear: () => diaryCacheDB.deleteMemoryIndex(),
};

function toDocument(entry: CachedEntryMetadata): MemoryDocument {
  return {
    date: entry.date,
    title: entry.title ?? "",
    contentText: entry.contentText ?? "",
    mood: entry.mood ?? null,
    notebookId: entry.notebookId ?? null,
    wordCount: entry.wordCount ?? 0,
    // Carries the content version into the index fingerprint, so a same-date
    // edit made in another tab forces a rebuild instead of stale evidence.
    updatedAt: entry.updatedAt,
  };
}

let instrument: MemoryInstrument<CryptoKey> | null = null;
let instrumentKey: CryptoKey | null = null;
/** Bumped on every lock so an in-flight warm-up can abort. */
let warmGeneration = 0;

function release(): void {
  warmGeneration += 1;
  // Drop the decrypted corpus and refuse any in-flight flush, so a lock or
  // account switch cannot write the old account's index over the new one.
  instrument?.dispose();
  instrument = null;
  instrumentKey = null;
  setActiveMemoryIndex(null);
}

// The encryption provider announces lock/sign-out on the bus, so the decrypted
// corpus and master-key-bound instrument are dropped without a static import
// of this module (and its engine chunk).
onMemoryIndexRelease(release);

/** The instrument for this unlock, created once per master key. */
export function memoryInstrumentFor(
  masterKey: CryptoKey,
): MemoryInstrument<CryptoKey> {
  if (!instrument || instrumentKey !== masterKey) {
    instrumentKey = masterKey;
    instrument = new MemoryInstrument({
      store,
      cipher: webCryptoProvider,
      key: masterKey,
      loadCorpus: async () =>
        (await diaryCacheService.getLocalCacheTimeline(masterKey)).map(
          toDocument,
        ),
    });
    setActiveMemoryIndex(instrument);
  }
  return instrument;
}

/** Called on lock/sign-out so the next unlock starts clean. */
export function releaseMemoryInstrument(): void {
  release();
}

/**
 * Builds or restores the index after unlock, off the critical path.
 *
 * Scheduled into idle time so the editor paints and accepts keystrokes first;
 * a large build yields between chunks (see `fromDocumentsChunked`) so it never
 * becomes one long task. Cancelled by `release()` on lock/account switch, and
 * deduped with the first search by the instrument's own `loading` promise, so
 * a warm-up and an early search never build twice.
 */
export function scheduleMemoryWarmup(masterKey: CryptoKey): void {
  const generation = ++warmGeneration;
  const run = (): void => {
    if (generation !== warmGeneration) return;
    const active = memoryInstrumentFor(masterKey);
    void active
      .ready()
      .then(() => {
        if (generation !== warmGeneration || !active.hasUnsavedChanges) return;
        return active.flush();
      })
      .catch(() => {
        // A failed warm-up costs a rebuild on the next search, nothing more.
      });
  };

  const ric = (
    globalThis as {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout?: number },
      ) => unknown;
    }
  ).requestIdleCallback;
  if (typeof ric === "function") {
    ric(run, { timeout: 3_000 });
  } else if (typeof setTimeout === "function") {
    setTimeout(run, 1_500);
  }
}

function toSearchResult(
  active: MemoryInstrument<CryptoKey>,
  hit: {
    date: string;
    title: string;
    score: number;
    evidence: readonly { kind: string; excerpt: string }[];
  },
): EntrySearchResult {
  const doc = active.documents.get(hit.date);
  const evidence = hit.evidence[0];
  const matchedIn =
    evidence?.kind === "title"
      ? "title"
      : evidence?.kind === "date"
        ? "date"
        : "body";
  return {
    date: hit.date,
    title: (doc?.title ?? hit.title).trim() || "Untitled page",
    snippet: evidence?.excerpt ?? "",
    mood: doc?.mood ?? null,
    wordCount: doc?.wordCount ?? 0,
    score: hit.score,
    matchedIn,
  };
}

/**
 * Ranked search over the encrypted archive. Throws only when the index itself
 * cannot be built; callers fall back to the linear ranking in that case so a
 * search never silently returns "no matches".
 */
export async function searchMemoryEntries(
  masterKey: CryptoKey,
  query: string,
  limit: number,
): Promise<EntrySearchResult[]> {
  const active = memoryInstrumentFor(masterKey);
  const hits = await active.search(query, { limit });
  const results = hits.map((hit) => toSearchResult(active, hit));

  // Persisting is deferred to the first query after a change, not keystrokes.
  if (active.hasUnsavedChanges) {
    void active.flush().catch(() => {
      // A failed write only costs a rebuild on the next unlock.
    });
  }
  return results;
}
