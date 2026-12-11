"use client";

import { useEffect, useState } from "react";

import { diaryCacheDB } from "@/lib/diary-cache-db";

export interface NotebookOption {
  id: string;
  name: string;
}

/**
 * The filing target shown in the editor header.
 *
 * Encrypted routes no longer ship the notebook list, so it is seeded from the
 * local store and the default filing target is filled in when none was asked
 * for. Route-provided options always win (legacy accounts and an explicit
 * `?notebook=` choice).
 */
export function useNotebookFiling({
  isClientEncrypted,
  initialNotebooks,
  initialNotebookId,
}: {
  isClientEncrypted: boolean;
  initialNotebooks: NotebookOption[];
  initialNotebookId?: string | null;
}) {
  const [notebookOptions, setNotebookOptions] =
    useState<NotebookOption[]>(initialNotebooks);
  const [notebookId, setNotebookId] = useState<string | null>(
    initialNotebookId ?? null,
  );

  useEffect(() => {
    if (!isClientEncrypted || notebookOptions.length > 0) return;
    let alive = true;
    void diaryCacheDB.getNotebooks().then((cached) => {
      if (!alive || cached.length === 0) return;
      setNotebookOptions(
        cached.map((notebook) => ({ id: notebook.id, name: notebook.name })),
      );
      setNotebookId(
        (current) =>
          current ??
          cached.find((notebook) => notebook.isDefault)?.id ??
          cached[0]!.id,
      );
    });
    return () => {
      alive = false;
    };
  }, [isClientEncrypted, notebookOptions.length]);

  const notebookName =
    notebookOptions.find((option) => option.id === notebookId)?.name ?? null;

  return {
    notebookId,
    setNotebookId,
    notebookOptions,
    notebookName,
  };
}
