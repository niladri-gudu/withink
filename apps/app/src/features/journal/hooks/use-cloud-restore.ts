"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";

import { diaryCacheDB } from "@/lib/diary-cache-db";
import { safeStorage } from "@/lib/safe-storage";
import { getLocalDateString } from "@/lib/utils/date";

import { getEntryAction } from "../actions/entry-actions";
import { diaryCacheService } from "../services/diary-cache-service";

/**
 * Explicit recovery for an UNREADABLE local copy: replace it with the verified
 * cloud copy. Safe by construction:
 *  - refuses when a local edit is queued (would discard pending work),
 *  - keeps the old encrypted blob as a backup before writing anything,
 *  - only runs after the reader confirms in a dialog,
 *  - never decrypts server-side and never sends plaintext anywhere.
 */
export function useCloudRestore({
  date,
  masterKey,
  onRestored,
}: {
  date: string;
  masterKey: CryptoKey | null;
  /** Re-run the load after a successful restore. */
  onRestored: () => void;
}) {
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const restoreFromCloud = useCallback(async () => {
    if (!masterKey) return;
    setRestoring(true);
    try {
      const pending = await diaryCacheDB.getSyncItem(date).catch(() => null);
      if (pending) {
        toast.error(
          "You have unsaved changes on this device. Try again instead — restoring now could discard them.",
        );
        return;
      }
      const res = await getEntryAction(date, getLocalDateString());
      if (!res.success || !res.data) {
        toast.error("No cloud copy is available for this page.");
        return;
      }
      // Preserve the unreadable local ciphertext (still encrypted) first.
      const existing = await diaryCacheDB.getDocument(date).catch(() => null);
      if (existing) safeStorage.setItem(`withink-doc-backup:${date}`, existing);

      const entry = res.data;
      await diaryCacheService.ingestServerEntry(
        {
          date: entry.date,
          title: entry.title,
          contentHtml: entry.contentHtml,
          contentText: entry.contentText,
          contentJson: entry.contentJson as string,
          mood: entry.mood,
          wordCount: entry.wordCount,
          notebookId: entry.notebookId,
          createdAt: entry.createdAt,
          updatedAt: entry.updatedAt,
          rev: entry.rev,
        },
        masterKey,
      );
      toast.success("Restored this page from your cloud copy.");
      onRestored();
    } catch (err) {
      console.error("Restore from cloud failed:", err);
      toast.error(
        "We couldn't restore this page. Your saved content is unchanged.",
      );
    } finally {
      setRestoring(false);
      setRestoreOpen(false);
    }
  }, [date, masterKey, onRestored]);

  return {
    restoreOpen,
    setRestoreOpen,
    restoring,
    restoreFromCloud,
  };
}
