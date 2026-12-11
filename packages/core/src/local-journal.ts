import type { Cipher } from "./crypto";
import type { LocalStore, StoredRecord } from "./storage";
import {
  buildSearchText,
  createSnippet,
  type CachedEntryMetadata,
} from "./timeline";

/**
 * Record-level rules shared by the web and native local journals.
 *
 * The two clients keep different stores (IndexedDB / SQLite) and different
 * orchestration (atomic transactions / sequential writes), but the *records*
 * they persist and the *date purge set* must be identical or a device switching
 * platforms would disagree about its own diary. This module owns those rules;
 * adapters only encrypt and call the store.
 */

/**
 * Metadata schema version. Bumping it makes both clients re-fetch every
 * metadata record exactly once on the next pull, which backfills a new field
 * without a store migration. Both engines must use this constant.
 */
export const LOCAL_METADATA_VERSION = 3;

/**
 * Reserved metadata key for the Memory Instrument index on platforms that keep
 * it in the metadata store (native). Journal keys are ISO dates, so this can
 * never collide. Timeline readers must skip it: it is a derived index blob, not
 * a journal entry.
 */
export const MEMORY_INDEX_KEY = "memory_index";

export interface CachedMetadataInput {
  date: string;
  title: string;
  contentText: string;
  wordCount: number;
  mood: number | null;
  notebookId?: string | null;
  createdAt?: string | null;
  updatedAt: string;
}

/**
 * Builds the canonical encrypted-metadata payload. The caller encrypts the
 * returned object; the shape and the derived fields (snippet, precomputed
 * lowercase search blob) are fixed here so web and native rows are
 * byte-compatible for the same entry.
 */
export function buildCachedMetadata(
  input: CachedMetadataInput,
): CachedEntryMetadata {
  return {
    date: input.date,
    title: input.title || "",
    snippet: createSnippet(input.contentText),
    contentText: input.contentText,
    wordCount: input.wordCount || 0,
    mood: input.mood,
    notebookId: input.notebookId ?? undefined,
    createdAt: input.createdAt ?? undefined,
    updatedAt: input.updatedAt,
    v: LOCAL_METADATA_VERSION,
    searchText: buildSearchText(input.date, input.title || "", input.contentText),
  };
}

/**
 * Structural validation for a decrypted metadata row.
 *
 * A row that decrypts but is not a metadata record (the memory-index blob, a
 * future store format, a partially-written object) must not reach the timeline:
 * ranking and sorting assume `date`/`title`/`contentText` exist.
 */
export function isCachedEntryMetadata(
  value: unknown,
): value is CachedEntryMetadata {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.date === "string" &&
    record.date.length > 0 &&
    typeof record.title === "string" &&
    typeof record.contentText === "string" &&
    typeof record.updatedAt === "string"
  );
}

export interface DecryptTimelineOptions {
  /** Called for each row that cannot be decrypted or is not metadata. */
  onSkip?: (key: string, error: unknown) => void;
}

/**
 * Decrypts and validates every metadata row, skipping the reserved memory-index
 * key, unreadable rows, and rows that are not metadata. Returns the timeline in
 * descending date order.
 *
 * Skipping is deliberate: one corrupt row must not blank a whole journal. The
 * pull path separately drops the sync-index entry for a skipped date so the
 * row is re-fetched and self-heals.
 */
export async function decryptLocalTimeline<TKey>(
  records: readonly StoredRecord[],
  cipher: Pick<Cipher<TKey>, "decryptText">,
  key: TKey,
  options: DecryptTimelineOptions = {},
): Promise<CachedEntryMetadata[]> {
  const entries: CachedEntryMetadata[] = [];
  for (const row of records) {
    if (row.key === MEMORY_INDEX_KEY) continue;
    try {
      const parsed: unknown = JSON.parse(
        await cipher.decryptText(row.value, key),
      );
      if (isCachedEntryMetadata(parsed)) {
        entries.push(parsed);
      } else {
        options.onSkip?.(
          row.key,
          new TypeError("Cached row is not journal metadata"),
        );
      }
    } catch (error) {
      options.onSkip?.(row.key, error);
    }
  }
  return entries.sort((a, b) => b.date.localeCompare(a.date));
}

/** The four content fields as the server receives them (ciphertext). */
export interface ServerEncryptedFields {
  title: string;
  contentHtml: string;
  contentText: string;
  contentJson: string;
}

export interface PlainEntryFields {
  title: string;
  contentHtml: string;
  contentText: string;
  contentJson: unknown;
}

/**
 * Re-encrypts a queued local edit into the server-facing representation.
 *
 * Both push paths and the web conflict resolver must send exactly this shape:
 * each field encrypted independently with a fresh IV, and the document JSON
 * stringified before encryption. Owning it here keeps the wire representation
 * identical across platforms.
 */
export async function encryptServerFields<TKey>(
  input: PlainEntryFields,
  cipher: Pick<Cipher<TKey>, "encryptText">,
  key: TKey,
): Promise<ServerEncryptedFields> {
  const [title, contentHtml, contentText, contentJson] = await Promise.all([
    cipher.encryptText(input.title, key),
    cipher.encryptText(input.contentHtml, key),
    cipher.encryptText(input.contentText, key),
    cipher.encryptText(JSON.stringify(input.contentJson), key),
  ]);
  return { title, contentHtml, contentText, contentJson };
}

/** The four per-date stores every adapter must purge together. */
export type JournalPurgeStore = Pick<
  LocalStore,
  "deleteMetadata" | "deleteDocument" | "deleteSyncItem" | "deleteSyncIndex"
>;

/**
 * Purges every local record for one date: metadata, document, pending queue,
 * and plaintext sync index. Platform-specific extras (conflict snapshot,
 * in-memory caches, derived-index notifications) are the adapter's job.
 */
export async function purgeLocalEntry(
  store: JournalPurgeStore,
  date: string,
): Promise<void> {
  await Promise.all([
    store.deleteMetadata(date),
    store.deleteDocument(date),
    store.deleteSyncItem(date),
    store.deleteSyncIndex(date),
  ]);
}
