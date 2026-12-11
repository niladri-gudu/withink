import type { SyncIndexRecord, SyncListItem } from "./sync";

/**
 * Framework-neutral sync planning.
 *
 * The web and native clients keep their own stores (IndexedDB / SQLite) and
 * transports (Server Actions / HTTP), but the decision of *what to fetch and
 * what to prune* must be identical on both or they will disagree about the
 * journal. This module owns that decision; adapters only read/write.
 */

/** Do not prune a record that may still be inside replication lag. */
export const DEFAULT_PRUNE_GRACE_MS = 15 * 60 * 1000;

/** Stable fingerprint of the server sync list. Same list → same string. */
export function syncListFingerprint(
  entries: readonly SyncListItem[],
): string {
  return entries.map((entry) => `${entry.date}:${entry.updatedAt}`).join("|");
}

export interface SyncPullPlanInput {
  /** Every `{date, updatedAt}` the server reports. */
  serverEntries: readonly SyncListItem[];
  /** The client's plaintext sync index. */
  localIndex: readonly SyncIndexRecord[];
  /** Dates with queued local edits; never fetched or pruned. */
  pendingDates: Iterable<string>;
  /** Metadata schema version this client writes; older rows are re-fetched. */
  metadataVersion: number;
  nowMs: number;
  /** Override only in tests. */
  pruneGraceMs?: number;
}

export interface SyncPullPlan {
  fingerprint: string;
  /** Server-side dates (diagnostics/tests). */
  serverDates: string[];
  /** Local dates absent from the server and outside the grace window. */
  pruneDates: string[];
  /** Dates to fetch: missing locally or newer on the server. */
  fetchDates: string[];
  /** Server dates carrying a deletion tombstone (diagnostics/tests). */
  deletedDates: string[];
}

/**
 * Mirrors the web pull algorithm exactly:
 *
 * - A pending local edit is authoritative; never fetch or prune it.
 * - A sync-index row written by an older metadata version is treated as
 *   missing, so the entry is fetched once after a format bump.
 * - A local row is pruned only when the server no longer has the date, it is
 *   not pending, its timestamp is parseable, and it is older than the grace
 *   window (a flush can consume its queue item just before the server's list
 *   reflects the write).
 */
export function planSyncPull(input: SyncPullPlanInput): SyncPullPlan {
  const pending = new Set(input.pendingDates);
  const serverByDate = new Map(
    input.serverEntries.map((entry) => [entry.date, entry]),
  );
  const serverDates = new Set(serverByDate.keys());
  const graceMs = input.pruneGraceMs ?? DEFAULT_PRUNE_GRACE_MS;

  const localUpdatedAt = new Map<string, string>();
  for (const row of input.localIndex) {
    localUpdatedAt.set(
      row.date,
      row.v === input.metadataVersion ? row.updatedAt : "",
    );
  }

  const pruneDates: string[] = [];
  const deletedDates: string[] = [];
  for (const entry of input.serverEntries) {
    if (entry.deleted) deletedDates.push(entry.date);
  }

  for (const [date, updatedAt] of localUpdatedAt) {
    if (pending.has(date)) continue;

    // A tombstone is authoritative: the entry was deleted on another device,
    // so drop the local copy immediately instead of waiting out the replication
    // grace window. A pending local edit is preserved for explicit conflict
    // resolution (the push path rejects it rather than resurrecting content).
    const server = serverByDate.get(date);
    if (server?.deleted) {
      pruneDates.push(date);
      continue;
    }

    if (serverDates.has(date)) continue;
    const timestamp = new Date(updatedAt).getTime();
    if (!Number.isFinite(timestamp)) continue;
    if (input.nowMs - timestamp > graceMs) pruneDates.push(date);
  }

  const fetchDates: string[] = [];
  for (const entry of input.serverEntries) {
    if (entry.deleted) continue; // tombstones are never fetched
    if (pending.has(entry.date)) continue;
    const local = localUpdatedAt.get(entry.date);
    if (!local) {
      fetchDates.push(entry.date);
      continue;
    }
    const timestampChanged =
      new Date(entry.updatedAt).getTime() !== new Date(local).getTime();
    // `rev` is a stronger signal than a timestamp: if the server reports a
    // different revision, fetch even when the second-resolution timestamps
    // happen to collide.
    const localRev = input.localIndex.find(
      (row) => row.date === entry.date,
    )?.rev;
    const revChanged =
      typeof entry.rev === "number" &&
      typeof localRev === "number" &&
      entry.rev !== localRev;
    if (timestampChanged || revChanged) {
      fetchDates.push(entry.date);
    }
  }

  return {
    fingerprint: syncListFingerprint(input.serverEntries),
    serverDates: [...serverDates],
    pruneDates,
    fetchDates,
    deletedDates,
  };
}
