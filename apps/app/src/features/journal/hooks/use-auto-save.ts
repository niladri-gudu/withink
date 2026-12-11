import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { getLocalDateString } from "@/lib/utils/date";
import { countWords } from "@/lib/utils/text";
import { useEncryption } from "@/providers/encryption-provider";

import { saveEntryAction } from "../actions/entry-actions";
import { diaryCacheService } from "../services/diary-cache-service";
import { normalizeEditorDocument } from "../services/editor-document";
import { journalSyncService } from "../services/journal-sync-service";

export type SaveStatus =
  | "idle"
  | "saving"
  | "saved"
  | "offline"
  | "error"
  | "locked"
  /**
   * The editor could not establish a safe baseline (failed load / unknown
   * entry state), so nothing is being written. Kept distinct from "error" so
   * the readout never promises an automatic retry that will not happen.
   */
  | "blocked";

export interface AutoSaveData {
  date: string;
  title: string;
  mood: number | null;
  contentHtml: string;
  contentText: string;
  contentJson: unknown;
  /**
   * Notebook filing target. Deliberately NOT part of `isDataDirty`: moving
   * an existing entry between notebooks is an explicit server action, so a
   * change here never arms autosave — this field only rides along so NEW
   * entries are filed correctly.
   */
  notebookId?: string;
}

type PersistOutcome = "saved" | "locked" | "error" | "blocked";

const SAVE_TIMEOUT_MS = 25_000;
const IDLE_RESET_MS = 2_000;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 60_000;
const LOCKED_RETRY_MS = 30_000;

function isDataDirty(a: AutoSaveData, b: AutoSaveData): boolean {
  // Compare the serialized string fields only — they change on every edit
  // (html even for pure formatting changes) and are far cheaper than a full
  // JSON.stringify of the ProseMirror tree on every keystroke.
  return (
    a.date !== b.date ||
    a.title !== b.title ||
    a.mood !== b.mood ||
    a.contentHtml !== b.contentHtml ||
    a.contentText !== b.contentText
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Request timed out")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function useAutoSave(
  data: AutoSaveData,
  debounceMs = 1500,
  enabled = true,
  /**
   * Persistence safety gate, separate from the UI `enabled` flag. The editor
   * only sets this true once it has a definitive, decrypted resolution for the
   * date (existing or confirmed-empty). `persist()` refuses all writes when it
   * is false, so a failed decrypt/fetch can never enqueue a blank overwrite
   * even if some future caller wrongly enables the editor.
   */
  safeToWrite = enabled,
  /**
   * Reads the live editor synchronously at the moment the page is hidden.
   * `data` only updates after the editor's own snapshot debounce (400ms) plus
   * a React commit, so an abrupt close can otherwise persist content that is
   * up to ~1.9s stale. Returning the current document here keeps the durable
   * local write caught up to the last keystroke.
   */
  getLiveData?: () => AutoSaveData | null,
) {
  const queryClient = useQueryClient();
  const { isClientEncrypted, masterKey } = useEncryption();
  const [status, setStatus] = useState<SaveStatus>("idle");

  // Always-current payload + configuration for async closures
  const latestDataRef = useRef(data);
  const enabledRef = useRef(enabled);
  const safeToWriteRef = useRef(safeToWrite);
  const getLiveDataRef = useRef(getLiveData);

  // Newest payload of the PREVIOUS render. When the date changes, React has
  // already replaced `latestDataRef` with the new date's data — this keeps
  // the old date's last known content around long enough to flush it.
  const prevDataRef = useRef<AutoSaveData>(data);
  const pendingFlushRef = useRef<AutoSaveData | null>(null);

  // Single-flight state machine
  const baselineRef = useRef<AutoSaveData | null>(null);
  const lastDateRef = useRef(data.date);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const retryAttemptRef = useRef(0);
  const unmountedRef = useRef(false);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflightSaveRef = useRef<Promise<void> | null>(null);

  // Latest-callback refs so timers/effects always invoke the most recent closure
  // (e.g. after the master key changes on unlock) without re-binding listeners.
  const runSaveRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const scheduleSaveRef = useRef<() => void>(() => {});
  const flushStaleDateEditsRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (prevDataRef.current.date !== data.date) {
      // The date is switching: capture the previous date's newest payload
      // (including keystrokes still inside the debounce windows) so the
      // state reset below can flush it instead of dropping it.
      pendingFlushRef.current = prevDataRef.current;
    }
    prevDataRef.current = data;
    latestDataRef.current = data;
  }, [data]);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  useEffect(() => {
    safeToWriteRef.current = safeToWrite;
  }, [safeToWrite]);

  useEffect(() => {
    getLiveDataRef.current = getLiveData;
  }, [getLiveData]);

  const clearDebounceTimer = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

  const clearRetryTimer = () => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

  const clearIdleTimer = () => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  };

  const clearAllTimers = () => {
    clearDebounceTimer();
    clearRetryTimer();
    clearIdleTimer();
  };

  const scheduleIdleReset = () => {
    clearIdleTimer();
    idleTimerRef.current = setTimeout(() => {
      if (!dirtyRef.current && !savingRef.current) {
        setStatus("idle");
      }
    }, IDLE_RESET_MS);
  };

  const persist = async (payload: AutoSaveData): Promise<PersistOutcome> => {
    // Data-integrity gate: this write path is only open once the editor has a
    // definitive, decrypted resolution for the date. A failed decrypt/fetch
    // leaves this false, so no blank document can ever be persisted or queued.
    if (!safeToWriteRef.current) {
      return "blocked";
    }

    // Defence in depth: never persist or enqueue `{}`. Empty content becomes
    // the canonical empty document, so a reload always mounts cleanly.
    payload = {
      ...payload,
      contentJson: normalizeEditorDocument(payload.contentJson),
    };

    const userLocalToday = getLocalDateString();
    const wordCount = countWords(payload.contentText);

    // Security: never send plaintext when encryption is enabled but key is missing
    if (isClientEncrypted && !masterKey) {
      return "locked";
    }

    // Local-first: write to the encrypted local store, then sync to the cloud
    // in the background. The entry is safe the moment it lands locally.
    // (The encrypted path returns below and encrypts inside the cache/queue
    // writers, so no field is encrypted twice here.)
    if (isClientEncrypted && masterKey) {
      try {
        // One atomic encrypted write (metadata + document + queue + index).
        // When this resolves the edit is durable locally even if the tab is
        // killed before the cloud push completes.
        await diaryCacheService.persistLocalEntryDurably({
          date: payload.date,
          title: payload.title,
          mood: payload.mood,
          contentHtml: payload.contentHtml,
          contentText: payload.contentText,
          contentJson: payload.contentJson,
          wordCount,
          notebookId: payload.notebookId,
          masterKey,
          savedAt: new Date(),
        });
      } catch (err) {
        console.error("Auto-save local persist failed:", err);
        return "error";
      }
      journalSyncService.markPending(payload.date);
      void journalSyncService.requestPush(masterKey);
      return "saved";
    }

    // Legacy path (no client encryption): direct network save.
    try {
      const result = await withTimeout(
        saveEntryAction(
          {
            date: payload.date,
            title: payload.title,
            mood: payload.mood,
            contentHtml: payload.contentHtml,
            contentText: payload.contentText,
            contentJson: payload.contentJson,
            wordCount,
            notebookId: payload.notebookId,
          },
          userLocalToday,
        ),
        SAVE_TIMEOUT_MS,
      );

      if (result.success && result.data) {
        return "saved";
      }

      if (result.error === "Locked") {
        return "locked";
      }

      return "error";
    } catch (err) {
      console.warn("Failed to reach server, will retry:", err);
      return "error";
    }
  };

  const runSave = async () => {
    if (savingRef.current) {
      pendingRef.current = true;
      return;
    }
    if (
      !enabledRef.current ||
      !safeToWriteRef.current ||
      !dirtyRef.current ||
      !baselineRef.current
    )
      return;

    // Security: never attempt a save when encryption is enabled but the key is missing
    if (isClientEncrypted && !masterKey) {
      if (!unmountedRef.current) setStatus("locked");
      return;
    }

    savingRef.current = true;
    if (!unmountedRef.current) setStatus("saving");

    // Clear debounce timer since we're now actually saving
    clearDebounceTimer();

    const payload = { ...latestDataRef.current };
    // Reset retry counter on a fresh save attempt (not a retry)
    retryAttemptRef.current = 0;

    const exec = (async () => {
      try {
        const outcome = await persist(payload);

        if (outcome === "saved") {
          if (payload.date === lastDateRef.current) {
            // Only the current date's save may touch the session baseline: a
            // save for a previous date completing after navigation must not
            // arm the new date's dirty state with mixed content.
            baselineRef.current = payload;
            // If the user typed while this save was in flight, keep it dirty
            // so the follow-up save (or the pending debounce) persists the
            // newest content.
            dirtyRef.current = isDataDirty(latestDataRef.current, payload);
          } else {
            // A save for a previous date completing after navigation must not
            // clear the NEW date's dirty flag — that would silently drop edits
            // typed while the old save was in flight.
          }
          retryAttemptRef.current = 0;
          if (!unmountedRef.current) {
            setStatus("saved");
            scheduleIdleReset();
            // Cheap for encrypted accounts now: saveLocalMetadata updated the
            // in-memory timeline in place, so this refetch slices that array
            // instead of re-reading and decrypting every IndexedDB record.
            queryClient.invalidateQueries({ queryKey: ["entries"] });
          }
        } else if (outcome === "blocked") {
          // Not safe to write (failed load / unknown entry state). Keep the
          // payload dirty and do NOT retry on a timer: the shell re-arms the
          // save once a safe resolution lands. Say so — an idle readout here
          // left the writer with no signal that nothing was being saved.
          if (!unmountedRef.current) setStatus("blocked");
        } else if (outcome === "locked") {
          // Keep dirty so we retry once the session is unlocked again.
          if (!unmountedRef.current) {
            setStatus("locked");
            clearRetryTimer();
            retryTimerRef.current = setTimeout(() => {
              void runSaveRef.current();
            }, LOCKED_RETRY_MS);
          }
        } else {
          // Local persist failure (encrypted) or server error (legacy): keep
          // dirty and retry with capped exponential backoff.
          if (!unmountedRef.current) {
            setStatus("error");
            retryAttemptRef.current += 1;
            const delay = Math.min(
              RETRY_BASE_MS * 2 ** Math.max(retryAttemptRef.current - 1, 0),
              RETRY_MAX_MS,
            );
            clearRetryTimer();
            retryTimerRef.current = setTimeout(() => {
              void runSaveRef.current();
            }, delay);
          }
        }
      } finally {
        savingRef.current = false;
        inflightSaveRef.current = null;
        if (pendingRef.current) {
          pendingRef.current = false;
          void runSaveRef.current();
        }
      }
    })();
    inflightSaveRef.current = exec;
  };

  const scheduleSave = () => {
    clearDebounceTimer();
    clearRetryTimer();
    // Reset retry counter when the user makes new changes
    retryAttemptRef.current = 0;
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      void runSaveRef.current();
    }, debounceMs);
  };

  // Flush unsaved edits belonging to the PREVIOUS date before the state reset
  // drops them. Local-first persist keyed by the old date — it never blocks
  // navigation on a network round-trip. Waits out any in-flight save first so
  // two write chains never race the same date's stores.
  const flushStaleDateEdits = () => {
    const stale = pendingFlushRef.current;
    pendingFlushRef.current = null;
    if (
      !stale ||
      !dirtyRef.current ||
      !enabledRef.current ||
      !safeToWriteRef.current
    )
      return;

    void (async () => {
      const inflight = inflightSaveRef.current;
      if (inflight) await inflight.catch(() => {});
      try {
        const outcome = await persist(stale);
        if (outcome === "error") {
          console.warn(`Failed to flush pending edits for ${stale.date}`);
        }
      } catch (err) {
        console.error(`Failed to flush pending edits for ${stale.date}:`, err);
      }
    })();
  };

  // Keep the latest closures available to timers and effects.
  useEffect(() => {
    runSaveRef.current = runSave;
    scheduleSaveRef.current = scheduleSave;
    flushStaleDateEditsRef.current = flushStaleDateEdits;
  });

  // Establish/reset the baseline and track dirtiness
  useEffect(() => {
    if (data.date !== lastDateRef.current) {
      // Persist the previous date's pending edits BEFORE resetting state —
      // clearing timers here used to silently drop up to ~1.9s of typing
      // (debounce + snapshot windows) from both local store and cloud.
      flushStaleDateEditsRef.current();
      lastDateRef.current = data.date;
      baselineRef.current = null;
      dirtyRef.current = false;
      pendingRef.current = false;
      retryAttemptRef.current = 0;
      clearAllTimers();
      if (!unmountedRef.current) setStatus("idle");
    }

    if (!enabled || !baselineRef.current) {
      if (enabled) {
        baselineRef.current = { ...data };
        dirtyRef.current = false;
      }
      return;
    }

    if (isDataDirty(data, baselineRef.current)) {
      dirtyRef.current = true;
      scheduleSaveRef.current();
    } else {
      dirtyRef.current = false;
      clearDebounceTimer();
      clearRetryTimer();
    }
  }, [data, enabled, debounceMs]);

  // Flush any in-flight debounce when the tab is hidden or the page unloads.
  // The live editor is read synchronously first, so the durable local write
  // starts from the newest keystroke instead of a stale committed snapshot.
  // Local-first: this writes to IndexedDB (fast) and enqueues a push — it never
  // blocks unload on a server round-trip, and it never claims the cloud write
  // completed.
  useEffect(() => {
    const flushLiveSnapshot = () => {
      const live = getLiveDataRef.current?.();
      if (live) {
        latestDataRef.current = live;
        // Keep this as the previous-date flush payload too: if navigation is
        // what is hiding the page, `flushStaleDateEdits` should carry the
        // newest content rather than the last committed snapshot.
        prevDataRef.current = live;
        if (baselineRef.current && isDataDirty(live, baselineRef.current)) {
          dirtyRef.current = true;
        }
      }
      void runSaveRef.current();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushLiveSnapshot();
      }
    };
    const handlePageHide = () => {
      flushLiveSnapshot();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, []);

  // Track enabled state for async closures
  useEffect(() => {
    enabledRef.current = enabled;
  });

  // Flush pending edits the moment the key arrives (e.g. after an auto-lock
  // was lifted) instead of waiting out the 30s locked-retry timer.
  const prevMasterKeyRef = useRef(masterKey);
  useEffect(() => {
    if (masterKey && !prevMasterKeyRef.current && dirtyRef.current) {
      void runSaveRef.current();
    }
    prevMasterKeyRef.current = masterKey;
  }, [masterKey]);

  // Clean up timers when enabled changes
  useEffect(() => {
    if (!enabled) {
      clearAllTimers();
    }
  }, [enabled]);

  // When the write path becomes safe (a successful load lands after an error
  // or retry), flush anything the user had already typed instead of waiting
  // for the next keystroke.
  useEffect(() => {
    if (safeToWrite && dirtyRef.current) {
      scheduleSaveRef.current();
    }
  }, [safeToWrite]);

  // Best-effort flush of unsaved changes on unmount
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      const live = getLiveDataRef.current?.();
      if (live) {
        latestDataRef.current = live;
        if (baselineRef.current && isDataDirty(live, baselineRef.current)) {
          dirtyRef.current = true;
        }
      }
      unmountedRef.current = true;
      clearAllTimers();
      if (dirtyRef.current && enabledRef.current && baselineRef.current) {
        void runSaveRef.current();
      }
    };
  }, []);

  return status;
}
