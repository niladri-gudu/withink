"use client";

import { useSyncExternalStore } from "react";

import {
  journalSyncService,
  type SyncBlockedInfo,
  type SyncState,
} from "../services/journal-sync-service";

/**
 * Reactively reports whether the given date is pending cloud sync.
 * Re-renders whenever the sync service notifies (background push/pull cycles).
 */
export function useSyncStatus(date: string): SyncState {
  useSyncExternalStore(
    (listener) => journalSyncService.subscribe(listener),
    () => journalSyncService.getSnapshot(),
    () => journalSyncService.getSnapshot(),
  );
  return journalSyncService.getStatus(date);
}

/**
 * The reason a date was terminally rejected by the cloud, if it currently is.
 * Kept separate from `useSyncStatus` so callers that only need the state do not
 * re-render on reason text changes.
 */
export function useSyncBlockedInfo(date: string): SyncBlockedInfo | null {
  useSyncExternalStore(
    (listener) => journalSyncService.subscribe(listener),
    () => journalSyncService.getSnapshot(),
    () => journalSyncService.getSnapshot(),
  );
  return journalSyncService.getBlockedInfo(date);
}

export interface JournalSyncSummary {
  pendingCount: number;
  /** Dates terminally rejected by the cloud until the user retries. */
  blockedCount: number;
  lastSyncedAt: number | null;
  /** True when the encrypted queue could not be read, so sync is unknown. */
  queueUnknown: boolean;
}

/** Account-wide sync summary for the Settings card / status UI. */
export function useJournalSyncSummary(): JournalSyncSummary {
  useSyncExternalStore(
    (listener) => journalSyncService.subscribe(listener),
    () => journalSyncService.getSnapshot(),
    () => 0,
  );
  return {
    pendingCount: journalSyncService.getPendingCount(),
    blockedCount: journalSyncService.getBlockedCount(),
    lastSyncedAt: journalSyncService.getLastSyncedAt(),
    queueUnknown: journalSyncService.isQueueStateUnknown(),
  };
}
