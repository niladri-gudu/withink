"use client";

import * as React from "react";

import type { NotebookSummary } from "@withink/core";

import { listNotebooksAction } from "@/features/notebooks/actions/notebook-actions";
import { diaryCacheDB } from "@/lib/diary-cache-db";

/**
 * Local-first notebook list. Seeds from the IndexedDB notebook store so the
 * archive/editor can render labels and move targets before the server answers,
 * then refreshes via `listNotebooksAction` and writes the fresh list back.
 *
 * `enabled` is false for non-encrypted accounts, whose route already ships the
 * server list as props.
 */
export function useLocalNotebooks(enabled: boolean) {
  const [notebooks, setNotebooks] = React.useState<NotebookSummary[]>([]);
  const [loaded, setLoaded] = React.useState(!enabled);

  React.useEffect(() => {
    if (!enabled) return;

    let alive = true;

    void diaryCacheDB.getNotebooks().then((cached) => {
      if (alive && cached.length > 0) {
        setNotebooks(cached);
        setLoaded(true);
      }
    });

    listNotebooksAction()
      .then((res) => {
        if (!alive) return;
        if (res.success && res.data) {
          setNotebooks(res.data);
          void diaryCacheDB.putNotebooks(res.data);
        }
        setLoaded(true);
      })
      .catch(() => {
        if (alive) setLoaded(true);
      });

    return () => {
      alive = false;
    };
  }, [enabled]);

  /** Writes a mutating result straight through to the local store. */
  const persist = React.useCallback((next: NotebookSummary[]) => {
    setNotebooks(next);
    void diaryCacheDB.putNotebooks(next);
  }, []);

  return { notebooks, loaded, persist, setNotebooks };
}
