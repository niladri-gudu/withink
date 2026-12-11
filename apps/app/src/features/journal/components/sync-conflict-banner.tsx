"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import type { StoredSyncConflict } from "@/lib/diary-cache-db";
import { useEncryption } from "@/providers/encryption-provider";

import { diaryCacheService } from "../services/diary-cache-service";
import { journalSyncService } from "../services/journal-sync-service";
import { ConflictCard } from "./sync-conflict-card";

/**
 * Global conflict surface: every unresolved conflict, each with enough
 * evidence to choose (both versions' title, word count and last edit, plus an
 * in-place text preview). Both versions stay saved until the user resolves.
 *
 * On an editor route the conflict for that date is shown inline by the editor
 * instead, so the floating card never covers the page it is asking about.
 */
export function SyncConflictBanner() {
  const { masterKey } = useEncryption();
  const pathname = usePathname();
  const [conflicts, setConflicts] = React.useState<StoredSyncConflict[]>([]);

  const refresh = React.useCallback(async () => {
    setConflicts(await diaryCacheService.getConflicts());
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    const load = () => {
      void diaryCacheService.getConflicts().then((next) => {
        if (!cancelled) setConflicts(next);
      });
    };
    // Defer the first read out of the effect body (no synchronous cascading
    // render), then reload whenever the sync service reports a flush.
    const timer = setTimeout(load, 0);
    const unsubscribe = journalSyncService.subscribe(load);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  const editorDate = pathname.match(/^\/entries\/([^/]+)$/)?.[1] ?? null;
  const visible = editorDate
    ? conflicts.filter((conflict) => conflict.date !== editorDate)
    : conflicts;

  if (!masterKey || visible.length === 0) return null;

  // Keep the count honest even while the current editor's conflict is
  // rendered inline instead of here.
  const waiting = conflicts.length - visible.length;

  return (
    <div
      role="region"
      aria-label="Editing conflicts"
      // Clear the dock AND the lifted Write action (56px, protruding above the
      // 64px bar) so a conflict's "keep this version" button can never sit
      // under the pen icon.
      className="fixed right-4 bottom-[calc(7rem+env(safe-area-inset-bottom))] left-4 z-50 mx-auto flex max-h-[70vh] max-w-md flex-col gap-2 overflow-y-auto sm:right-6 sm:left-auto sm:w-[28rem]"
    >
      {visible.map((conflict) => (
        <ConflictCard
          key={conflict.date}
          conflict={conflict}
          onResolved={refresh}
        />
      ))}
      {waiting > 0 ? (
        <p className="text-caption text-muted-foreground bg-card/95 border-border rounded-md border px-3 py-2 text-center">
          {waiting} more conflict{waiting === 1 ? "" : "s"} on pages you are not
          viewing.
        </p>
      ) : null}
    </div>
  );
}
