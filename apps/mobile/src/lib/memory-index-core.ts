import type { Cipher } from "@withink/core/crypto";
import {
  MemoryInstrument,
  type MemoryDocument,
  type MemoryIndexStore,
} from "@withink/core/memory";
import type { CachedEntryMetadata } from "@withink/core/timeline";
import type { LocalStore } from "@withink/core";
import { MEMORY_INDEX_KEY } from "@withink/core/local-journal";

import { mobileCrypto, type MasterKey } from "./crypto";

/**
 * Native adapter for the shared Memory Instrument.
 *
 * The engine and every rule about ranking, evidence, decisions, and
 * resurfacing live in `@withink/core/memory`; this module supplies only the
 * platform pieces:
 *
 * - an encrypted-blob store over the same SQLite/key-value `LocalStore` the
 *   journal cache already uses,
 * - a mapper from the already-decrypted timeline to `MemoryDocument`, and
 * - the existing AES-GCM `Cipher` so the blob is ciphertext at rest.
 *
 * Nothing here is journal-specific logic; web and native therefore return the
 * same results for the same corpus and query.
 *
 * Dependencies are injected so this runs under Node tests without Expo.
 */

/**
 * Reserved metadata key, shared with the timeline decoder so the derived index
 * blob is never mistaken for a journal entry. Journal keys are dates, so this
 * cannot collide.
 */
export const MOBILE_MEMORY_INDEX_KEY = MEMORY_INDEX_KEY;

type MetadataStore = Pick<
  LocalStore,
  "getMetadata" | "putMetadata" | "deleteMetadata"
>;

export function createMobileMemoryIndexStore(
  store: MetadataStore,
): MemoryIndexStore {
  return {
    read: () => store.getMetadata(MOBILE_MEMORY_INDEX_KEY),
    write: (value) => store.putMetadata(MOBILE_MEMORY_INDEX_KEY, value),
    clear: () => store.deleteMetadata(MOBILE_MEMORY_INDEX_KEY),
  };
}

export function toMemoryDocument(entry: CachedEntryMetadata): MemoryDocument {
  return {
    date: entry.date,
    title: entry.title ?? "",
    contentText: entry.contentText ?? "",
    mood: entry.mood ?? null,
    notebookId: entry.notebookId ?? null,
    wordCount: entry.wordCount ?? 0,
    // Carries the content version into the index fingerprint, so a same-date
    // edit made elsewhere forces a rebuild instead of stale evidence.
    updatedAt: entry.updatedAt,
  };
}

export interface MobileMemoryInstrumentDeps {
  store: MetadataStore;
  key: MasterKey;
  /** The decrypted local timeline for this key (native: `diaryCache`). */
  loadTimeline: (key: MasterKey) => Promise<CachedEntryMetadata[]>;
  /** Defaults to the shared native crypto adapter. */
  cipher?: Pick<Cipher<MasterKey>, "encryptText" | "decryptText">;
}

export function createMobileMemoryInstrument(
  deps: MobileMemoryInstrumentDeps,
): MemoryInstrument<MasterKey> {
  return new MemoryInstrument<MasterKey>({
    store: createMobileMemoryIndexStore(deps.store),
    cipher: deps.cipher ?? mobileCrypto,
    key: deps.key,
    loadCorpus: async () =>
      (await deps.loadTimeline(deps.key)).map(toMemoryDocument),
  });
}
