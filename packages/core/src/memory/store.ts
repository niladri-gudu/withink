import type { Cipher } from "../crypto";

import {
  MEMORY_INDEX_VERSION,
  MemoryIndex,
  type SerializedMemoryIndex,
} from "./memory-index";

/**
 * Persistence for the index.
 *
 * The serialized index is encrypted with the same AEAD discipline as journal
 * content (`<iv hex>:<ciphertext hex>`), under a key the caller derives from
 * the unlocked master key. It is additive: it lives beside the journal, never
 * inside it, and deleting the blob only forces a rebuild.
 */

/** Marker so a caller can tell "no index yet" from "corrupt index". */
export interface StoredMemoryIndex {
  /** Bumped whenever the serialized shape changes. */
  format: 1;
  /** Index schema version inside the blob (for diagnostics). */
  indexVersion: number;
  /** Encrypted JSON of {@link SerializedMemoryIndex}. */
  ciphertext: string;
}

export interface SerializedPayload {
  v: number;
  docs: SerializedMemoryIndex["docs"];
}

export function serialize(index: MemoryIndex): string {
  return JSON.stringify(index.toJSON());
}

export function deserialize(payload: string): MemoryIndex {
  const parsed = JSON.parse(payload) as SerializedMemoryIndex;
  if (
    !parsed ||
    typeof parsed !== "object" ||
    parsed.v !== MEMORY_INDEX_VERSION ||
    !Array.isArray(parsed.docs)
  ) {
    throw new TypeError("Malformed memory index payload");
  }
  return MemoryIndex.fromJSON(parsed);
}

/** Encrypts the index for storage. Returns the exact string to persist. */
export async function encryptIndex<TKey>(
  index: MemoryIndex,
  key: TKey,
  cipher: Cipher<TKey>,
): Promise<StoredMemoryIndex> {
  const plaintext = serialize(index);
  const ciphertext = await cipher.encryptText(plaintext, key);
  return {
    format: 1,
    indexVersion: MEMORY_INDEX_VERSION,
    ciphertext,
  };
}

/**
 * Decrypts a stored index. Throws when the key is wrong or the blob is
 * corrupt; callers must treat that as "rebuild from the corpus", never as
 * "the journal is empty".
 */
export async function decryptIndex<TKey>(
  stored: StoredMemoryIndex,
  key: TKey,
  cipher: Cipher<TKey>,
): Promise<MemoryIndex> {
  if (stored.format !== 1) {
    throw new TypeError(`Unsupported memory index format ${stored.format}`);
  }
  const plaintext = await cipher.decryptText(stored.ciphertext, key);
  return deserialize(plaintext);
}
