"use client";

import {
  useCallback,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { toast } from "sonner";

import { copyPlainText } from "../lib/clipboard";
import { downloadTextFile } from "../lib/download-text";
import { entryToMarkdown } from "../lib/entry-to-markdown";

interface LiveEditor {
  isDestroyed: boolean;
  getJSON: () => unknown;
  commands: { blur: () => void; focus: (position: "end") => void };
}

interface UseEditorPageActionsOptions {
  date: string;
  title: string;
  mood: number | null;
  /** Last committed document snapshot (the live editor may be ahead). */
  contentJson: unknown;
  editorInstanceRef: RefObject<LiveEditor | null>;
  hasPageContent: boolean;
  isRead: boolean;
  setIsRead: Dispatch<SetStateAction<boolean>>;
  setIsFocusMode: Dispatch<SetStateAction<boolean>>;
  /** Close the page-actions sheet before running an action. */
  closeActions: () => void;
}

/**
 * Reading mode, copy, export, and print. These serialize the LIVE document at
 * action time; they never write to the journal store.
 */
export function useEditorPageActions({
  date,
  title,
  mood,
  contentJson,
  editorInstanceRef,
  hasPageContent,
  isRead,
  setIsRead,
  setIsFocusMode,
  closeActions,
}: UseEditorPageActionsOptions) {
  const toggleReadMode = useCallback(() => {
    const next = !isRead;
    setIsRead(next);
    if (next) {
      // Reading mode has no caret, so focus mode has nothing to follow.
      setIsFocusMode(false);
      editorInstanceRef.current?.commands.blur();
      if (
        typeof document !== "undefined" &&
        document.activeElement instanceof HTMLElement
      ) {
        document.activeElement.blur();
      }
    } else {
      // Let the sheet hand focus back, then put the caret where writing
      // resumes. Typing is never required to "activate" the editor again.
      window.setTimeout(
        () => editorInstanceRef.current?.commands.focus("end"),
        120,
      );
    }
  }, [isRead, setIsRead, setIsFocusMode, editorInstanceRef]);

  // Serialize the LIVE document at action time; the committed snapshot can lag
  // a keystroke or two behind the editor.
  const getMarkdown = useCallback(() => {
    const live = editorInstanceRef.current;
    const content = live && !live.isDestroyed ? live.getJSON() : contentJson;
    return entryToMarkdown({ date, title, mood, content });
  }, [date, title, mood, contentJson, editorInstanceRef]);

  const handlePrint = useCallback(() => {
    if (!hasPageContent) return;
    closeActions();
    // Let the sheet finish closing before the print snapshot is taken.
    window.setTimeout(() => window.print(), 160);
  }, [hasPageContent, closeActions]);

  const handleCopy = useCallback(async () => {
    if (!hasPageContent) return;
    const markdown = getMarkdown();
    closeActions();
    const copied = await copyPlainText(markdown);
    if (copied) toast.success("Entry copied");
    else toast.error("Couldn't copy. Select the page and copy it manually.");
  }, [hasPageContent, getMarkdown, closeActions]);

  const handleExport = useCallback(() => {
    if (!hasPageContent) return;
    const markdown = getMarkdown();
    closeActions();
    try {
      downloadTextFile(
        `withink-${date}.md`,
        markdown,
        "text/markdown;charset=utf-8",
      );
      toast.success("Markdown exported");
    } catch (err) {
      console.error("Markdown export failed:", err);
      toast.error("Couldn't export this page.");
    }
  }, [hasPageContent, getMarkdown, date, closeActions]);

  return { toggleReadMode, handlePrint, handleCopy, handleExport, getMarkdown };
}
