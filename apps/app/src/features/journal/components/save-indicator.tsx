import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@withink/utils";
import { AnimatePresence, motion } from "motion/react";

import { useAppReducedMotion } from "@/features/settings/appearance/use-app-reduced-motion";

import type { SaveStatus } from "../hooks/use-auto-save";
import type { SyncState } from "../services/journal-sync-service";
import { formatClockTime } from "./editor/clock";

// Online status via an external store: SSR snapshot is "online" so the first
// client render always matches the server HTML, then the real value syncs
// without a setState-in-effect round trip.
function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** How long a settled "Saved · 14:02" stays lit before it rests. */
const SAVED_REVEAL_MS = 2600;

type Tone = "working" | "saved" | "gentle" | "problem";

interface SaveStateView {
  /** Stable identity for cross-fades. */
  key: string;
  /** The visible readout ("Saving…", "Saved · 14:02", "Offline · will sync"). */
  label: string;
  /**
   * A phone-width equivalent that still distinguishes every state. The header
   * row at 375px cannot fit the full sentences, and truncating them would hide
   * whether the cloud copy is current.
   */
  shortLabel: string;
  /** A fuller sentence for assistive technology. */
  announce: string;
  tone: Tone;
  pulsing?: boolean;
}

/**
 * One source of truth for every save/sync presentation state, shared by the
 * quiet top-row readout and the "at rest" form (a single dot once the save
 * has settled). The two variants never drift.
 */
export function resolveSaveState(
  status: SaveStatus,
  syncState: SyncState,
  isOnline: boolean,
  savedAt: number | null,
  blockedReason?: string | null,
): SaveStateView | null {
  // A terminal cloud rejection is the most important truth on the page: the
  // writing is safe here, but the cloud will not receive this exact payload.
  // It outranks every transient label so "Syncing" can never outlive it.
  if (syncState === "blocked" && status !== "saving") {
    const reason = blockedReason?.trim() || null;
    // Offline is a different promise from "the server rejected this": retrying
    // cannot succeed until the connection returns, so do not offer it as if it
    // could.
    if (!isOnline) {
      return {
        key: "blocked-offline",
        label: "Not saved to cloud · offline",
        shortLabel: "Not saved · offline",
        announce: reason
          ? `Saved on this device, but not saved to the cloud. ${reason} Reconnect to retry.`
          : "Saved on this device, but not saved to the cloud. Reconnect to retry.",
        tone: "problem",
      };
    }
    return {
      key: "blocked",
      label: "Not saved to cloud",
      shortLabel: "Not saved",
      announce: reason
        ? `Saved on this device, but not saved to the cloud. ${reason} You can retry.`
        : "Saved on this device, but not saved to the cloud. You can retry.",
      tone: "problem",
    };
  }
  // The page itself could not be loaded, so no write is happening and no
  // timer will retry. This outranks "saved" because the user may be typing
  // into a surface whose baseline is unknown.
  if (status === "blocked") {
    return {
      key: "not-ready",
      label: "Not saving · page didn't load",
      shortLabel: "Not saving",
      announce:
        "This page could not be loaded, so changes are not being saved. Resolve the page error first.",
      tone: "problem",
    };
  }
  if (status === "saving") {
    return {
      key: "saving",
      label: "Saving…",
      shortLabel: "Saving…",
      announce: "Saving",
      tone: "working",
      pulsing: true,
    };
  }
  if (status === "saved") {
    const time = savedAt !== null ? formatClockTime(savedAt) : null;
    const settled = time ? `Saved · ${time}` : "Saved";
    // Connectivity first: while offline nothing can have reached the cloud,
    // even if the sync store has not caught up yet. The local copy is safe,
    // and the honest promise is "will sync when online".
    if (!isOnline) {
      return {
        key: `saved-offline:${time ?? ""}`,
        label: "Saved on this device · will sync when online",
        shortLabel: "Offline · saved",
        announce:
          "Saved on this device. It will sync when you reconnect to the internet.",
        tone: "gentle",
      };
    }
    if (syncState === "synced") {
      return {
        key: `saved-synced:${time ?? ""}`,
        label: settled,
        shortLabel: "Saved",
        announce: `${settled}, synced`,
        tone: "saved",
      };
    }
    return {
      key: `saved-pending:${time ?? ""}`,
      label: "Saved on this device · Waiting to sync",
      shortLabel: "Local · waiting",
      announce: "Saved on this device, waiting to sync to the cloud.",
      tone: "gentle",
      pulsing: true,
    };
  }
  if (status === "offline") {
    return {
      key: "offline-saved",
      label: "Saved on this device · will sync when online",
      shortLabel: "Offline · saved",
      announce: "Saved on this device. It will sync when you reconnect.",
      tone: "gentle",
    };
  }
  if (status === "locked") {
    return {
      key: "locked",
      label: "Locked · pending save",
      shortLabel: "Locked · pending",
      announce: "Session locked. Your latest words are waiting to save.",
      tone: "gentle",
    };
  }
  if (status === "error") {
    return {
      key: "error",
      label: "Save failed · retrying",
      shortLabel: "Save failed",
      announce: "Save failed. Retrying shortly.",
      tone: "problem",
    };
  }
  if (!isOnline) {
    return {
      key: "offline-badge",
      label: "Offline · will sync",
      shortLabel: "Offline",
      announce:
        "Working offline. Notes are kept on this device until you reconnect.",
      tone: "gentle",
    };
  }
  return null;
}

const DOT_TONE: Record<Tone, string> = {
  working: "bg-muted-foreground",
  saved: "bg-accent",
  gentle: "bg-data",
  problem: "bg-destructive",
};

const TEXT_TONE: Record<Tone, string> = {
  working: "text-muted-foreground",
  saved: "text-muted-foreground",
  gentle: "text-data",
  problem: "text-destructive",
};

/**
 * When this page last reached a settled "saved" state, as a timestamp, or
 * null while it never has. Resets per page (the shell remounts per date).
 * The time is taken when a save begins: saves are armed only after the
 * autosave debounce (1.5 s of rest), so the visible minute has already
 * settled and reading the clock in this event handler is exact. A later
 * idle status keeps the last time shown.
 */
function useSavedAt(
  status: SaveStatus,
  setSavingAt: ((at: number) => void) | undefined,
): number | null {
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const wasSaving = useRef(false);
  useEffect(() => {
    const beginsSave = status === "saving" && !wasSaving.current;
    wasSaving.current = status === "saving";
    if (beginsSave) {
      const at = Date.now();
      setSavedAt(at);
      setSavingAt?.(at);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the transition only
  }, [status]);
  return savedAt;
}

/**
 * True once a settled "Saved · HH:mm" has stayed lit for SAVED_REVEAL_MS. The
 * readout then dims and the shell hands the corner to the resting dot. The
 * key is the visible state, so the timer re-arms whenever it changes.
 */
function useSettledReveal(key: string | null, settledState: boolean) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!settledState) {
      // Only state that needs no paint to correct: never shown for others.
      return;
    }
    const timer = setTimeout(() => setSettled(true), SAVED_REVEAL_MS);
    return () => clearTimeout(timer);
  }, [key, settledState]);
  return settledState ? settled : false;
}

/**
 * The most recent settled save this component has seen, so an "at rest" dot
 * outlives the transition to idle or a new save cycle. Adjusted during render
 * (React's "adjust state on prop change" pattern), which re-renders before
 * paint — no overlay of a stale view.
 */
function useLastSaved(view: SaveStateView | null): SaveStateView | null {
  const [lastSaved, setLastSaved] = useState<SaveStateView | null>(null);
  if (view?.tone === "saved" && view !== lastSaved) {
    setLastSaved(view);
    return view;
  }
  return lastSaved;
}

export function SaveIndicator({
  status,
  syncState = "synced",
  blockedReason,
  variant = "readout",
  onSaveStart,
  onRetry,
  showAllStates = false,
  compact = false,
}: {
  status: SaveStatus;
  syncState?: SyncState;
  /** The terminal rejection's reason, when `syncState === "blocked"`. */
  blockedReason?: string | null;
  /** Hosts that show their own "at rest" form learn when a save begins. */
  onSaveStart?: (at: number) => void;
  /** Explicit retry for a terminal cloud rejection. */
  onRetry?: () => void;
  /**
   * `resting` only: also show the dot for pending/offline/blocked states.
   * Used by the phone zen indicator, which has no labelled readout.
   */
  showAllStates?: boolean;
  /** Phone-width labels: short enough for a 375px row, still unambiguous. */
  compact?: boolean;
  /**
   * `readout` — labelled status for the editor's top row.
   * `resting` — a single status dot, for when the page is at rest.
   * `inline` / `pill` — the older non-editor forms (letters compose).
   */
  variant?: "readout" | "resting" | "inline" | "pill";
}) {
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const reduceMotion = useAppReducedMotion();
  const savedAt = useSavedAt(status, onSaveStart);
  const view = resolveSaveState(
    status,
    syncState,
    isOnline,
    savedAt,
    blockedReason,
  );
  const settled = useSettledReveal(view?.key ?? null, view?.tone === "saved");
  const lastSaved = useLastSaved(view);

  if (variant === "resting") {
    // Lit after a save settles, and the last settled save afterwards. The zen
    // variant opts into showing pending/offline/blocked too, because it has no
    // labelled readout to carry them.
    let restingView: SaveStateView | null = null;
    if (view?.tone === "saved") {
      restingView = settled ? view : null;
    } else if (view && showAllStates) {
      restingView = view;
    } else if (!view) {
      restingView = lastSaved;
    }
    if (!restingView) return null;
    // A synced save rests as a single quiet dot. Anything the writer may need
    // to act on (local-only, offline, blocked, failed) keeps a word next to
    // the dot so the state is never colour-only.
    const showLabel =
      showAllStates &&
      restingView.tone !== "saved" &&
      restingView.tone !== "working";
    return (
      <span
        role="status"
        aria-live="polite"
        title={restingView.announce}
        className={cn(
          "flex h-8 items-center justify-center",
          showLabel &&
            "bg-card/92 border-border/80 rounded-full border px-2.5 backdrop-blur-md",
        )}
      >
        <motion.span
          aria-hidden="true"
          initial={reduceMotion ? false : { opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{
            duration: reduceMotion ? 0 : 0.28,
            ease: [0.22, 1, 0.36, 1],
          }}
          className={cn(
            "block h-1.5 w-1.5 rounded-full",
            DOT_TONE[restingView.tone],
          )}
        />
        {showLabel ? (
          restingView.key === "blocked" && onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              title={restingView.announce}
              className={cn(
                "text-readout focus-visible:ring-ring pointer-events-auto ml-2 max-w-[16rem] cursor-pointer truncate rounded-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none",
                TEXT_TONE[restingView.tone],
              )}
            >
              {restingView.shortLabel} · Retry
            </button>
          ) : (
            <span
              aria-hidden="true"
              className={cn(
                "text-readout ml-2 max-w-[16rem] truncate",
                TEXT_TONE[restingView.tone],
              )}
            >
              {restingView.shortLabel}
            </span>
          )
        ) : null}
        <span className="sr-only">{restingView.announce}</span>
      </span>
    );
  }

  if (variant === "inline" || variant === "pill") {
    if (!view) return null;
    if (variant === "inline") {
      return (
        <span
          role="status"
          aria-live="polite"
          className="flex min-w-0 items-center justify-end gap-1.5"
        >
          <Dot tone={view.tone} pulsing={view.pulsing} />
          <span className={cn("text-readout truncate", TEXT_TONE[view.tone])}>
            {view.label}
          </span>
          <span className="sr-only">{view.announce}</span>
        </span>
      );
    }
    return (
      <div role="status" aria-live="polite">
        <div
          className={cn(
            "bg-card/95 border-border flex items-center gap-2 rounded-md border px-3 py-1.5",
            TEXT_TONE[view.tone],
          )}
        >
          <Dot tone={view.tone} pulsing={view.pulsing} />
          <span className="text-readout">{view.label}</span>
          <span className="sr-only">{view.announce}</span>
        </div>
      </div>
    );
  }

  // The live region wrapper never remounts — only its child swaps — so screen
  // readers announce each state instead of rebuilding the region.
  return (
    <div role="status" aria-live="polite" className="flex items-center">
      <AnimatePresence initial={false} mode="wait">
        {view ? (
          <motion.div
            key={view.key}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.16 }}
            className="flex min-w-0 items-center gap-2"
          >
            <Dot tone={view.tone} pulsing={view.pulsing} />
            {view.key === "blocked" && onRetry ? (
              // The terminal state is the one readout that must be actionable:
              // retrying re-attempts the same encrypted local payload.
              <button
                type="button"
                onClick={onRetry}
                title={view.announce}
                className={cn(
                  "text-readout focus-visible:ring-ring cursor-pointer truncate rounded-sm whitespace-nowrap tabular-nums underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none",
                  TEXT_TONE[view.tone],
                )}
              >
                {compact ? view.shortLabel : view.label} · Retry
              </button>
            ) : (
              <span
                aria-hidden="true"
                className={cn(
                  "text-readout truncate tabular-nums",
                  TEXT_TONE[view.tone],
                )}
              >
                {compact ? view.shortLabel : view.label}
              </span>
            )}
            <span className="sr-only">{view.announce}</span>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function Dot({ tone, pulsing }: { tone: Tone; pulsing?: boolean }) {
  return (
    <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
      {pulsing && (
        <span
          className={cn(
            "absolute inset-0 animate-ping rounded-full opacity-60 motion-reduce:animate-none",
            DOT_TONE[tone],
          )}
        />
      )}
      <span
        className={cn("relative h-1.5 w-1.5 rounded-full", DOT_TONE[tone])}
      />
    </span>
  );
}
