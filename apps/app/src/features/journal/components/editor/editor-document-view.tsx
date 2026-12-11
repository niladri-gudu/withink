"use client";

import type { RefObject } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Button } from "@withink/ui/button";
import { cn } from "@withink/utils";
import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { ROUTES } from "@/constants/routes";
import type { StoredSyncConflict } from "@/lib/diary-cache-db";

import type { SaveStatus } from "../../hooks/use-auto-save";
import type { EditorDocumentController } from "../../hooks/use-editor-document";
import type { EditorPrompt } from "../../lib/editor-prompt";
import type { SyncState } from "../../services/journal-sync-service";
import { MoodSelector } from "../mood-selector";
import { SaveIndicator } from "../save-indicator";
import { ConflictCard } from "../sync-conflict-card";

const TiptapEditor = dynamic(() => import("./tiptap-editor"), {
  ssr: false,
  loading: () => (
    <div className="flex w-full animate-pulse flex-col space-y-4 py-10">
      <div className="bg-muted/60 h-4 w-[85%] rounded-md" />
      <div className="bg-muted/60 h-4 w-[95%] rounded-md" />
      <div className="bg-muted/60 h-4 w-[70%] rounded-md" />
      <div className="bg-muted/60 h-4 w-[80%] rounded-md" />
      <div className="bg-muted/60 h-4 w-[60%] rounded-md" />
    </div>
  ),
});

interface EditorDocumentViewProps {
  doc: EditorDocumentController;
  date: string;
  editorZoneRef: RefObject<HTMLDivElement | null>;
  isRead: boolean;
  isFocusMode: boolean;
  reduceMotion: boolean;
  prompt: EditorPrompt;
  notebookName: string | null;
  notebookCount: number;
  onOpenMove: () => void;
  dateConflict: StoredSyncConflict | null;
  masterKeyAvailable: boolean;
  onResolvedConflict: () => void | Promise<void>;
  onRestoreFromCloud: () => void;
  zenHidesChrome: boolean;
  onRevealZen: () => void;
  toolbarVisible: boolean;
  toolbarBottom: number;
  saveStatus: SaveStatus;
  syncState: SyncState;
  blockedReason: string | null;
  onRetrySync: () => void;
}

/**
 * The writing column: title, mood/filing, and the document's exclusive states
 * (failure, editor, bounded-wait panel, spinner) plus the phone save strip.
 * Presentational — the document lifecycle lives in `useEditorDocument`.
 */
export function EditorDocumentView({
  doc,
  date,
  editorZoneRef,
  isRead,
  isFocusMode,
  reduceMotion,
  prompt,
  notebookName,
  notebookCount,
  onOpenMove,
  dateConflict,
  masterKeyAvailable,
  onResolvedConflict,
  onRestoreFromCloud,
  zenHidesChrome,
  onRevealZen,
  toolbarVisible,
  toolbarBottom,
  saveStatus,
  syncState,
  blockedReason,
  onRetrySync,
}: EditorDocumentViewProps) {
  // A blank page (nothing saved, nothing typed) shows the calm prompt beneath
  // the page: it steps aside once the editor holds the caret, and returns
  // while the caret is still at the very start.
  const caretAtStart = !doc.selection || doc.selection.to <= 1;
  const caretInPage =
    !!doc.selection && doc.editorContent.text.length > 0 && !caretAtStart;
  const isBlankPage =
    doc.isUnlocked &&
    doc.editorContent.text.trim() === "" &&
    caretInPage === false;

  return (
    <div
      ref={editorZoneRef}
      data-print-root
      className={cn(
        "relative z-10 mx-auto w-full flex-grow px-5 sm:px-8",
        isFocusMode ? "pt-6 sm:pt-10" : "pt-8 sm:pt-12",
      )}
      style={{
        maxWidth: "72rem",
        // Room to scroll the last line above the dock (and above the iOS
        // keyboard, which does not shrink the layout viewport). 32vh of
        // fixed space became a dead zone once the keyboard was open.
        paddingBottom: `calc(${toolbarBottom}px + 10rem + env(safe-area-inset-bottom))`,
      }}
      onPointerUp={() => {
        if (zenHidesChrome) {
          onRevealZen();
        }
      }}
    >
      <div className="flex flex-col">
        {/* A conflict on THIS date is shown where the writer can act on it,
            not only as a floating card over the page. */}
        {dateConflict && masterKeyAvailable ? (
          <div
            role="region"
            aria-label="Editing conflicts"
            className="mb-6 print:hidden"
          >
            <ConflictCard
              conflict={dateConflict}
              onResolved={onResolvedConflict}
            />
          </div>
        ) : null}
        <input
          placeholder="Untitled observation"
          value={doc.title}
          onChange={(e) => doc.setTitle(e.target.value)}
          aria-label="Journal entry title"
          // When the entry could not be loaded, the title is not a safe edit
          // target: autosave is off and its real value is unknown.
          disabled={doc.loadFailure !== null}
          readOnly={isRead}
          aria-readonly={isRead || undefined}
          className={cn(
            "text-foreground placeholder:text-muted-foreground focus-visible:ring-ring focus-visible:ring-offset-background min-h-11 w-full bg-transparent font-serif font-semibold tracking-[-0.025em] transition-[font-size,opacity] duration-300 focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
            isFocusMode ? "text-h2 opacity-70 focus:opacity-100" : "text-h1",
            isRead && "cursor-default",
          )}
        />

        {!isFocusMode && (
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 print:hidden">
            <MoodSelector
              selected={doc.mood}
              onSelect={doc.setMood}
              disabled={isRead}
            />
            {!isRead && notebookName && notebookCount > 1 ? (
              <button
                type="button"
                onClick={onOpenMove}
                aria-label={`Filed under ${notebookName}. Change notebook`}
                className="text-readout text-muted-foreground hover:text-foreground focus-visible:ring-ring -my-1 inline-flex h-11 cursor-pointer items-center gap-1 rounded-md px-1 transition-colors focus-visible:ring-2 focus-visible:outline-none sm:hidden"
              >
                <span className="max-w-[9rem] truncate tracking-[0.02em] normal-case">
                  {notebookName}
                </span>
                <ChevronDown aria-hidden="true" className="h-3 w-3 shrink-0" />
              </button>
            ) : null}
          </div>
        )}

        <div className="bg-tick/70 h-px w-8 shrink-0" aria-hidden="true" />

        {/* Editor Container */}
        <div className="prose-container mt-7">
          {doc.loadFailure ? (
            // A failed decrypt/fetch NEVER becomes a blank editor. The saved
            // entry is untouched; this state only offers recovery.
            <div
              role="alert"
              className="border-border bg-secondary/40 mt-4 rounded-lg border p-6"
            >
              <p className="text-body text-foreground font-medium">
                {doc.loadFailure.title}
              </p>
              <p className="text-body-small text-muted-foreground mt-2 max-w-[46ch]">
                {doc.loadFailure.message}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={doc.retryLoad}
                  className="cursor-pointer"
                >
                  Try again
                </Button>
                {(doc.loadFailure.kind === "decryption_error" ||
                  doc.loadFailure.kind === "invalid_content") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onRestoreFromCloud}
                    className="cursor-pointer"
                  >
                    Restore from cloud
                  </Button>
                )}
              </div>
            </div>
          ) : doc.isUnlocked ? (
            <>
              <TiptapEditor
                key={date}
                content={doc.decryptedContent}
                onChange={doc.handleEditorChange}
                onEditorReady={doc.handleEditorReady}
                focusMode={isFocusMode && !isRead}
                editable={!isRead}
              />
              <AnimatePresence initial={false}>
                {!isRead && isBlankPage && (
                  <motion.aside
                    key="empty-prompt"
                    initial={reduceMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.28 }}
                    className="text-muted-foreground mt-10 max-w-md pb-10"
                  >
                    <p className="text-readout text-muted-foreground">
                      {prompt.tag}
                    </p>
                    <p className="text-journal text-muted-foreground/90 mt-2">
                      {prompt.text}
                    </p>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={doc.focusEditorEnd}
                      className="text-muted-foreground hover:text-foreground mt-2 -ml-3 h-11 cursor-pointer px-3 font-normal sm:h-8"
                    >
                      Begin on this page
                    </Button>
                  </motion.aside>
                )}
              </AnimatePresence>
            </>
          ) : doc.loadStalled ? (
            // Bounded wait expired: never leave the reader on a silent
            // spinner. The saved entry is untouched; this only offers a way
            // forward (unlock the diary, or retry the load).
            <div
              role="alert"
              className="border-border bg-secondary/40 mt-4 rounded-lg border p-6"
            >
              <p className="text-body text-foreground font-medium">
                {doc.keyless
                  ? "Your diary is locked"
                  : "This page is taking longer than expected"}
              </p>
              <p className="text-body-small text-muted-foreground mt-2 max-w-[46ch]">
                {doc.keyless
                  ? "Unlock your Diary Password to open this page. Your saved content has not been changed."
                  : "We couldn't open this page yet. Your saved content has not been changed."}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {doc.keyless ? (
                  <Button asChild size="sm" className="cursor-pointer">
                    <Link href={ROUTES.APP.DASHBOARD}>Unlock diary</Link>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    onClick={doc.retryLoad}
                    className="cursor-pointer"
                  >
                    Try again
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center justify-center gap-3 py-20"
            >
              <span
                aria-hidden="true"
                className="bg-accent h-1.5 w-1.5 animate-pulse rounded-full motion-reduce:animate-none"
              />
              <span
                className={cn(
                  "text-readout text-muted-foreground transition-opacity duration-300",
                  doc.showLoaderLabel ? "opacity-100" : "opacity-0",
                )}
              >
                Unsealing this page…
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Phone save state: a quiet dot once synced, a dot + short word while
          local-only, offline, blocked or failing. It rides above the dock
          (and above the keyboard), so it stays thumb-visible in normal
          writing and in zen without crowding the top row. */}
      {!isRead ? (
        <div
          className="pointer-events-none fixed left-1/2 z-40 -translate-x-1/2 sm:hidden print:hidden"
          style={{
            bottom: `calc(${toolbarBottom}px + ${
              toolbarVisible ? 60 : 0
            }px + env(safe-area-inset-bottom) + 0.5rem)`,
          }}
        >
          <SaveIndicator
            status={saveStatus}
            syncState={syncState}
            blockedReason={blockedReason}
            onRetry={onRetrySync}
            variant="resting"
            showAllStates
          />
        </div>
      ) : null}
    </div>
  );
}
