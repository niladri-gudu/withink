import {
  buildCachedMetadata,
  decryptLocalTimeline,
  encryptServerFields,
  LOCAL_METADATA_VERSION,
  purgeLocalEntry,
} from "@withink/core/local-journal";
import { planSyncPull, syncListFingerprint } from "@withink/core/sync-engine";
import {
  filterLocalTimeline,
  type CachedEntryMetadata,
  type LocalTimelineFilters,
} from "@withink/core/timeline";

import { decryptText, encryptText, isCiphertext } from "@/lib/crypto-client";
import {
  diaryCacheDB,
  getAccountScopeEpoch,
  type CacheReadResult,
  type StoredSyncConflict,
} from "@/lib/diary-cache-db";
import { indexedDbLocalStore } from "@/lib/local-store";
import { notifyEntryDeleted, notifyEntrySaved } from "@/lib/memory-index-bus";
import { getLocalDateString } from "@/lib/utils/date";

import {
  getEntriesBulkAction,
  getEntryAction,
  getEntrySyncListAction,
  saveEntryAction,
} from "../actions/entry-actions";
import {
  isEmptyDocumentPayload,
  isProseMirrorDocument,
  normalizeEditorDocument,
} from "./editor-document";
import type { LocalDocumentOutcome } from "./editor-load";

/** Local timeline record; shared with the native client via `@withink/core`. */
export type CachedMetadata = CachedEntryMetadata;

// Re-exported for existing consumers and tests.
export { filterLocalTimeline };
export type { LocalTimelineFilters };

// Shared with the native client so both write the same metadata schema. Bumping
// it makes existing devices re-fetch every metadata record exactly once during
// the next pull, which backfills a new field without a store migration.
const METADATA_VERSION = LOCAL_METADATA_VERSION;

/**
 * Next.js Server Actions default to a 1 MB request body. The encrypted payload
 * is hex (2× the ciphertext bytes) and carries HTML, text and the editor JSON,
 * so a page can exceed the cap while still being far below the per-field Zod
 * limits. Keep a safety margin so the request fails our typed preflight rather
 * than the framework's opaque 413 (which has no retryable/terminal envelope).
 */
export const SAVE_BODY_LIMIT_BYTES = 1_000_000;
const SAVE_BODY_SAFETY_BYTES = Math.floor(SAVE_BODY_LIMIT_BYTES * 0.9);

/** Serialized UTF-8 byte length of the exact Server Action argument payload. */
export function estimateSavePayloadBytes(payload: unknown): number {
  const serialized = JSON.stringify(payload) ?? "";
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(serialized).byteLength;
  }
  return serialized.length;
}

export const OVERSIZED_ENTRY_MESSAGE =
  "This page is too long to sync to the cloud. It is safe on this device. Export it as Markdown, then shorten it or split it into another date.";

// In-memory cache of the decrypted timeline, keyed by the unlocked CryptoKey
// reference. Decrypting every record on every search is O(N) crypto work that
// gets slow as a journal grows; caching the decrypted list makes searches
// instant after the first one. Writes update it in place (upsert below) rather
// than invalidating it, so an autosave doesn't force a full re-decrypt.
// Keyed by the key object so a new unlock (new key) automatically rebuilds it,
// and it is cleared on lock to release plaintext from memory.
let timelineCache: { key: CryptoKey; entries: CachedMetadata[] } | null = null;

function invalidateTimelineCache(): void {
  timelineCache = null;
}

/**
 * Replaces or inserts one record in the in-memory decrypted timeline without
 * dropping the rest of it. This is what keeps an autosave or a single pulled
 * entry from forcing a full IndexedDB read + decrypt on the next render.
 * No-op when the cache has not been built yet (the next load reads IDB) or
 * belongs to a previous unlock.
 */
function upsertTimelineCache(
  masterKey: CryptoKey,
  record: CachedMetadata,
): void {
  if (!timelineCache || timelineCache.key !== masterKey) return;

  const entries = timelineCache.entries;
  const index = entries.findIndex((entry) => entry.date === record.date);
  if (index >= 0) {
    entries[index] = record;
    return;
  }

  // Keep the descending-date invariant without re-sorting the whole array.
  let insertAt = entries.findIndex((entry) => entry.date < record.date);
  if (insertAt === -1) insertAt = entries.length;
  entries.splice(insertAt, 0, record);
}

function removeFromTimelineCache(date: string): void {
  if (!timelineCache) return;
  const index = timelineCache.entries.findIndex((entry) => entry.date === date);
  if (index >= 0) timelineCache.entries.splice(index, 1);
}

/** Structural shape of a server entry used by the pull (kept local so this
 *  client module never imports the server-only journal service). */
interface ServerEntryPayload {
  date: string;
  title: string;
  contentHtml: string;
  contentText: string;
  /** Ciphertext string (zero-knowledge pull only; legacy rows never reach here). */
  contentJson: string;
  mood: number | null;
  wordCount: number;
  notebookId: string | null;
  /** Server-created timestamp (plaintext server-side) for local insights. */
  createdAt?: string | Date;
  updatedAt: string | Date;
  /** Server revision at the moment of the pull. */
  rev?: number;
}

// Fingerprint of the server sync list from the last full pull, keyed by the
// master key. When the fingerprint is unchanged (and there are no pending local
// edits) the pull has nothing to do, so we skip even the plaintext sync-index
// read + diff that `syncDiaryCache` would otherwise run every background tick.
let lastServerSyncFingerprint: { key: CryptoKey; fingerprint: string } | null =
  null;

// Single-flight guard for full pulls. Concurrent triggers (unlock, network
// recovery, visibility change, the provider interval, the entries-page idle
// sync) would otherwise interleave IndexedDB reads/writes and widen every
// prune/pull race window. Late callers piggyback on the in-flight run.
let pullInFlight: Promise<boolean> | null = null;

/**
 * The read-only summary of one side of a conflict, decrypted in memory for
 * display only. It never touches the local stores, so previewing cannot
 * change either version.
 */
export interface ConflictVersionPreview {
  title: string;
  wordCount: number;
  /** ISO timestamp of the last edit, or null when it is not known. */
  editedAt: string | null;
  /** A short plain-text excerpt; empty when the content is unavailable. */
  excerpt: string;
}

export interface ConflictPreview {
  /** This device's queued encrypted version. */
  local: ConflictVersionPreview | null;
  /** The server's version; null for a deletion or an unavailable snapshot. */
  remote: ConflictVersionPreview | null;
}

export const diaryCacheService = {
  /**
   * Encrypts and saves a metadata record locally in IndexedDB
   */
  async saveLocalMetadata(
    date: string,
    title: string,
    contentText: string,
    wordCount: number,
    mood: number | null,
    updatedAt: string | Date,
    masterKey: CryptoKey,
    notebookId?: string | null,
    createdAt?: string | Date,
    rev?: number,
  ): Promise<void> {
    const updatedAtStr =
      updatedAt instanceof Date ? updatedAt.toISOString() : updatedAt;
    const createdAtStr = createdAt
      ? createdAt instanceof Date
        ? createdAt.toISOString()
        : createdAt
      : undefined;

    const payload: CachedMetadata = buildCachedMetadata({
      date,
      title,
      contentText,
      wordCount,
      mood,
      notebookId,
      createdAt: createdAtStr,
      updatedAt: updatedAtStr,
    });

    const encrypted = await encryptText(JSON.stringify(payload), masterKey);
    await diaryCacheDB.set(date, encrypted);
    // Plaintext sync index (timestamp + revision + schema version only, all
    // already stored plaintext server-side) so pulls never decrypt to diff.
    // A local edit keeps the last observed server revision as its base; only
    // a pull/flush that saw the server supplies a new one.
    const resolvedRev =
      rev ?? (await diaryCacheDB.getSyncIndex(date))?.rev ?? undefined;
    await diaryCacheDB.putSyncIndex({
      date,
      updatedAt: updatedAtStr,
      v: METADATA_VERSION,
      rev: resolvedRev,
    });
    // Update the in-memory timeline surgically instead of dropping it. The
    // old behavior re-decrypted every record after each autosave.
    upsertTimelineCache(masterKey, payload);
    // Keep the derived memory index in step without re-encrypting it here.
    notifyEntrySaved(payload);
  },

  /**
   * Reads and decrypts all cached metadata records. Results are cached in
   * memory per unlock so repeated searches filter an array instead of
   * re-decrypting every record each time.
   */
  async getLocalCacheTimeline(masterKey: CryptoKey): Promise<CachedMetadata[]> {
    const result = await this.getLocalCacheTimelineWithStatus(masterKey);
    return result.ok ? result.value : [];
  },

  /**
   * Typed variant: distinguishes a genuinely empty diary (ok + []) from an
   * unreadable local database (not ok). Callers that render "your diary is
   * empty" or plan sync work MUST use this form.
   */
  async getLocalCacheTimelineWithStatus(
    masterKey: CryptoKey,
  ): Promise<CacheReadResult<CachedMetadata[]>> {
    if (timelineCache && timelineCache.key === masterKey) {
      return { ok: true, value: timelineCache.entries };
    }

    const read = await diaryCacheDB.tryGetAllEntries();
    if (!read.ok) {
      // A stale in-memory timeline must not keep rendering while storage is
      // unreadable; the UI should show the recovery state instead.
      invalidateTimelineCache();
      return read;
    }

    const entries = read.value;
    // Shared decode: skips the reserved memory-index row, undecryptable rows,
    // and rows that are not metadata, then sorts descending by date.
    const result = await decryptLocalTimeline(
      entries,
      { decryptText },
      masterKey,
      {
        onSkip: (key, error) =>
          console.error(`Failed to decrypt cached entry for ${key}:`, error),
      },
    );

    // The index backfill is best-effort: a failed index read must not turn a
    // readable timeline into an empty one, and must never trigger writes.
    const indexedRead = await diaryCacheDB.tryGetAllSyncIndex();
    if (indexedRead.ok) {
      const indexed = indexedRead.value;
      // Backfill the plaintext sync index for devices upgrading from a build
      // that predates it (v2 metadata only). Without this the first pull
      // would treat every entry as missing and re-fetch the whole journal.
      const indexedDates = new Set(indexed.map((row) => row.date));
      const missing = result.filter((entry) => !indexedDates.has(entry.date));
      if (missing.length > 0) {
        await Promise.all(
          missing.map((entry) =>
            diaryCacheDB.putSyncIndex({
              date: entry.date,
              updatedAt: entry.updatedAt,
              v: entry.v,
            }),
          ),
        );
      }

      // A record that failed to decrypt must not keep its index row: the pull
      // would trust the stale timestamp and never re-fetch. Dropping the row
      // makes `runPull` see the date as missing and self-heal it.
      if (entries.length > 0) {
        const decryptedDates = new Set(result.map((entry) => entry.date));
        const staleIndex = indexed.filter(
          (row) => !decryptedDates.has(row.date),
        );
        if (staleIndex.length > 0) {
          await Promise.all(
            staleIndex.map((row) => diaryCacheDB.deleteSyncIndex(row.date)),
          );
        }
      }
    }

    timelineCache = { key: masterKey, entries: result };
    return { ok: true, value: result };
  },

  /**
   * Drops the in-memory decrypted timeline. Called on lock so plaintext entry
   * text is released from memory, and safe to call after any external cache
   * mutation.
   */
  clearTimelineCache(): void {
    invalidateTimelineCache();
    lastServerSyncFingerprint = null;
  },

  /**
   * Deletes every local record for a date after the entry was deleted on the
   * server. All three stores are purged: leaving the document blob behind
   * would let a deleted entry resurrect in the editor (and get re-pushed to
   * the cloud), and leaving its sync-queue item would re-push it explicitly.
   */
  async deleteLocalMetadata(date: string): Promise<void> {
    // Shared four-store purge (metadata, document, queue, sync index) plus the
    // web-only conflict snapshot.
    await purgeLocalEntry(indexedDbLocalStore, date);
    await diaryCacheDB.deleteConflict(date);
    removeFromTimelineCache(date);
    // A deleted entry must vanish from search, threads and resurfacing.
    notifyEntryDeleted(date);
  },

  /**
   * Background sync local cache with the server database
   */
  async syncDiaryCache(
    masterKey: CryptoKey,
    localToday: string,
    onProgress?: (current: number, total: number) => void,
  ): Promise<boolean> {
    if (pullInFlight) return pullInFlight;
    const run = this.runPull(masterKey, localToday, onProgress);
    pullInFlight = run;
    try {
      return await run;
    } finally {
      if (pullInFlight === run) pullInFlight = null;
    }
  },

  /**
   * Safety valve for a damaged or stale local cache: drops the encrypted entry
   * copy (keeping the local profile / key wrap) and re-pulls everything from
   * the cloud. Callers must flush pending edits first — this discards anything
   * still waiting in the queue.
   */
  async rebuildLocalCache(
    masterKey: CryptoKey,
    localToday: string,
  ): Promise<boolean> {
    invalidateTimelineCache();
    lastServerSyncFingerprint = null;
    await diaryCacheDB.clearEntries();
    return await this.syncDiaryCache(masterKey, localToday);
  },

  async runPull(
    masterKey: CryptoKey,
    // Kept for API compatibility: the bulk pull no longer needs the viewer's
    // local date (it was only used to pick the single-entry cache TTL).
    _localToday: string,
    onProgress?: (current: number, total: number) => void,
  ): Promise<boolean> {
    // A pull that was planned for one account must never write into another
    // account's namespace if the browser switches mid-run.
    const startEpoch = getAccountScopeEpoch();
    try {
      // 1. Fetch server dates and updatedAt stamps, plus dates with pending local edits.
      const [res, syncRead] = await Promise.all([
        getEntrySyncListAction(),
        diaryCacheDB.tryGetAllSyncItems(),
      ]);
      if (!res.success || !res.data) {
        console.error("Failed to fetch sync list from server:", res.error);
        return false;
      }
      if (!syncRead.ok) {
        // Never plan a pull without knowing which local edits are pending:
        // pruning could delete a queued entry that has not reached the cloud.
        console.error("Failed to read the local sync queue:", syncRead.error);
        return false;
      }
      const serverEntries = res.data; // array of { date: string, updatedAt: string }
      const pendingDates = new Set(syncRead.value.map((item) => item.key));

      // Fast path: the server sync list is unchanged since the last full pull
      // and there are no pending local edits — skip the O(N) local decrypt and
      // per-entry fetch entirely. The sync list is version-keyed server-side,
      // so an identical fingerprint means there is genuinely nothing to do.
      const fingerprint = syncListFingerprint(serverEntries);
      if (
        lastServerSyncFingerprint &&
        lastServerSyncFingerprint.key === masterKey &&
        lastServerSyncFingerprint.fingerprint === fingerprint &&
        pendingDates.size === 0
      ) {
        return true;
      }

      // 2. Read the plaintext sync index (no decryption). A pull must never
      //    touch AES just to compare timestamps; the index holds only fields
      //    Mongo already stores in plaintext.
      const indexRead = await diaryCacheDB.tryGetAllSyncIndex();
      if (!indexRead.ok) {
        // An unreadable index means "unknown", not "empty": planning from []
        // would re-fetch the whole journal; planning from a partial index could
        // prune local entries. Skip this pull and retry later.
        console.error("Failed to read the local sync index:", indexRead.error);
        return false;
      }
      let localIndex = indexRead.value;
      if (localIndex.length === 0) {
        // Devices upgrading from a build that predates the index: derive it
        // once from the existing encrypted metadata. Decrypting ~N small
        // records locally is far cheaper (and quieter on Atlas) than treating
        // the whole journal as missing and re-fetching every entry.
        const keysRead = await diaryCacheDB.tryGetAllKeys();
        if (!keysRead.ok) {
          console.error("Failed to read local metadata keys:", keysRead.error);
          return false;
        }
        if (keysRead.value.length > 0) {
          const backfill =
            await this.getLocalCacheTimelineWithStatus(masterKey);
          if (!backfill.ok) return false;
          const rebuilt = await diaryCacheDB.tryGetAllSyncIndex();
          if (!rebuilt.ok) return false;
          localIndex = rebuilt.value;
        }
      }

      // The prune/fetch decision is shared with the native client; the web
      // only supplies its local index and pending queue.
      const plan = planSyncPull({
        serverEntries,
        localIndex,
        pendingDates,
        metadataVersion: METADATA_VERSION,
        nowMs: Date.now(),
      });

      // 3. Prune entries deleted on other devices (never prune pending local
      //    edits). All stores are purged so nothing resurrects locally. The
      //    queue is re-checked per date immediately before deleting: an entry
      //    created (or edited) while this pull was in flight cannot be in the
      //    start-of-run snapshot, and pruning its queue item would destroy it.
      for (const date of plan.pruneDates) {
        // Abort a pull that outlived its account; pruning under the new scope
        // would target the wrong account's rows.
        if (getAccountScopeEpoch() !== startEpoch) return false;
        // Fail closed: if the queue cannot be read, keep the local copy. A
        // stale local entry is recoverable; a deleted one is not.
        const pendingRead = await diaryCacheDB.tryGetSyncItem(date);
        if (!pendingRead.ok || pendingRead.value) continue;
        await purgeLocalEntry(indexedDbLocalStore, date);
        removeFromTimelineCache(date);
      }

      // 4. Identify entries to fetch (missing or updated on server, excluding
      //    locally-pending edits which are pushed to the cloud instead).
      const fetchDates = plan.fetchDates;

      if (fetchDates.length === 0) {
        lastServerSyncFingerprint = { key: masterKey, fingerprint };
        return true; // No sync needed
      }

      // 5. Fetch dirty entries in bulk chunks. One server action now returns up
      //    to BULK_FETCH_LIMIT entries, replacing the old one-action-per-date
      //    pull (a first sync of 120 entries used to be 120 round-trips).
      const BULK_FETCH_LIMIT = 50;
      let completedCount = 0;
      let failedCount = 0;
      onProgress?.(0, fetchDates.length);

      for (let i = 0; i < fetchDates.length; i += BULK_FETCH_LIMIT) {
        const chunk = fetchDates.slice(i, i + BULK_FETCH_LIMIT);
        let bulkEntries: ServerEntryPayload[] = [];

        try {
          const bulk = await getEntriesBulkAction(chunk);
          if (bulk.success && bulk.data) {
            bulkEntries = bulk.data as ServerEntryPayload[];
          } else {
            console.error("Failed to fetch entry batch:", bulk.error);
          }
        } catch (e) {
          console.error("Failed to fetch entry batch:", e);
        }

        const byDate = new Map(bulkEntries.map((entry) => [entry.date, entry]));

        for (const date of chunk) {
          // Stop before ingesting into a namespace that no longer belongs to
          // the account this pull was planned for.
          if (getAccountScopeEpoch() !== startEpoch) return false;
          const entry = byDate.get(date);
          if (!entry) {
            // Whole batch failed, or the entry vanished between the sync list
            // and the fetch. Leave it out of the fingerprint so it retries.
            failedCount++;
            completedCount++;
            onProgress?.(completedCount, fetchDates.length);
            continue;
          }

          try {
            await this.ingestServerEntry(entry, masterKey);
          } catch (e) {
            failedCount++;
            console.error(`Failed to sync entry for ${date}:`, e);
          } finally {
            completedCount++;
            onProgress?.(completedCount, fetchDates.length);
          }
        }
      }

      // Commit the fast-path fingerprint only when every entry synced
      // cleanly — otherwise subsequent pulls would skip re-fetching the
      // failed entries until the server list changes or a re-unlock.
      if (failedCount === 0) {
        lastServerSyncFingerprint = {
          key: masterKey,
          fingerprint: plan.fingerprint,
        };
        return true;
      }
      return false;
    } catch (err) {
      console.error("Cache synchronization failed:", err);
      return false;
    }
  },

  /**
   * Applies one server entry to the local cache: decrypt its fields, re-check
   * the pending queue, then write the document, metadata and sync index.
   * Extracted from the pull loop so the bulk path stays readable.
   */
  async ingestServerEntry(
    entry: ServerEntryPayload,
    masterKey: CryptoKey,
  ): Promise<void> {
    // Decrypt every content field strictly. A partially-corrupt server row
    // must FAIL ingestion (the caller records it as unsynced and retries)
    // rather than overwrite a valid local copy with an empty document. The
    // old code swallowed content-field failures and wrote a blank body, which
    // a later autosave could then push to the cloud.
    const decryptField = async (value: unknown, label: string) => {
      if (value == null || value === "") return "";
      if (!isCiphertext(value)) return String(value); // legacy plaintext row
      try {
        return await decryptText(value as string, masterKey);
      } catch (err) {
        throw new Error(
          `Could not decrypt ${label} for ${entry.date}; preserving local copy`,
          { cause: err },
        );
      }
    };

    const title = await decryptField(entry.title, "title");
    const contentText = await decryptField(entry.contentText, "contentText");
    const contentHtml = await decryptField(entry.contentHtml, "contentHtml");

    let contentJson: any = normalizeEditorDocument({}); // eslint-disable-line @typescript-eslint/no-explicit-any
    const rawContentJson = await decryptField(entry.contentJson, "contentJson");
    if (rawContentJson) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawContentJson);
      } catch (err) {
        // Authenticated but not parseable as a document: corrupt, not empty.
        throw new Error(
          `Corrupt contentJson for ${entry.date}; preserving local copy`,
          { cause: err },
        );
      }
      // Authenticated JSON that parses but is not a document is corrupt. Fail
      // the ingest (the pull retries) rather than persisting a blank body that
      // a later autosave could push back to the cloud.
      if (!isEmptyDocumentPayload(parsed) && !isProseMirrorDocument(parsed)) {
        throw new Error(
          `Corrupt contentJson for ${entry.date}; preserving local copy`,
        );
      }
      contentJson = normalizeEditorDocument(parsed);
    }

    // Re-check the pending queue immediately before writing: the user may have
    // started editing this date while the bulk fetch was in flight. Never
    // clobber a locally-pending edit.
    const nowPending = await diaryCacheDB.getSyncItem(entry.date);
    if (nowPending) return;

    await this.saveLocalDocument(
      entry.date,
      title,
      entry.mood,
      contentHtml,
      contentText,
      contentJson,
      masterKey,
      entry.notebookId,
    );

    await this.saveLocalMetadata(
      entry.date,
      title,
      contentText,
      entry.wordCount,
      entry.mood,
      entry.updatedAt,
      masterKey,
      entry.notebookId,
      entry.createdAt,
      entry.rev,
    );
  },

  /**
   * Encrypts and saves a full document locally in IndexedDB
   */
  async saveLocalDocument(
    date: string,
    title: string,
    mood: number | null,
    contentHtml: string,
    contentText: string,
    contentJson: any, // eslint-disable-line @typescript-eslint/no-explicit-any
    masterKey: CryptoKey,
    notebookId?: string | null,
  ): Promise<void> {
    const payload = {
      date,
      title,
      mood,
      contentHtml,
      contentText,
      // Never persist `{}`: empty payloads become the canonical empty document
      // so a reload always hands Tiptap a mountable document.
      contentJson: normalizeEditorDocument(contentJson),
      notebookId: notebookId ?? undefined,
    };
    const encrypted = await encryptText(JSON.stringify(payload), masterKey);
    await diaryCacheDB.setDocument(date, encrypted);
  },

  /**
   * Reads and decrypts a cached full document, distinguishing "no local copy"
   * from "a local copy exists but cannot be read". The editor's load resolver
   * needs that distinction: a corrupt cache must surface as a decryption error,
   * never as a blank day that autosave may overwrite.
   */
  async readLocalDocument(
    date: string,
    masterKey: CryptoKey,
  ): Promise<LocalDocumentOutcome> {
    const read = await diaryCacheDB.tryGetDocument(date);
    if (!read.ok) {
      console.error(
        `Failed to read local document cache for ${date}:`,
        read.error,
      );
      return { status: "error", error: read.error };
    }
    const encrypted = read.value;
    if (!encrypted) return { status: "missing" };

    try {
      const decryptedStr = await decryptText(encrypted, masterKey);
      const doc = JSON.parse(decryptedStr);
      // A local copy that decrypts but is not a ProseMirror document is
      // corrupt, not empty. Report it as an error so the resolver never mounts
      // a writable blank editor over the real (unreadable) entry.
      const rawDoc = doc?.contentJson;
      if (!isEmptyDocumentPayload(rawDoc) && !isProseMirrorDocument(rawDoc)) {
        return {
          status: "error",
          error: new Error("Cached document is not a ProseMirror document"),
        };
      }
      return {
        status: "found",
        doc: { ...doc, contentJson: normalizeEditorDocument(rawDoc) },
      };
    } catch (err) {
      console.error(`Failed to decrypt local document cache for ${date}:`, err);
      return { status: "error", error: err };
    }
  },

  /**
   * Reads and decrypts a cached full document. Kept as the convenience shape
   * for callers that only need presence (flashbacks): `null` means either no
   * copy or an unreadable one. The editor uses `readLocalDocument` instead.
   */
  async getLocalDocument(
    date: string,
    masterKey: CryptoKey,
  ): Promise<{
    date: string;
    title: string;
    mood: number | null;
    contentHtml: string;
    contentText: string;
    contentJson: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    notebookId?: string;
  } | null> {
    const outcome = await this.readLocalDocument(date, masterKey);
    if (outcome.status !== "found") return null;
    return { ...outcome.doc, date: outcome.doc.date ?? date };
  },

  /**
   * Durable local write: encrypts the metadata, document and queue payloads,
   * then commits all of them — plus the sync index — in ONE IndexedDB
   * transaction. Once this resolves the edit survives an abrupt tab close,
   * browser crash, or power loss; a crash mid-write leaves the previous
   * consistent version intact rather than a half-written entry.
   */
  async persistLocalEntryDurably(input: {
    date: string;
    title: string;
    mood: number | null;
    contentHtml: string;
    contentText: string;
    contentJson: unknown;
    wordCount: number;
    notebookId?: string | null;
    masterKey: CryptoKey;
    savedAt: Date;
  }): Promise<void> {
    const { date, title, mood, contentText, contentHtml, wordCount } = input;
    const updatedAtStr = input.savedAt.toISOString();
    const normalizedJson = normalizeEditorDocument(input.contentJson);
    const notebookId = input.notebookId ?? undefined;

    const metadataPayload: CachedMetadata = buildCachedMetadata({
      date,
      title,
      contentText,
      wordCount,
      mood,
      notebookId,
      updatedAt: updatedAtStr,
    });
    const documentPayload = {
      date,
      title,
      mood,
      contentHtml,
      contentText,
      contentJson: normalizedJson,
      notebookId,
    };
    // The queue payload deliberately carries no `baseRev`: the revision is
    // resolved from the sync index inside the same IndexedDB transaction as
    // this write (and re-read at push time). A pre-read here could race a
    // concurrent flush and freeze a stale revision into the ciphertext.
    const queuePayload = {
      date,
      title,
      mood,
      contentHtml,
      contentText,
      contentJson: normalizedJson,
      wordCount,
      notebookId,
    };

    const [metadataCiphertext, documentCiphertext, queueCiphertext] =
      await Promise.all([
        encryptText(JSON.stringify(metadataPayload), input.masterKey),
        encryptText(JSON.stringify(documentPayload), input.masterKey),
        encryptText(JSON.stringify(queuePayload), input.masterKey),
      ]);

    await diaryCacheDB.putLocalEntryAtomic({
      date,
      metadataCiphertext,
      documentCiphertext,
      queueCiphertext,
      // The helper reads the prior index row inside the write transaction and
      // preserves its revision, so the entry and its sync metadata are one
      // atomic unit.
      syncIndex: {
        date,
        updatedAt: updatedAtStr,
        v: METADATA_VERSION,
      },
    });

    upsertTimelineCache(input.masterKey, metadataPayload);
  },

  /**
   * Enqueues an entry update in the offline sync queue
   */
  async enqueueOfflineSync(
    date: string,
    payload: {
      date: string;
      title: string;
      mood: number | null;
      contentHtml: string;
      contentText: string;
      contentJson: any; // eslint-disable-line @typescript-eslint/no-explicit-any
      wordCount: number;
      /** Filing target for new entries (v3+ payloads). */
      notebookId?: string;
      /** Server revision this edit is based on (optimistic concurrency). */
      baseRev?: number;
    },
    masterKey: CryptoKey,
  ): Promise<void> {
    // Capture the revision the edit is based on. Absent means the client has
    // never seen this entry from the server (a brand-new local page), which
    // legitimately inserts instead of updating.
    const baseRev =
      payload.baseRev ?? (await diaryCacheDB.getSyncIndex(date))?.rev;
    const encrypted = await encryptText(
      JSON.stringify({ ...payload, baseRev }),
      masterKey,
    );
    await diaryCacheDB.setSyncItem(date, encrypted);
  },

  /**
   * Removes a single item from the offline sync queue
   */
  async removeOfflineSync(date: string): Promise<void> {
    try {
      await diaryCacheDB.deleteSyncItem(date);
    } catch (err) {
      console.error(`Failed to remove offline sync item for ${date}:`, err);
    }
  },

  /**
   * Flushes all queued offline sync items to the server, reporting which dates
   * succeeded and which failed (failed items stay queued for a later retry).
   */
  async flushOfflineSyncQueue(
    masterKey: CryptoKey,
    localToday: string,
    options: {
      /**
       * Dates the caller is deliberately holding back (a terminal rejection
       * the user has not retried). Their encrypted queue items stay intact but
       * are not re-sent on every background tick.
       */
      hold?: ReadonlySet<string>;
    } = {},
  ): Promise<{
    succeeded: string[];
    /** Transient failures; the item stays queued and is retried. */
    failed: string[];
    /** Dates frozen behind an unresolved conflict. */
    conflicted: string[];
    /** Terminal rejections; the item stays queued but stops "syncing". */
    rejected: { date: string; reason: string; code: string }[];
    /** The local queue/index could not be read; this is NOT a clean drain. */
    readFailed: boolean;
  }> {
    const succeeded: string[] = [];
    const failed: string[] = [];
    const conflicted: string[] = [];
    const rejected: { date: string; reason: string; code: string }[] = [];
    // Account isolation: a flush started for account A must not continue
    // pushing (or writing results back) after the browser switches to account
    // B. Captured before the queue read; every iteration re-checks it.
    const startEpoch = getAccountScopeEpoch();
    /**
     * A queue read that failed is not an empty queue. Callers must not report
     * "synced" when the local state could not be read.
     */
    let readFailed = false;
    try {
      const queueRead = await diaryCacheDB.tryGetAllSyncItems();
      if (!queueRead.ok) {
        readFailed = true;
        return { succeeded, failed, conflicted, rejected, readFailed };
      }
      const queuedItems = queueRead.value;
      if (queuedItems.length === 0) {
        return { succeeded, failed, conflicted, rejected, readFailed };
      }

      console.info(`Flushing ${queuedItems.length} pending sync items...`);
      for (const item of queuedItems) {
        // The active account changed mid-flush. Leave every remaining item
        // queued (it belongs to the previous account's namespace) rather than
        // sending it under the new session or writing its result into the new
        // account's store.
        if (getAccountScopeEpoch() !== startEpoch) break;
        try {
          // A terminally rejected date is held until the user edits it or
          // explicitly retries; re-sending it on every tick would be a silent
          // infinite retry (and keep the UI lying about sync).
          if (options.hold?.has(item.key)) continue;

          // A date with an unresolved conflict is never re-pushed blindly:
          // both versions must survive until the user chooses. It stays in the
          // queue (not counted as a hard failure) so the UI can surface it.
          const existingConflict = await diaryCacheDB.getConflict(item.key);
          if (existingConflict) {
            conflicted.push(item.key);
            continue;
          }

          const decryptedStr = await decryptText(item.value, masterKey);
          const payload = JSON.parse(decryptedStr);

          // Re-encrypt fields into the shared server representation.
          const serverFields = await encryptServerFields(
            {
              title: payload.title,
              contentHtml: payload.contentHtml,
              contentText: payload.contentText,
              contentJson: payload.contentJson,
            },
            { encryptText },
            masterKey,
          );

          // The sync index is the authoritative "last revision seen" value.
          // Older queue items froze `baseRev` before a concurrent flush could
          // advance it; prefer the atomic index revision so this device's own
          // successful write does not look like a foreign edit.
          const indexRead = await diaryCacheDB.tryGetSyncIndex(payload.date);
          if (!indexRead.ok) {
            // Unknown base revision: sending the possibly-stale queued value
            // could create a false conflict. Keep it queued for a later retry.
            failed.push(payload.date);
            continue;
          }
          const index = indexRead.value;
          const baseRev =
            typeof index?.rev === "number" ? index.rev : payload.baseRev;

          const requestPayload = {
            date: payload.date,
            title: serverFields.title,
            mood: payload.mood,
            contentHtml: serverFields.contentHtml,
            contentText: serverFields.contentText,
            contentJson: serverFields.contentJson,
            wordCount: payload.wordCount,
            notebookId: payload.notebookId,
            baseRev: typeof baseRev === "number" ? baseRev : undefined,
          };

          // Typed, non-retryable preflight: keep the encrypted queue item (the
          // writing is never discarded) and stop claiming it is on its way to
          // the cloud. An explicit export path already exists in the editor.
          if (
            estimateSavePayloadBytes(requestPayload) > SAVE_BODY_SAFETY_BYTES
          ) {
            console.warn(
              `Entry ${payload.date} exceeds the cloud sync body limit; keeping it local.`,
            );
            rejected.push({
              date: payload.date,
              reason: OVERSIZED_ENTRY_MESSAGE,
              code: "too_large",
            });
            continue;
          }

          const result = await saveEntryAction(requestPayload, localToday);

          // Account switched while this save was in flight. Never stamp the
          // result into the newly active account's local stores; the encrypted
          // queue item stays intact for the account that owns it.
          if (getAccountScopeEpoch() !== startEpoch) {
            failed.push(payload.date);
            break;
          }

          if (result.success && result.data) {
            // Compare-and-delete: while the save round-trip was in flight,
            // autosave may have enqueued a NEWER payload for this date. Only
            // consume the queue item (and stamp local metadata) when it is
            // still exactly the version that was flushed; otherwise leave the
            // newer edit queued for the next run.
            const currentRead = await diaryCacheDB.tryGetSyncItem(item.key);
            if (!currentRead.ok) {
              // Cannot verify whether a newer edit replaced this queue item.
              // Duplicating the push is safe; deleting a newer edit is not.
              failed.push(payload.date);
              continue;
            }
            const current = currentRead.value;
            if (!current || current === item.value) {
              await this.removeOfflineSync(payload.date);
              await this.saveLocalMetadata(
                payload.date,
                payload.title,
                payload.contentText,
                payload.wordCount,
                payload.mood,
                result.data.updatedAt,
                masterKey,
                // Server truth wins — an unknown filing id was coerced to
                // the default notebook server-side.
                result.data.notebookId,
                result.data.createdAt,
                result.data.rev,
              );
              await diaryCacheDB.deleteConflict(payload.date);
              succeeded.push(payload.date);
            } else {
              // A newer local edit landed while this push was in flight. Keep
              // it queued, but advance the observed revision to the one this
              // successful push created. Otherwise the next flush sends the
              // old baseRev and the server reports a false conflict against
              // this device's own write (losing the newer content behind a
              // conflict card).
              if (typeof result.data.rev === "number") {
                await diaryCacheDB.advanceSyncIndexRev(
                  payload.date,
                  result.data.rev,
                );
              }
            }
          } else if (result.conflict) {
            // Keep the local edit queued and preserve the server snapshot so
            // the user can choose later. Nothing is overwritten or dropped.
            await this.recordConflict(
              payload.date,
              result.conflict.code,
              result.conflict.serverRev,
            );
            conflicted.push(payload.date);
          } else if (result.failure && !result.failure.retryable) {
            // Terminal: this exact encrypted payload can never be accepted
            // (outside the plan window, a future date, validation, a lost
            // session). Keep the local copy queued — never lose the writing —
            // but stop claiming it is on its way to the cloud.
            rejected.push({
              date: payload.date,
              reason:
                result.error ??
                "This page could not be saved to the cloud. It is safe on this device.",
              code: result.failure.code,
            });
          } else {
            // Transient (locked session, infrastructure, timeout): retry with
            // the normal background cadence.
            failed.push(payload.date);
          }
        } catch (e) {
          console.error(
            `Failed to flush pending sync item for ${item.key}:`,
            e,
          );
          failed.push(item.key);
        }
      }
    } catch (err) {
      readFailed = true;
      console.error("Failed to flush pending sync queue:", err);
    }
    return { succeeded, failed, conflicted, rejected, readFailed };
  },

  /**
   * Records an unresolved conflict without touching either version: the local
   * edit stays in the encrypted queue, and the server's ciphertext snapshot is
   * stored (for "use latest") when the conflict is a competing edit.
   */
  async recordConflict(
    date: string,
    kind: "conflict" | "deleted",
    serverRev: number | null,
  ): Promise<void> {
    let serverEntry: string | null = null;
    if (kind === "conflict") {
      // Fetch the current server ciphertext so "use latest" works even if the
      // device goes offline before the user decides.
      const res = await getEntryAction(date, getLocalDateString()).catch(
        () => null,
      );
      const data = res?.success ? res.data : null;
      if (data) {
        serverEntry = JSON.stringify({
          date: data.date,
          title: data.title,
          contentHtml: data.contentHtml,
          contentText: data.contentText,
          contentJson:
            typeof data.contentJson === "string"
              ? data.contentJson
              : JSON.stringify(data.contentJson ?? {}),
          mood: data.mood,
          wordCount: data.wordCount,
          notebookId: data.notebookId,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
          rev: data.rev,
        });
      }
    }
    await diaryCacheDB.putConflict({
      date,
      kind,
      serverRev,
      serverEntry,
      detectedAt: new Date().toISOString(),
    });
  },

  /** Every unresolved conflict for the active account (newest first). */
  async getConflicts(): Promise<StoredSyncConflict[]> {
    const conflicts = await diaryCacheDB.getAllConflicts();
    return conflicts.sort((a, b) => b.date.localeCompare(a.date));
  },

  /**
   * Decrypts both sides of a conflict for display only. The local side is the
   * newest queued encrypted edit (exactly what "Keep this device's version"
   * would push); the remote side is the ciphertext snapshot captured when the
   * conflict was detected. Nothing is written, and a field that cannot be
   * decrypted degrades to an "unavailable" label instead of throwing.
   */
  async previewConflict(
    conflict: StoredSyncConflict,
    masterKey: CryptoKey,
  ): Promise<ConflictPreview> {
    let local: ConflictVersionPreview | null = null;
    try {
      const queued = await diaryCacheDB.getSyncItem(conflict.date);
      if (queued) {
        const payload = JSON.parse(await decryptText(queued, masterKey)) as {
          title?: unknown;
          wordCount?: unknown;
          contentText?: unknown;
        };
        const index = await diaryCacheDB.getSyncIndex(conflict.date);
        local = {
          title:
            typeof payload.title === "string" && payload.title
              ? payload.title
              : "Untitled page",
          wordCount:
            typeof payload.wordCount === "number" ? payload.wordCount : 0,
          editedAt: index?.updatedAt ?? null,
          excerpt:
            typeof payload.contentText === "string"
              ? payload.contentText.slice(0, 320)
              : "",
        };
      }
    } catch (err) {
      console.error(
        `Could not preview the local version of ${conflict.date}`,
        err,
      );
    }

    let remote: ConflictVersionPreview | null = null;
    if (conflict.kind === "conflict" && conflict.serverEntry) {
      try {
        const entry = JSON.parse(conflict.serverEntry) as ServerEntryPayload;
        const safeDecrypt = async (value: unknown): Promise<string | null> => {
          if (value == null || value === "") return "";
          if (!isCiphertext(value)) return String(value);
          try {
            return await decryptText(value as string, masterKey);
          } catch {
            return null;
          }
        };
        const title = await safeDecrypt(entry.title);
        const text = await safeDecrypt(entry.contentText);
        remote = {
          title:
            title === null ? "Title unavailable" : title || "Untitled page",
          wordCount: entry.wordCount ?? 0,
          editedAt: entry.updatedAt ? String(entry.updatedAt) : null,
          excerpt: (text ?? "").slice(0, 320),
        };
      } catch (err) {
        console.error(
          `Could not preview the remote version of ${conflict.date}`,
          err,
        );
      }
    }

    return { local, remote };
  },

  /**
   * Resolves one conflict. `remote` adopts the server's version (or the
   * deletion); `local` re-pushes this device's version on top of the server
   * revision, explicitly restoring the entry when it was deleted remotely.
   */
  async resolveConflict(
    date: string,
    choice: "local" | "remote",
    masterKey: CryptoKey,
    localToday: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const conflict = await diaryCacheDB.getConflict(date);
    if (!conflict) {
      return { ok: false, error: "This conflict was already resolved." };
    }

    if (choice === "remote") {
      if (conflict.kind === "deleted") {
        await this.deleteLocalMetadata(date);
        await diaryCacheDB.deleteConflict(date);
        return { ok: true };
      }

      // For an edit conflict, adopt the server's version. If the ciphertext
      // snapshot was not captured (e.g. the session was still locked when the
      // conflict was recorded), fetch it now rather than mistaking it for a
      // deletion.
      let entry: ServerEntryPayload | null = null;
      try {
        if (conflict.serverEntry) {
          entry = JSON.parse(conflict.serverEntry) as ServerEntryPayload;
        } else {
          const res = await getEntryAction(date, localToday);
          const data = res?.success ? res.data : null;
          if (data) {
            entry = {
              date: data.date,
              title: data.title,
              contentHtml: data.contentHtml,
              contentText: data.contentText,
              contentJson:
                typeof data.contentJson === "string"
                  ? data.contentJson
                  : JSON.stringify(data.contentJson ?? {}),
              mood: data.mood,
              wordCount: data.wordCount,
              notebookId: data.notebookId,
              createdAt: data.createdAt,
              updatedAt: data.updatedAt,
              rev: data.rev,
            };
          }
        }
      } catch (err) {
        console.error("Failed to read remote conflict version:", err);
      }

      if (!entry) {
        return {
          ok: false,
          error:
            "The latest version isn't available yet. Try again in a moment.",
        };
      }

      try {
        // The user chose the server version, so the pending local edit is
        // intentionally dropped before ingesting (ingest refuses pending).
        await diaryCacheDB.deleteSyncItem(date);
        await this.ingestServerEntry(entry, masterKey);
      } catch (err) {
        console.error("Failed to apply remote conflict version:", err);
        return {
          ok: false,
          error: "Could not apply the latest version. Please try again.",
        };
      }
      await diaryCacheDB.deleteConflict(date);
      return { ok: true };
    }

    // Keep this device's version.
    const queued = await diaryCacheDB.getSyncItem(date);
    if (!queued) {
      await diaryCacheDB.deleteConflict(date);
      return {
        ok: false,
        error: "The local version is no longer available.",
      };
    }

    let payload: {
      date: string;
      title: string;
      mood: number | null;
      contentHtml: string;
      contentText: string;
      contentJson: unknown;
      wordCount: number;
      notebookId?: string;
    };
    try {
      payload = JSON.parse(await decryptText(queued, masterKey));
    } catch {
      return { ok: false, error: "Could not read the local version." };
    }

    const serverFields = await encryptServerFields(
      {
        title: payload.title,
        contentHtml: payload.contentHtml,
        contentText: payload.contentText,
        contentJson: payload.contentJson,
      },
      { encryptText },
      masterKey,
    );

    const result = await saveEntryAction(
      {
        date: payload.date,
        title: serverFields.title,
        mood: payload.mood,
        contentHtml: serverFields.contentHtml,
        contentText: serverFields.contentText,
        contentJson: serverFields.contentJson,
        wordCount: payload.wordCount,
        notebookId: payload.notebookId,
        baseRev: conflict.serverRev ?? undefined,
        restore: conflict.kind === "deleted",
      },
      localToday,
    );

    if (!(result.success && result.data)) {
      return {
        ok: false,
        error: result.error ?? "Could not save this version. Please try again.",
      };
    }

    await this.removeOfflineSync(date);
    await this.saveLocalMetadata(
      payload.date,
      payload.title,
      payload.contentText,
      payload.wordCount,
      payload.mood,
      result.data.updatedAt,
      masterKey,
      result.data.notebookId,
      result.data.createdAt,
      result.data.rev,
    );
    await diaryCacheDB.deleteConflict(date);
    return { ok: true };
  },
};
