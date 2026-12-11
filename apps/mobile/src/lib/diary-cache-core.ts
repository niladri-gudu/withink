import type {
  LocalStore,
  SaveEntryPayload,
  SaveEntryResult,
  SyncEntryPayload,
  SyncListItem,
} from "@withink/core";
import { SYNC_BULK_LIMIT } from "@withink/core";
import type { Cipher } from "@withink/core/crypto";
import {
  normalizeEditorDocument,
  parseEditorDocument,
} from "@withink/core/document";
import {
  buildCachedMetadata,
  decryptLocalTimeline,
  encryptServerFields,
  LOCAL_METADATA_VERSION,
  purgeLocalEntry,
} from "@withink/core/local-journal";
import { planSyncPull } from "@withink/core/sync-engine";
import type { CachedEntryMetadata } from "@withink/core/timeline";

import type { MasterKey } from "./crypto";

/**
 * Native port of the web's local-first journal cache.
 *
 * The record formats are deliberately identical to the web adapter:
 *
 * - `metadata`  → encrypted JSON `CachedEntryMetadata`
 * - `document`  → encrypted JSON full document
 * - `sync_queue`→ encrypted JSON pending server write
 * - `sync_index`→ plaintext `{date, updatedAt, v}`
 *
 * What to fetch and prune is not decided here — `planSyncPull` in
 * `@withink/core` owns that, so both clients agree on the journal.
 *
 * Dependencies are injected so this module stays free of Expo/React Native
 * imports and runs under Vitest.
 */

/** Shared with the web client so both write the same metadata schema. */
export const METADATA_VERSION = LOCAL_METADATA_VERSION;

export interface DiaryApi {
  getSyncList(): Promise<SyncListItem[]>;
  getEntries(dates: string[]): Promise<SyncEntryPayload[]>;
  saveEntry(payload: SaveEntryPayload): Promise<SaveEntryResult>;
  deleteEntry(date: string): Promise<boolean>;
}

export interface LocalDocument {
  date: string;
  title: string;
  mood: number | null;
  contentHtml: string;
  contentText: string;
  contentJson: unknown;
  notebookId?: string;
}

interface QueuedEntry extends LocalDocument {
  wordCount: number;
  /**
   * Server revision this edit was based on. Captured when the edit is written
   * locally so a push can be rejected if another device saved a newer copy.
   * Absent for a brand-new entry (never synced) and for queue items written
   * before this field existed (migration window: those retain legacy LWW).
   */
  baseRev?: number;
}

/** A queued edit the server refused because it was based on a stale revision. */
export interface SyncConflictReport {
  date: string;
  code: "conflict" | "deleted";
  /** Current server revision (present for `conflict`). */
  serverRev?: number;
  /** Human-readable server reason (never journal content). */
  message: string;
}

export interface SaveEntryLocallyInput {
  date: string;
  title: string;
  contentText: string;
  contentHtml: string;
  contentJson: unknown;
  mood: number | null;
  notebookId?: string;
  createdAt?: string;
  /** Defaults to now; the server timestamp after a push. */
  updatedAt?: string;
}

export interface FlushResult {
  pushed: number;
  failed: number;
  lastError: string | null;
  /** Dates the server rejected as stale/deleted. Their local edits stay queued. */
  conflicts: SyncConflictReport[];
}

export interface PullResult {
  fetched: number;
  pruned: number;
}

export interface SyncResult {
  pushed: number;
  failed: number;
  fetched: number;
  pruned: number;
  lastError: string | null;
  conflicts: SyncConflictReport[];
}

export interface DiaryCacheDeps {
  store: LocalStore;
  api: DiaryApi;
  crypto: Pick<Cipher<MasterKey>, "encryptText" | "decryptText">;
  now: () => number;
  localToday: () => string;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Sync failed.";
}

/**
 * Reads the typed conflict/deleted reason from a rejected push. The shared
 * `SyncRejectedError` carries `code`/`serverRev`; older servers omit `code`,
 * in which case the caller falls back to a generic failure (queue preserved).
 */
function conflictOf(error: unknown): SyncConflictReport | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as {
    date?: unknown;
    code?: unknown;
    serverRev?: unknown;
  };
  if (candidate.code !== "conflict" && candidate.code !== "deleted") {
    return null;
  }
  if (typeof candidate.date !== "string") return null;
  return {
    date: candidate.date,
    code: candidate.code,
    ...(typeof candidate.serverRev === "number"
      ? { serverRev: candidate.serverRev }
      : {}),
    message: describeError(error),
  };
}

export function createDiaryCache(deps: DiaryCacheDeps) {
  const { store, api, crypto, now, localToday } = deps;
  let syncInFlight: Promise<SyncResult> | null = null;
  // Dates with an unresolved revision conflict. The encrypted queue item is
  // kept, but it is not re-pushed on every autosave until the user explicitly
  // resolves it (which deletes the local item through `deleteLocalEntry`).
  const conflictedDates = new Set<string>();

  async function encrypt(value: unknown, key: MasterKey): Promise<string> {
    return await crypto.encryptText(JSON.stringify(value), key);
  }

  async function saveLocalMetadata(
    input: SaveEntryLocallyInput & { updatedAt: string; rev?: number },
    key: MasterKey,
  ): Promise<CachedEntryMetadata> {
    const payload: CachedEntryMetadata = buildCachedMetadata({
      date: input.date,
      title: input.title,
      contentText: input.contentText,
      wordCount: input.contentText.trim()
        ? input.contentText.trim().split(/\s+/).length
        : 0,
      mood: input.mood,
      notebookId: input.notebookId,
      createdAt: input.createdAt,
      updatedAt: input.updatedAt,
    });

    await store.putMetadata(
      input.date,
      await encrypt(payload, key),
    );
    // Persist the revision alongside the timestamp. When a caller does not
    // supply one (older server without `rev`), keep the previously known
    // revision rather than erasing the concurrency token.
    let rev = input.rev;
    if (typeof rev !== "number") {
      rev = (await store.getSyncIndex()).find(
        (record) => record.date === input.date,
      )?.rev;
    }
    const indexRecord = {
      date: input.date,
      updatedAt: input.updatedAt,
      v: METADATA_VERSION,
      ...(typeof rev === "number" ? { rev } : {}),
    };
    await store.putSyncIndex(indexRecord);
    return payload;
  }

  /**
   * Writes the encrypted document, metadata row and pending queue item.
   * The queue item is written last: its presence is the "this edit is not on
   * the server yet" marker, so it must not precede the local data.
   */
  async function saveEntryLocally(
    input: SaveEntryLocallyInput,
    key: MasterKey,
  ): Promise<CachedEntryMetadata> {
    const updatedAt = input.updatedAt ?? new Date(now()).toISOString();
    // Never persist `{}` (or a non-document): empty payloads become the
    // canonical mountable document, matching the web write path.
    const contentJson = normalizeEditorDocument(input.contentJson);

    const document: LocalDocument = {
      date: input.date,
      title: input.title || "",
      mood: input.mood,
      contentHtml: input.contentHtml,
      contentText: input.contentText,
      contentJson,
      notebookId: input.notebookId,
    };
    await store.putDocument(input.date, await encrypt(document, key));

    // Capture the revision this edit is based on BEFORE the write, so a later
    // push cannot silently overwrite a newer server copy. Absent for a brand
    // new entry that has never been pulled.
    const baseRev = (await store.getSyncIndex()).find(
      (record) => record.date === input.date,
    )?.rev;

    const metadata = await saveLocalMetadata(
      { ...input, updatedAt, rev: baseRev },
      key,
    );

    const queued: QueuedEntry = {
      ...document,
      wordCount: metadata.wordCount,
      ...(typeof baseRev === "number" ? { baseRev } : {}),
    };
    await store.putSyncItem(input.date, await encrypt(queued, key));
    return metadata;
  }

  async function getLocalTimeline(key: MasterKey): Promise<CachedEntryMetadata[]> {
    const rows = await store.getAllMetadata();
    // Dates whose stored row could not be decoded. Only these lose their
    // sync-index row: a date missing from a failed read must not be treated as
    // corrupt, or a transient storage error would force a full re-fetch.
    const unreadable = new Set<string>();
    // Shared decode: the reserved memory-index row is skipped before decrypt,
    // undecryptable rows are skipped, and only metadata-shaped rows survive.
    const timeline = await decryptLocalTimeline(rows, crypto, key, {
      onSkip: (rowKey, err) => {
        unreadable.add(rowKey);
        console.error(`Failed to decrypt cached entry for ${rowKey}:`, err);
      },
    });

    // Self-heal (web parity): a row that exists but cannot be decoded must not
    // keep its sync-index timestamp, or the next pull would trust it and never
    // re-fetch. Best-effort — never let this break a readable timeline.
    if (unreadable.size > 0) {
      try {
        await Promise.all(
          [...unreadable].map((date) => store.deleteSyncIndex(date)),
        );
      } catch (err) {
        console.error("Failed to reconcile the local sync index:", err);
      }
    }
    return timeline;
  }

  async function getLocalMetadata(
    date: string,
    key: MasterKey,
  ): Promise<CachedEntryMetadata | null> {
    const encrypted = await store.getMetadata(date);
    if (!encrypted) return null;
    try {
      return JSON.parse(
        await crypto.decryptText(encrypted, key),
      ) as CachedEntryMetadata;
    } catch {
      return null;
    }
  }

  async function getLocalEntry(
    date: string,
    key: MasterKey,
  ): Promise<LocalDocument | null> {
    const encrypted = await store.getDocument(date);
    if (!encrypted) return null;
    try {
      return JSON.parse(await crypto.decryptText(encrypted, key)) as LocalDocument;
    } catch {
      return null;
    }
  }

  async function deleteLocalEntry(date: string): Promise<void> {
    conflictedDates.delete(date);
    await purgeLocalEntry(store, date);
  }

  /**
   * Pushes queued local edits, newest wins. The queue item is consumed with a
   * compare-and-delete so an edit made while the request was in flight stays
   * queued for the next run.
   */
  async function flushQueue(key: MasterKey): Promise<FlushResult> {
    const items = await store.getAllSyncItems();
    let pushed = 0;
    let failed = 0;
    let lastError: string | null = null;
    const conflicts: SyncConflictReport[] = [];

    for (const item of items) {
      // An unresolved conflict keeps its encrypted queue item but is not
      // re-pushed until the user resolves it. Re-pushing would keep hitting
      // the same rejection and could never overwrite the newer server copy.
      if (conflictedDates.has(item.key)) continue;
      try {
        const queued = JSON.parse(
          await crypto.decryptText(item.value, key),
        ) as QueuedEntry;

        // Re-encrypt into the shared server-facing representation.
        const serverFields = await encryptServerFields(
          {
            title: queued.title,
            contentHtml: queued.contentHtml,
            contentText: queued.contentText,
            contentJson: queued.contentJson,
          },
          crypto,
          key,
        );

        const result = await api.saveEntry({
          date: queued.date,
          title: serverFields.title,
          contentHtml: serverFields.contentHtml,
          contentText: serverFields.contentText,
          contentJson: serverFields.contentJson,
          wordCount: queued.wordCount,
          mood: queued.mood,
          notebookId: queued.notebookId,
          // Echo the revision the edit was created against. The server rejects
          // a stale push instead of silently clobbering a newer revision.
          baseRev:
            typeof queued.baseRev === "number" ? queued.baseRev : undefined,
          today: localToday(),
        });

        const current = await store.getSyncItem(item.key);
        if (!current || current === item.value) {
          await store.deleteSyncItem(queued.date);
          conflictedDates.delete(item.key);
          const existing = await getLocalMetadata(queued.date, key);
          await saveLocalMetadata(
            {
              date: queued.date,
              title: queued.title,
              contentText: queued.contentText,
              contentHtml: queued.contentHtml,
              contentJson: queued.contentJson,
              mood: queued.mood,
              notebookId: result.notebookId ?? undefined,
              createdAt: existing?.createdAt,
              updatedAt: result.updatedAt,
              rev: result.rev,
            },
            key,
          );
          pushed++;
        }
      } catch (err) {
        const conflict = conflictOf(err);
        if (conflict) {
          // Both versions survive: the local encrypted edit stays queued and
          // the caller surfaces the typed reason for explicit resolution.
          conflictedDates.add(item.key);
          conflicts.push(conflict);
          lastError = conflict.message;
          failed++;
          console.error(
            `Sync conflict for ${item.key} (${conflict.code}); local edit preserved.`,
          );
          continue;
        }
        failed++;
        lastError = describeError(err);
        console.error(`Failed to flush queued entry ${item.key}:`, err);
      }
    }

    return { pushed, failed, lastError, conflicts };
  }

  async function ingestEntry(
    entry: SyncEntryPayload,
    key: MasterKey,
  ): Promise<void> {
    // Decrypt every field strictly. A partially-corrupt server row must FAIL
    // ingestion (the pull records it as unsynced and retries) rather than
    // overwrite a valid local copy with an empty document — the same rule the
    // web adapter enforces.
    const decryptField = async (
      value: unknown,
      label: string,
    ): Promise<string> => {
      if (value == null || value === "") return "";
      // The injected cipher owns the format: it passes legacy plaintext
      // through unchanged and throws on corrupt ciphertext.
      try {
        return await crypto.decryptText(String(value), key);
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

    let contentJson: unknown = normalizeEditorDocument({});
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
      const doc = parseEditorDocument(parsed);
      if (doc.status === "corrupt") {
        throw new Error(
          `Corrupt contentJson for ${entry.date}; preserving local copy`,
        );
      }
      contentJson = doc.doc;
    }

    // The user may have started editing while the fetch was in flight.
    if (await store.getSyncItem(entry.date)) return;

    const document: LocalDocument = {
      date: entry.date,
      title,
      mood: entry.mood,
      contentHtml,
      contentText,
      contentJson,
      notebookId: entry.notebookId ?? undefined,
    };
    await store.putDocument(entry.date, await encrypt(document, key));
    await saveLocalMetadata(
      {
        date: entry.date,
        title,
        contentText,
        contentHtml,
        contentJson,
        mood: entry.mood,
        notebookId: entry.notebookId ?? undefined,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        rev: entry.rev,
      },
      key,
    );
  }

  async function pullFromServer(key: MasterKey): Promise<PullResult> {
    const [manifest, queued] = await Promise.all([
      api.getSyncList(),
      store.getAllSyncItems(),
    ]);
    const pending = new Set(queued.map((item) => item.key));

    let localIndex = await store.getSyncIndex();
    if (localIndex.length === 0) {
      // Devices that cached entries before the index existed: derive it once
      // from the encrypted metadata instead of re-fetching the journal.
      const timeline = await getLocalTimeline(key);
      for (const entry of timeline) {
        await store.putSyncIndex({
          date: entry.date,
          updatedAt: entry.updatedAt,
          v: entry.v,
        });
      }
      localIndex = await store.getSyncIndex();
    }

    const plan = planSyncPull({
      serverEntries: manifest,
      localIndex,
      pendingDates: pending,
      metadataVersion: METADATA_VERSION,
      nowMs: now(),
    });

    let pruned = 0;
    for (const date of plan.pruneDates) {
      // Re-check immediately before deleting: an edit started during this
      // pull must not lose its queue item or local copy.
      if (await store.getSyncItem(date)) continue;
      await deleteLocalEntry(date);
      pruned++;
    }

    let fetched = 0;
    for (let i = 0; i < plan.fetchDates.length; i += SYNC_BULK_LIMIT) {
      const chunk = plan.fetchDates.slice(i, i + SYNC_BULK_LIMIT);
      let entries: SyncEntryPayload[] = [];
      try {
        entries = await api.getEntries(chunk);
      } catch (err) {
        console.error("Failed to fetch entry batch:", err);
        continue;
      }
      const byDate = new Map(entries.map((entry) => [entry.date, entry]));
      for (const date of chunk) {
        const entry = byDate.get(date);
        if (!entry) continue;
        try {
          await ingestEntry(entry, key);
          fetched++;
        } catch (err) {
          console.error(`Failed to ingest entry ${date}:`, err);
        }
      }
    }

    // Backfill the revision for entries whose content did not change (so they
    // were not re-fetched) but whose local sync index predates `rev`. This is
    // what lets an already-cached entry echo its current revision on the next
    // edit instead of falling back to last-write-wins.
    const toFetch = new Set(plan.fetchDates);
    const localDates = new Set(localIndex.map((record) => record.date));
    for (const entry of manifest) {
      if (entry.deleted || pending.has(entry.date)) continue;
      if (toFetch.has(entry.date)) continue;
      if (typeof entry.rev !== "number") continue;
      if (!localDates.has(entry.date)) continue;
      await store.putSyncIndex({
        date: entry.date,
        updatedAt: entry.updatedAt,
        v: METADATA_VERSION,
        rev: entry.rev,
      });
    }

    return { fetched, pruned };
  }

  /** Fetches one entry when the editor opens a date the device has not seen. */
  async function fetchEntryIfMissing(
    date: string,
    key: MasterKey,
  ): Promise<LocalDocument | null> {
    const local = await getLocalEntry(date, key);
    if (local) return local;

    try {
      const entries = await api.getEntries([date]);
      const entry = entries.find((item) => item.date === date);
      if (entry) await ingestEntry(entry, key);
    } catch (err) {
      console.error(`Failed to fetch entry ${date}:`, err);
    }
    return await getLocalEntry(date, key);
  }

  /**
   * Full reconciliation: push first (local is authoritative for pending
   * dates), then pull server changes that newer-than-local. Single-flight so
   * an unlock and a pull-to-refresh cannot interleave.
   */
  function sync(key: MasterKey): Promise<SyncResult> {
    if (syncInFlight) return syncInFlight;
    const run = (async (): Promise<SyncResult> => {
      const flush = await flushQueue(key);
      let pull: PullResult = { fetched: 0, pruned: 0 };
      try {
        pull = await pullFromServer(key);
      } catch (err) {
        return {
          pushed: flush.pushed,
          failed: flush.failed,
          fetched: 0,
          pruned: 0,
          lastError: flush.lastError ?? describeError(err),
          conflicts: flush.conflicts,
        };
      }
      return {
        pushed: flush.pushed,
        failed: flush.failed,
        ...pull,
        lastError: flush.lastError,
        conflicts: flush.conflicts,
      };
    })();
    syncInFlight = run;
    return run.finally(() => {
      if (syncInFlight === run) syncInFlight = null;
    });
  }

  async function pendingCount(): Promise<number> {
    return (await store.getAllSyncItems()).length;
  }

  /** Deletes the entry on the server, then purges every local copy. */
  async function deleteEntry(date: string): Promise<void> {
    await api.deleteEntry(date);
    await deleteLocalEntry(date);
  }

  return {
    saveEntryLocally,
    getLocalTimeline,
    getLocalMetadata,
    getLocalEntry,
    fetchEntryIfMissing,
    flushQueue,
    pullFromServer,
    ingestEntry,
    sync,
    pendingCount,
    deleteEntry,
    deleteLocalEntry,
  };
}

export type DiaryCache = ReturnType<typeof createDiaryCache>;
