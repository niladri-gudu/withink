"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { computeWritingStats } from "@withink/editor";

import { ROUTES } from "@/constants/routes";
import { getLocalDateString } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MoveEntryDialog } from "@/features/notebooks/components/move-entry-dialog";
import { requestGlobalSearch } from "@/features/search/lib/search-events";
import { useAppReducedMotion } from "@/features/settings/appearance/use-app-reduced-motion";

import { useAutoSave } from "../hooks/use-auto-save";
import { useCloudRestore } from "../hooks/use-cloud-restore";
import { useDayNavigation } from "../hooks/use-day-navigation";
import { useEditorChrome } from "../hooks/use-editor-chrome";
import { useEditorDocument } from "../hooks/use-editor-document";
import { useEditorPageActions } from "../hooks/use-editor-page-actions";
import { useEditorPreferences } from "../hooks/use-editor-preferences";
import { useEditorShortcuts } from "../hooks/use-editor-shortcuts";
import { useNotebookFiling } from "../hooks/use-notebook-filing";
import { useSyncBlockedInfo, useSyncStatus } from "../hooks/use-sync-status";
import { resolvePrompt } from "../lib/editor-prompt";
import { createEditorPort } from "../services/editor-load-port";
import { journalSyncService } from "../services/journal-sync-service";
import { formatObservationDate } from "./editor/clock";
import { EditorDocumentView } from "./editor/editor-document-view";
import { EditorSurfaceStyle } from "./editor/editor-surface-style";
import { EditorToolbarDock } from "./editor/editor-toolbar-dock";
import { EditorTopBar } from "./editor/editor-top-bar";
import { PageActionsSheet } from "./editor/page-actions-sheet";
import { ShortcutsSheet } from "./editor/shortcuts-sheet";
import { useEditorCaretGuard } from "./editor/use-editor-caret-guard";
import { useWritingStats } from "./editor/writing-stats";
import { SaveIndicator } from "./save-indicator";
import { useDateConflicts } from "./sync-conflict-card";

interface Props {
  date: string;
  /** The viewer's local today — the same bound the server enforces. */
  today: string;
  initialTitle: string;
  initialContent: unknown;
  initialMood: number | null;
  /**
   * Notebook filing target for this day: an existing entry's notebook, or
   * the resolved default/param choice for a not-yet-written day.
   */
  initialNotebookId?: string | null;
  /** The viewer's notebooks (id + name); the move control shows when > 1. */
  notebooks?: { id: string; name: string }[];
  /** Where the back arrow returns to (derived from the entry's origin). */
  backHref?: string;
  backLabel?: string;
  /** The plan's backfill window (legacy server accounts pass it precisely). */
  backfillDays?: number;
  /** Keep day-to-day navigation inside the reader's original section. */
  origin?: "entries" | "notebooks";
}

/**
 * The journal editor's composition layer.
 *
 * Every asynchronous responsibility lives in a hook with one owner:
 * `useEditorDocument` (load/mount/repaint), `useAutoSave` (persistence),
 * `useDayNavigation`, `useEditorChrome`, `useEditorPageActions`,
 * `useNotebookFiling`, `useCloudRestore`. This component wires them to the
 * page's markup and owns no effects of its own.
 */
export function JournalEditorShell({
  date,
  today,
  initialTitle,
  initialContent,
  initialMood,
  initialNotebookId,
  notebooks = [],
  backHref = ROUTES.APP.DASHBOARD,
  backLabel = "Back to dashboard",
  backfillDays,
  origin,
}: Props) {
  const { isClientEncrypted, masterKey, encryptionSettingsSeeded } =
    useEncryption();

  const port = useMemo(
    () => createEditorPort(isClientEncrypted),
    [isClientEncrypted],
  );

  const filing = useNotebookFiling({
    isClientEncrypted,
    initialNotebooks: notebooks,
    initialNotebookId,
  });

  const doc = useEditorDocument({
    date,
    initialTitle,
    initialContent,
    initialMood,
    initialNotebookId,
    isClientEncrypted,
    masterKey,
    seeded: encryptionSettingsSeeded,
    port,
    notebookId: filing.notebookId,
    setNotebookId: filing.setNotebookId,
  });

  // Focus mode, typewriter scrolling and the ambience are device preferences,
  // not per-visit moods: the hook survives day navigation (which remounts this
  // shell) and reloads, and persists each change itself.
  const {
    isFocusMode,
    setIsFocusMode,
    typewriterEnabled,
    setTypewriterEnabled,
    ambientSound,
    setAmbientSound,
  } = useEditorPreferences();

  /** Reading mode: the same editor instance, made non-editable. */
  const [isRead, setIsRead] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [toolbarBottom, setToolbarBottom] = useState(20);
  /** The moment the latest save began — the rest-corner dot only appears once
   * it has settled and the readout above it faded. */
  const [lastSaveAt, setLastSaveAt] = useState(0);

  /** The writing column — the dialogue zone on phones in focus mode. */
  const editorZoneRef = useRef<HTMLDivElement>(null);

  const chrome = useEditorChrome({
    editorZoneRef,
    isFocusMode,
    setIsFocusMode,
    typewriterEnabled,
    ambientSound,
    documentText: doc.editorContent.text,
    documentHtml: doc.editorContent.html,
  });

  const nav = useDayNavigation({ date, today, backfillDays, origin });

  const syncState = useSyncStatus(date);
  const blockedInfo = useSyncBlockedInfo(date);
  const { conflict: dateConflict, refresh: refreshDateConflict } =
    useDateConflicts(date);

  const retryBlockedSync = useCallback(() => {
    if (masterKey) void journalSyncService.retryBlocked(masterKey);
  }, [masterKey]);

  const saveStatus = useAutoSave(
    {
      date,
      title: doc.title,
      mood: doc.mood,
      contentHtml: doc.editorContent.html,
      contentText: doc.editorContent.text,
      contentJson: doc.editorContent.json,
      notebookId: filing.notebookId ?? undefined,
    },
    1500,
    doc.canSafelySave,
    // Defense in depth: the persistence/sync boundary refuses to write even if
    // a future caller mounts a "writable" editor without a safe resolution.
    doc.canSafelySave,
    doc.getLiveData,
  );

  const restore = useCloudRestore({
    date,
    masterKey,
    onRestored: doc.retryLoad,
  });

  const masterKeyAvailable = isClientEncrypted ? !!masterKey : true;

  /** Something exists to read, print or copy. */
  const hasPageContent =
    doc.editorContent.text.trim().length > 0 || doc.title.trim().length > 0;

  const closeActions = useCallback(() => setActionsOpen(false), []);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);

  const actions = useEditorPageActions({
    date,
    title: doc.title,
    mood: doc.mood,
    contentJson: doc.editorContent.json,
    editorInstanceRef: doc.editorInstanceRef,
    hasPageContent,
    isRead,
    setIsRead,
    setIsFocusMode,
    closeActions,
  });

  useEditorShortcuts({
    isRead,
    toggleFocusMode: chrome.toggleFocusMode,
    openShortcuts,
  });

  // Live stats come from the mounted editor; until it reports, fall back to
  // the loaded snapshot so a freshly-opened saved entry never shows "0 words".
  const liveStats = useWritingStats(
    doc.editorInstance as unknown as Editor | null,
  );
  const stats = useMemo(() => {
    if (doc.editorInstance && liveStats.words > 0) return liveStats;
    const fallback = computeWritingStats({ text: doc.editorContent.text });
    return {
      words: fallback.wordCount,
      characters: fallback.characters,
      paragraphs: fallback.paragraphs,
      minutes: fallback.readingMinutes,
    };
  }, [doc.editorInstance, liveStats, doc.editorContent.text]);

  const reduceMotion = useAppReducedMotion();

  // The observation date, in the viewer's local "today" (never the server's).
  const observation = useMemo(
    () => formatObservationDate(date, getLocalDateString()),
    [date],
  );
  const prompt = useMemo(() => resolvePrompt(date, new Date()), [date]);

  // On phones in zen, ALL floating chrome hides until the page is tapped;
  // desktop keeps its familiar dimmed-but-present chrome.
  const zenHidesChrome = chrome.zenHidesChrome;
  const toolbarVisible = !zenHidesChrome || chrome.toolbarRevealed;

  // Keep the caret above the keyboard and the floating dock. This owns the
  // scroller's scroll-padding too (the shell's <main> is the only scroller).
  useEditorCaretGuard(doc.editorInstance, {
    dockOffset: toolbarBottom,
    reserveDock: toolbarVisible && !isRead,
  });

  /** Reading mode only exists once there is something to read. */
  const canReadPage = doc.isUnlocked && !doc.loadFailure && hasPageContent;

  return (
    <div className="relative flex min-h-full w-full flex-col">
      <EditorSurfaceStyle />

      <EditorTopBar
        visible={!zenHidesChrome}
        date={date}
        observation={observation}
        backHref={backHref}
        backLabel={backLabel}
        previousDay={nav.previousDay}
        nextDay={nav.nextDay}
        onNavigate={nav.navigateToDay}
        notebookName={filing.notebookName}
        notebookCount={filing.notebookOptions.length}
        onOpenMove={() => setMoveOpen(true)}
        saveStatus={saveStatus}
        syncState={syncState}
        blockedReason={blockedInfo?.reason ?? null}
        onSaveStart={setLastSaveAt}
        onRetrySync={retryBlockedSync}
        stats={stats}
        zenHidesChrome={zenHidesChrome}
        isRead={isRead}
        canReadPage={canReadPage}
        onToggleRead={actions.toggleReadMode}
        isFocusMode={isFocusMode}
        onToggleFocus={chrome.toggleFocusMode}
        onOpenActions={() => setActionsOpen(true)}
        scrolled={chrome.scrolled}
        reduceMotion={reduceMotion}
      />

      <EditorDocumentView
        doc={doc}
        date={date}
        editorZoneRef={editorZoneRef}
        isRead={isRead}
        isFocusMode={isFocusMode}
        reduceMotion={reduceMotion}
        prompt={prompt}
        notebookName={filing.notebookName}
        notebookCount={filing.notebookOptions.length}
        onOpenMove={() => setMoveOpen(true)}
        dateConflict={dateConflict}
        masterKeyAvailable={masterKeyAvailable}
        onResolvedConflict={refreshDateConflict}
        onRestoreFromCloud={() => restore.setRestoreOpen(true)}
        zenHidesChrome={zenHidesChrome}
        onRevealZen={chrome.revealZenToolbar}
        toolbarVisible={toolbarVisible}
        toolbarBottom={toolbarBottom}
        saveStatus={saveStatus}
        syncState={syncState}
        blockedReason={blockedInfo?.reason ?? null}
        onRetrySync={retryBlockedSync}
      />

      {/* Floating formatting toolbar — the dock owns fixed bottom chrome
          (positioning, keyboard avoidance, motion) for every writing
          surface. On phones in zen it stays hidden until the page is
          tapped; it fades while typing and returns on a pause or selection.
          Its offset feeds the caret's scroll-padding above. */}
      <EditorToolbarDock
        editor={doc.editorInstance}
        visible={toolbarVisible && !isRead}
        onBottomChange={setToolbarBottom}
        isFocusMode={isFocusMode && !isRead}
        onToggleFocusMode={chrome.toggleFocusMode}
        typewriterEnabled={typewriterEnabled}
        onToggleTypewriter={() => setTypewriterEnabled(!typewriterEnabled)}
        ambientSound={ambientSound}
        onChangeAmbientSound={setAmbientSound}
        selection={doc.selection}
        blockState={doc.blockState}
        dimWhenIdle
      />

      {/* At rest the save readout hands its corner to a single dot. */}
      <div className="pointer-events-none fixed right-[calc(1.25rem+var(--shell-inset,0px))] bottom-5 z-40 hidden sm:block">
        <SaveIndicator
          key={lastSaveAt}
          status={saveStatus}
          syncState={syncState}
          blockedReason={blockedInfo?.reason ?? null}
          onRetry={retryBlockedSync}
          variant="resting"
        />
      </div>

      {/* Per-page actions: reading mode, print, copy, Markdown export and the
          shortcut help. Reading mode and these actions are only reachable
          once the page is decrypted and on screen. */}
      <PageActionsSheet
        open={actionsOpen}
        onOpenChange={setActionsOpen}
        isRead={isRead}
        hasContent={hasPageContent}
        onToggleRead={() => {
          actions.toggleReadMode();
          setActionsOpen(false);
        }}
        onPrint={actions.handlePrint}
        onCopy={() => void actions.handleCopy()}
        onExport={actions.handleExport}
        onShowShortcuts={() => {
          setActionsOpen(false);
          setShortcutsOpen(true);
        }}
        onSearch={() => {
          setActionsOpen(false);
          requestGlobalSearch();
        }}
        isFocusMode={isFocusMode}
        onToggleFocus={() => {
          setActionsOpen(false);
          if (!isRead) chrome.toggleFocusMode();
        }}
      />

      <ShortcutsSheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      {/* Move-to-notebook dialog (the ONE shared implementation): re-filing
          is an explicit server action — autosave never moves an existing
          entry between notebooks. */}
      <MoveEntryDialog
        open={moveOpen}
        onOpenChange={setMoveOpen}
        date={date}
        notebooks={filing.notebookOptions}
        currentNotebookId={filing.notebookId}
        onMoved={filing.setNotebookId}
      />

      {/* Corrupt-entry recovery: explicit, confirmed, backup-preserving. */}
      <ConfirmDialog
        open={restore.restoreOpen}
        onOpenChange={restore.setRestoreOpen}
        title="Restore this page from the cloud?"
        description={
          <>
            Withink will replace this device&apos;s unreadable copy of this page
            with the encrypted copy from your account. A backup of the current
            device copy is kept first. This only runs if nothing here is waiting
            to sync.
          </>
        }
        confirmLabel="Restore from cloud"
        cancelLabel="Keep trying"
        pending={restore.restoring}
        onConfirm={() => void restore.restoreFromCloud()}
      />
    </div>
  );
}
