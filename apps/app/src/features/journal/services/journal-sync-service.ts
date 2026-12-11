import { indexedDbLocalStore } from "@/lib/local-store";

import { diaryCacheService } from "./diary-cache-service";

export type SyncState = "synced" | "pending" | "blocked";

/** A terminal cloud rejection for a date, with the user-facing reason. */
export interface SyncBlockedInfo {
  reason: string;
  code: string;
}

/**
 * Coordinates background cloud sync for the local-first journal.
 *
 * Entries are written to the encrypted IndexedDB store the moment the user
 * types (see `use-auto-save`); this service is responsible for reconciling
 * that local store with the cloud in the background:
 *
 * 1. Push — drains the pending sync queue (local is authoritative while a
 *    date is pending, last-write-wins).
 * 2. Pull — fetches cloud changes that are newer than local, never
 *    overwriting locally-pending edits.
 *
 * Runs are single-flight and coalesced: rapid triggers (one per autosave)
 * collapse into at most one in-flight run plus one follow-up run.
 */
export class JournalSyncService {
  private pendingDates = new Set<string>();
  /**
   * Dates the server rejected terminally for the current payload. They stay
   * queued (the encrypted writing is never discarded), but they are no longer
   * re-sent on every tick and are presented as "Not saved to cloud" instead
   * of "Syncing". A new local edit or an explicit retry clears the block.
   */
  private blockedDates = new Map<string, SyncBlockedInfo>();
  private version = 0;
  private listeners = new Set<() => void>();
  private running = false;
  private pullQueued = false;
  private workQueued = false;
  private lastSyncedAt: number | null = null;
  /**
   * True when the encrypted queue could not be read. An unreadable queue is
   * "unknown", never "empty": defaulting a date to "synced" here let the UI
   * announce a cloud save while the edit was still sitting in IndexedDB.
   */
  private queueReadFailed = false;

  constructor() {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem("withink-last-synced-at");
      const parsed = raw ? Number(raw) : NaN;
      if (Number.isFinite(parsed)) this.lastSyncedAt = parsed;
    } catch {
      // Private mode / quota: status falls back to "not synced yet".
    }
  }

  getPendingCount(): number {
    return this.pendingDates.size;
  }

  getLastSyncedAt(): number | null {
    return this.lastSyncedAt;
  }

  /** How many dates are waiting on an explicit retry after a terminal reject. */
  getBlockedCount(): number {
    return this.blockedDates.size;
  }

  /** Records a successful background or manual sync and notifies subscribers. */
  markSynced(): void {
    this.lastSyncedAt = Date.now();
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          "withink-last-synced-at",
          String(this.lastSyncedAt),
        );
      } catch {
        // Status is best-effort.
      }
    }
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): number {
    return this.version;
  }

  getStatus(date: string): SyncState {
    if (this.blockedDates.has(date)) return "blocked";
    // Unknown queue state must present as pending, not as a cloud save.
    if (this.queueReadFailed) return "pending";
    return this.pendingDates.has(date) ? "pending" : "synced";
  }

  /** True when the local queue could not be read, so sync state is unknown. */
  isQueueStateUnknown(): boolean {
    return this.queueReadFailed;
  }

  /** The terminal rejection for a date, if it is currently blocked. */
  getBlockedInfo(date: string): SyncBlockedInfo | null {
    return this.blockedDates.get(date) ?? null;
  }

  /**
   * Marks a date as pending cloud sync so the UI can react instantly (before
   * the background push round-trip completes). A fresh local write is a new
   * payload, so it lifts any prior terminal block and gets one honest retry.
   */
  markPending(date: string): void {
    const wasBlocked = this.blockedDates.delete(date);
    if (this.pendingDates.has(date)) {
      if (wasBlocked) this.emit();
      return;
    }
    this.pendingDates.add(date);
    this.emit();
  }

  /** Clears every terminal block (e.g. the user pressed "Sync now"/"Retry"). */
  clearBlocked(): void {
    if (this.blockedDates.size === 0) return;
    this.blockedDates.clear();
    this.emit();
  }

  /**
   * Push-only sync. Called after every local autosave; cheap when the queue is
   * empty, so it is safe to fire on every keystroke-debounce.
   */
  requestPush(masterKey: CryptoKey): Promise<void> {
    return this.request(masterKey, false);
  }

  /**
   * Full push + pull reconciliation. Called on unlock, network recovery, tab
   * visibility, and the periodic background interval.
   */
  requestSync(masterKey: CryptoKey): Promise<void> {
    return this.request(masterKey, true);
  }

  /**
   * Explicit user retry for dates the server rejected terminally. Lifts the
   * hold for one run and re-attempts the latest local payload (useful after
   * a plan upgrade or re-sign-in). The encrypted queue item is untouched.
   */
  retryBlocked(masterKey: CryptoKey): Promise<void> {
    this.clearBlocked();
    return this.requestSync(masterKey);
  }

  private request(masterKey: CryptoKey, wantsPull: boolean): Promise<void> {
    if (wantsPull) this.pullQueued = true;
    this.workQueued = true;
    if (this.running) return Promise.resolve();
    this.running = true;
    return this.runLoop(masterKey);
  }

  private async runLoop(masterKey: CryptoKey): Promise<void> {
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        // Drop queued work while offline — it is re-triggered on `online`,
        // tab visibility, and the periodic interval.
        this.workQueued = false;
        this.pullQueued = false;
        await this.refreshState();
        return;
      }

      this.workQueued = false;

      const { getLocalDateString } = await import("@/lib/utils/date");
      const localToday = getLocalDateString();

      // 1. Push pending local edits to the cloud first. Dates already blocked
      //    are held back: their encrypted queue item is intact, but re-sending
      //    a payload the server has terminally rejected would be a silent
      //    infinite retry and keep the UI claiming progress.
      const push = await diaryCacheService.flushOfflineSyncQueue(
        masterKey,
        localToday,
        { hold: new Set(this.blockedDates.keys()) },
      );
      if (push.readFailed && !this.queueReadFailed) {
        // The queue could not be read: stop reporting any date as synced.
        this.queueReadFailed = true;
        this.emit();
      }

      // 2. Pull remote changes in the background (never overwrites pending).
      let pullOk = true;
      if (this.pullQueued) {
        this.pullQueued = false;
        pullOk = await diaryCacheService.syncDiaryCache(masterKey, localToday);
      }

      // Record terminal rejections so the readout can explain them honestly.
      const rejected = push.rejected ?? [];
      let stateChanged = false;
      for (const item of rejected) {
        const prior = this.blockedDates.get(item.date);
        if (
          !prior ||
          prior.reason !== item.reason ||
          prior.code !== item.code
        ) {
          this.blockedDates.set(item.date, {
            reason: item.reason,
            code: item.code,
          });
          stateChanged = true;
        }
      }
      // A transient failure (or a successful/conflicted flush) is not terminal:
      // let it fall back to "pending"/"synced" so a locked session or network
      // blip never masquerades as a permanent failure.
      for (const date of [
        ...push.failed,
        ...push.succeeded,
        ...(push.conflicted ?? []),
      ]) {
        if (this.blockedDates.delete(date)) stateChanged = true;
      }

      await this.refreshState();
      if (stateChanged) this.emit();
      // A conflict is not a loss: both versions are preserved and the UI is
      // notified. Only a clean flush/pull with nothing left queued counts as
      // "synced".
      const conflicted = push.conflicted ?? [];
      if (conflicted.length > 0) this.emit();
      const queueDrained = this.pendingDates.size === 0;
      if (
        !push.readFailed &&
        push.failed.length === 0 &&
        rejected.length === 0 &&
        conflicted.length === 0 &&
        pullOk &&
        queueDrained
      ) {
        this.markSynced();
      }
    } catch (err) {
      console.error("Journal background sync failed:", err);
    } finally {
      this.running = false;
      if (this.workQueued || this.pullQueued) {
        this.workQueued = false;
        void this.request(masterKey, this.pullQueued);
      }
    }
  }

  private async refreshState(): Promise<void> {
    let items: { key: string; value: string }[];
    try {
      items = await indexedDbLocalStore.getAllSyncItems();
    } catch (err) {
      // Unknown queue state: keep the previous picture rather than reporting
      // "nothing pending" and claiming the journal is synced.
      if (!this.queueReadFailed) {
        this.queueReadFailed = true;
        this.emit();
      }
      throw err;
    }
    const wasUnknown = this.queueReadFailed;
    this.queueReadFailed = false;
    const pending = new Set(items.map((item) => item.key));
    const changed =
      wasUnknown ||
      pending.size !== this.pendingDates.size ||
      [...pending].some((date) => !this.pendingDates.has(date));
    if (changed) {
      this.pendingDates = pending;
      this.emit();
    }
  }

  private emit(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}

export const journalSyncService = new JournalSyncService();
