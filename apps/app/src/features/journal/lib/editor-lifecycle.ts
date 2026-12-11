/**
 * The editor's load lifecycle as a pure, deterministic reducer.
 *
 * Extracted from `journal-editor-shell.tsx` so the "what may the editor show
 * for this date" decision is testable without React, timers, or the cache.
 * The reducer owns NO I/O: the hook around it runs `loadEditorContent` and
 * dispatches the outcome. Keeping the stale-response guards here means the
 * same rules protect every caller and can be exercised exhaustively.
 *
 * Invariants encoded by the transition table:
 *
 * - E5 (no stale async initialization): a resolution is only accepted for the
 *   active `(date, attempt)`. A response from a superseded retry, or for a
 *   different date, is ignored.
 * - E9 (recoverable lifecycle): a failure is a first-class state with a retry
 *   transition, never a permanently stuck editor.
 * - A transient re-resolve error must never replace content the reader can
 *   already see: a failure after `resolved` is ignored.
 */

import type { EditorLoadError } from "../services/editor-load";

export type LoadStatus = "unresolved" | "resolved" | "failed";

/** User-facing description of a load error. */
export interface LoadFailureState {
  kind: EditorLoadError["kind"];
  title: string;
  message: string;
  recoverable: boolean;
}

export interface EditorLoadState {
  /** The entry this lifecycle currently targets. */
  date: string;
  /** Explicit retry generation. Responses for an older attempt are stale. */
  attempt: number;
  status: LoadStatus;
  failure: LoadFailureState | null;
}

export type EditorLoadEvent =
  | { type: "navigate"; date: string }
  | { type: "retry"; date: string }
  | { type: "resolved"; date: string; attempt: number }
  | {
      type: "failed";
      date: string;
      attempt: number;
      failure: LoadFailureState;
    };

export function initialEditorLoadState(date: string): EditorLoadState {
  return { date, attempt: 0, status: "unresolved", failure: null };
}

export function editorLoadReducer(
  state: EditorLoadState,
  event: EditorLoadEvent,
): EditorLoadState {
  switch (event.type) {
    case "navigate": {
      if (event.date === state.date) return state;
      return initialEditorLoadState(event.date);
    }
    case "retry": {
      if (event.date !== state.date) return state;
      return {
        date: state.date,
        attempt: state.attempt + 1,
        status: "unresolved",
        failure: null,
      };
    }
    case "resolved": {
      if (event.date !== state.date || event.attempt !== state.attempt) {
        return state;
      }
      // Deduplicate the already-resolved state so a streamed RSC refresh does
      // not churn the identity of the lifecycle object.
      if (state.status === "resolved" && state.failure === null) return state;
      return { ...state, status: "resolved", failure: null };
    }
    case "failed": {
      if (event.date !== state.date || event.attempt !== state.attempt) {
        return state;
      }
      // Never replace visible content with an error from a re-resolution.
      if (state.status === "resolved") return state;
      return { ...state, status: "failed", failure: event.failure };
    }
  }
}

/** True only for a definitive, writable resolution for the active date. */
export function isLoadResolved(state: EditorLoadState): boolean {
  return state.status === "resolved";
}

/**
 * The single write-safety condition for autosave: a definitive resolution,
 * a mounted editor, and the key needed to persist (when the account is ZK).
 */
export function canSafelySave(
  state: EditorLoadState,
  editorReady: boolean,
  masterKeyAvailable: boolean,
): boolean {
  return isLoadResolved(state) && editorReady && masterKeyAvailable;
}

/** The page is still waiting for a definitive outcome (spinner state). */
export function isLoadUnresolved(state: EditorLoadState): boolean {
  return state.status === "unresolved";
}

/** Describe an error outcome for display. Pure: no logging, no I/O. */
export function describeLoadFailure(
  outcome: EditorLoadError,
): LoadFailureState {
  switch (outcome.kind) {
    case "decryption_error":
    case "invalid_content":
      return {
        kind: outcome.kind,
        title: "This entry couldn't be opened",
        message:
          "We couldn't decrypt this entry. Your saved content has not been changed.",
        recoverable: true,
      };
    case "locked":
      return {
        kind: "locked",
        title: "Your diary is locked",
        message:
          "Unlock your diary to read this page. Nothing has been changed.",
        recoverable: true,
      };
    case "fetch_error":
      return {
        kind: "fetch_error",
        title: "This page couldn't be loaded",
        message:
          outcome.reason === "unauthorized"
            ? "Your session needs refreshing before this page can load. Your saved content has not been changed."
            : outcome.reason === "network_error"
              ? "We couldn't reach the server to load this page. Your saved content has not been changed."
              : "We couldn't open this page right now. Your saved content has not been changed.",
        recoverable: true,
      };
  }
}
