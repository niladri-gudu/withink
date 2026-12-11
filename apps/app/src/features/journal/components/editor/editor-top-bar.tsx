"use client";

import Link from "next/link";
import { IconButton } from "@withink/ui/icon-button";
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Pencil,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import type { SaveStatus } from "../../hooks/use-auto-save";
import {
  describeAdjacentDayReason,
  type AdjacentDay,
} from "../../lib/adjacent-day";
import type { SyncState } from "../../services/journal-sync-service";
import { SaveIndicator } from "../save-indicator";
import { ScrollRule } from "./scroll-rule";
import { WritingStats, type WritingStatsView } from "./writing-stats";

interface EditorTopBarProps {
  visible: boolean;
  date: string;
  observation: { primary: string; secondary: string };
  backHref: string;
  backLabel: string;
  previousDay: AdjacentDay;
  nextDay: AdjacentDay;
  onNavigate: (day: AdjacentDay) => void;
  notebookName: string | null;
  notebookCount: number;
  onOpenMove: () => void;
  saveStatus: SaveStatus;
  syncState: SyncState;
  blockedReason: string | null;
  onSaveStart: (at: number) => void;
  onRetrySync: () => void;
  stats: WritingStatsView;
  zenHidesChrome: boolean;
  isRead: boolean;
  canReadPage: boolean;
  onToggleRead: () => void;
  isFocusMode: boolean;
  onToggleFocus: () => void;
  onOpenActions: () => void;
  scrolled: boolean;
  reduceMotion: boolean;
}

/**
 * The quiet top row: back · date · filing · save state · count · focus.
 * Purely presentational — every value comes from the shell's hooks.
 */
export function EditorTopBar({
  visible,
  date,
  observation,
  backHref,
  backLabel,
  previousDay,
  nextDay,
  onNavigate,
  notebookName,
  notebookCount,
  onOpenMove,
  saveStatus,
  syncState,
  blockedReason,
  onSaveStart,
  onRetrySync,
  stats,
  zenHidesChrome,
  isRead,
  canReadPage,
  onToggleRead,
  isFocusMode,
  onToggleFocus,
  onOpenActions,
  scrolled,
  reduceMotion,
}: EditorTopBarProps) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.header
          key="editor-header"
          initial={false}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.2 }}
          className="bg-background/92 sticky top-0 z-20 w-full backdrop-blur-md"
        >
          <div className="border-border/50 relative mx-auto flex h-12 w-full max-w-[calc(var(--reading-width)+11rem)] items-center gap-1 border-b px-3 pt-[env(safe-area-inset-top)] sm:px-5">
            <IconButton
              asChild
              variant="ghost"
              aria-label={backLabel}
              title={backLabel}
              className="-ml-2 h-11 w-11 shrink-0"
            >
              <Link href={backHref as never}>
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </IconButton>

            <IconButton
              variant="ghost"
              aria-label="Previous day"
              aria-keyshortcuts="Alt+ArrowLeft"
              title={
                previousDay.disabled && previousDay.disabledReason
                  ? describeAdjacentDayReason(previousDay.disabledReason)
                  : "Previous day (Alt+←)"
              }
              disabled={previousDay.disabled}
              onClick={() => onNavigate(previousDay)}
              className="h-11 w-11 shrink-0 md:h-9 md:w-9"
            >
              <ChevronLeft className="h-4 w-4" />
            </IconButton>

            <time
              dateTime={date}
              className="mx-0.5 flex min-w-0 items-baseline gap-2 sm:mx-1"
            >
              <span className="text-readout text-foreground tracking-[0.12em] whitespace-nowrap">
                {observation.primary}
              </span>
              <span className="text-readout text-muted-foreground hidden truncate tracking-[0.02em] normal-case sm:inline">
                {observation.secondary}
              </span>
            </time>

            <IconButton
              variant="ghost"
              aria-label="Next day"
              aria-keyshortcuts="Alt+ArrowRight"
              title={
                nextDay.disabled && nextDay.disabledReason
                  ? describeAdjacentDayReason(nextDay.disabledReason)
                  : "Next day (Alt+→)"
              }
              disabled={nextDay.disabled}
              onClick={() => onNavigate(nextDay)}
              className="h-11 w-11 shrink-0 md:h-9 md:w-9"
            >
              <ChevronRight className="h-4 w-4" />
            </IconButton>

            {/* Quiet filing: which notebook this page belongs to. Opens the
                move dialog only when there is a choice. */}
            {!isRead && notebookName && notebookCount > 1 ? (
              <button
                type="button"
                onClick={onOpenMove}
                aria-label={`Filed under ${notebookName}. Change notebook`}
                className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:ring-ring ml-1 hidden h-7 min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 transition-colors focus-visible:ring-2 focus-visible:outline-none sm:inline-flex"
              >
                <span className="text-readout max-w-[9rem] truncate tracking-[0.02em] normal-case">
                  {notebookName}
                </span>
                <ChevronDown aria-hidden="true" className="h-3 w-3 shrink-0" />
              </button>
            ) : null}

            <div className="min-w-2 flex-1" />

            {/* Phones read the save state from the quiet strip above the
                dock: the top row cannot fit a sentence without squeezing the
                day controls. */}
            <div className="hidden min-w-0 sm:flex">
              <SaveIndicator
                status={saveStatus}
                syncState={syncState}
                blockedReason={blockedReason}
                onSaveStart={onSaveStart}
                onRetry={onRetrySync}
              />
            </div>

            <span
              aria-hidden="true"
              className="text-tick hidden px-0.5 sm:inline"
            >
              /
            </span>

            <div className="hidden sm:flex">
              <WritingStats stats={stats} hidden={zenHidesChrome} />
            </div>

            {canReadPage ? (
              <IconButton
                variant="ghost"
                aria-label={isRead ? "Edit this page" : "Read this page"}
                title={isRead ? "Edit this page" : "Reading mode"}
                aria-pressed={isRead}
                onClick={onToggleRead}
                className="ml-0.5 hidden h-9 w-9 shrink-0 sm:inline-flex"
              >
                {isRead ? (
                  <Pencil className="h-4 w-4" />
                ) : (
                  <BookOpen className="h-4 w-4" />
                )}
              </IconButton>
            ) : null}

            <IconButton
              variant="ghost"
              aria-label="Page actions"
              title="Page actions"
              aria-haspopup="dialog"
              onClick={onOpenActions}
              className="ml-0.5 h-11 w-11 shrink-0 md:h-9 md:w-9"
            >
              <MoreHorizontal className="h-4 w-4" />
            </IconButton>

            <IconButton
              variant="ghost"
              aria-label={isFocusMode ? "Exit focus mode" : "Enter focus mode"}
              title={
                isFocusMode ? "Exit focus mode (Esc)" : "Focus mode (Ctrl+.)"
              }
              aria-pressed={isFocusMode}
              disabled={isRead}
              onClick={onToggleFocus}
              className="ml-0.5 hidden h-11 w-11 shrink-0 sm:inline-flex"
            >
              {isFocusMode ? (
                <Minimize2 className="text-accent h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </IconButton>

            {/* Scroll progress: the quiet reading position of the page. */}
            <ScrollRule scrolled={scrolled} />
          </div>
        </motion.header>
      )}
    </AnimatePresence>
  );
}
