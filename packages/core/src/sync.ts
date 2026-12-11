import type { NotebookSummary } from "./types";

/** Max dates per sync request; mirrors the server's `$in` bound. */
export const SYNC_BULK_LIMIT = 50;

export interface SyncListItem {
  date: string;
  updatedAt: string;
  /**
   * Monotonic server revision for this entry. Every successful write (save or
   * delete) increments it. Clients echo the revision their edit was based on
   * so the server can reject a write that would clobber a newer one.
   * Optional for compatibility with older servers/manifests; absent = unknown.
   */
  rev?: number;
  /**
   * True when the server holds a deletion tombstone for this date. The client
   * must remove its local copy (a deletion on another device) and never
   * re-create the entry unless the user explicitly restores it.
   */
  deleted?: boolean;
}

/** Plaintext sync-index row (date + server timestamp + schema version). */
export interface SyncIndexRecord {
  date: string;
  updatedAt: string;
  v: number;
  /** Last server revision this client observed for the date. */
  rev?: number;
}

/**
 * Full entry as the client receives it. Content fields are ciphertext for
 * zero-knowledge accounts and are never inspected by the server or API client.
 */
export interface SyncEntryPayload {
  date: string;
  title: string;
  contentHtml: string;
  contentText: string;
  contentJson: string;
  wordCount: number;
  mood: number | null;
  notebookId: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Server revision this ciphertext snapshot is at. Clients store it as the
   * `baseRev` of their next edit, so a stale push is rejected. Optional for
   * compatibility with older servers that did not return a revision.
   */
  rev?: number;
}

export interface SaveEntryPayload {
  date: string;
  title: string;
  contentHtml: string;
  contentText: string;
  contentJson: string;
  wordCount: number;
  mood: number | null;
  /** Filing target for NEW entries; the server re-validates ownership. */
  notebookId?: string;
  /**
   * The `updatedAt` this client last saw for the entry. Retained for older
   * clients; `baseRev` is the authoritative concurrency token.
   */
  baseUpdatedAt?: string;
  /**
   * The server revision this client's edit is based on. When provided, the
   * server performs an optimistic concurrency check and rejects the write if a
   * newer revision (or a deletion tombstone) exists. Absent on a brand-new
   * local entry that has never been synced.
   */
  baseRev?: number;
  /**
   * Explicit restoration of a tombstoned entry. Never implied by a normal
   * save — a stale queued edit must not resurrect deleted content.
   */
  restore?: boolean;
  /** Viewer-local today, used for the backfill window. */
  today: string;
}

export interface SaveEntryResult {
  date: string;
  updatedAt: string;
  notebookId: string | null;
  /** New server revision after this write. */
  rev?: number;
}

/** Why a single pushed entry was rejected. Stable, client-facing codes. */
export type SyncPushRejectionCode = "conflict" | "deleted" | "invalid";

export interface SyncPushRejection {
  date: string;
  reason: string;
  /** Machine-readable reason; Omitted for pre-Phase-4B servers. */
  code?: SyncPushRejectionCode;
  /** Current server revision (present for `conflict`). */
  serverRev?: number;
}

export interface SyncPushResult {
  saved: SaveEntryResult[];
  rejected: SyncPushRejection[];
}

/**
 * Transport contract the sync engine talks to. The web implementation can
 * wrap the existing Server Actions; the native implementation wraps the HTTP
 * API (`@withink/api-client`). The engine itself never imports either.
 */
export interface RemoteApi {
  getSyncList(): Promise<SyncListItem[]>;
  getEntries(dates: string[]): Promise<SyncEntryPayload[]>;
  saveEntry(payload: SaveEntryPayload): Promise<SaveEntryResult>;
  deleteEntry(date: string): Promise<boolean>;
  getNotebooks(): Promise<NotebookSummary[]>;
}
