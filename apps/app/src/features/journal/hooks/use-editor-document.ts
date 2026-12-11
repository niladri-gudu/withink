"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";

import {
  canSafelySave as deriveCanSafelySave,
  describeLoadFailure,
  editorLoadReducer,
  initialEditorLoadState,
  isLoadResolved,
  isLoadUnresolved,
} from "../lib/editor-lifecycle";
import {
  decideResolutionTarget,
  payloadSignature,
} from "../lib/editor-resolution";
import { EMPTY_EDITOR_DOCUMENT } from "../services/editor-document";
import {
  isWritableLoadOutcome,
  loadEditorContent,
  type EditorLoadPort,
} from "../services/editor-load";
import type { AutoSaveData } from "./use-auto-save";

/** Block shapes the primary toolbar row cannot express. */
const BLOCK_STATE_BLOCKS = [
  "heading",
  "strike",
  "highlight",
  "orderedList",
  "blockquote",
  "codeBlock",
  "code",
];

/** Bounded wait before the passive spinner becomes an actionable state. */
const LOAD_STALL_MS = 12_000;
/** Delay before the spinner earns a text label. */
const LOADER_LABEL_MS = 1_500;

/** The slice of the TipTap instance this lifecycle actually uses. */
export interface MountedEditor {
  getJSON: () => unknown;
  getHTML: () => string;
  getText: () => string;
  isDestroyed: boolean;
  isActive: (name: string) => boolean;
  on: (event: string, handler: () => void) => void;
  commands: {
    setContent: (value: unknown) => void;
    blur: () => void;
    focus: (position: "end") => void;
  };
  state: { selection: { from: number; to: number } };
}

interface Selection {
  from: number;
  to: number;
}

interface BlockState {
  active: boolean;
  inSelection: boolean;
}

export interface UseEditorDocumentOptions {
  date: string;
  initialTitle: string;
  initialContent: unknown;
  initialMood: number | null;
  initialNotebookId?: string | null;
  isClientEncrypted: boolean;
  masterKey: CryptoKey | null;
  /** The provider has received server-seeded encryption settings. */
  seeded: boolean;
  port: EditorLoadPort;
  /** Filing target, owned by `useNotebookFiling`. */
  notebookId: string | null;
  setNotebookId: (next: string | null) => void;
}

/**
 * Owns the editor document's lifecycle: resolving what to show, committing or
 * repainting the mounted editor, readiness, and the bounded wait. Autosave,
 * sync, and chrome are separate hooks; this one only answers "what document is
 * on screen, and may it be written?".
 */
export function useEditorDocument({
  date,
  initialTitle,
  initialContent,
  initialMood,
  initialNotebookId,
  isClientEncrypted,
  masterKey,
  seeded,
  port,
  notebookId,
  setNotebookId,
}: UseEditorDocumentOptions) {
  const [state, dispatch] = useReducer(
    editorLoadReducer,
    date,
    initialEditorLoadState,
  );

  // The shell remounts per date (`key={date}`), but the lifecycle stays
  // correct if a caller reuses it: a new date resets to unresolved.
  if (state.date !== date) {
    dispatch({ type: "navigate", date });
  }

  const [title, setTitle] = useState("");
  const [mood, setMood] = useState<number | null>(initialMood);
  const [decryptedContent, setDecryptedContent] = useState<unknown>(null);
  const [editorContent, setEditorContent] = useState({
    html: "",
    text: "",
    // Never `{}`: a canonical empty document so no write path ever hands
    // Tiptap (or the sync queue) an invalid, unmountable payload.
    json: EMPTY_EDITOR_DOCUMENT as unknown,
  });
  /**
   * The mounted editor, tagged with the date it belongs to. Deriving the
   * public value per date means a day switch can never render a stale
   * (destroyed) TipTap instance: reading `.commands` on one throws.
   */
  const [editorForDate, setEditorForDate] = useState<{
    date: string;
    editor: MountedEditor;
  } | null>(null);
  const [readyForDate, setReadyForDate] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [blockState, setBlockState] = useState<BlockState>({
    active: false,
    inSelection: false,
  });

  /** Ref mirror so async load resolutions see the live instance immediately. */
  const editorInstanceRef = useRef<MountedEditor | null>(null);
  /** Raw signature of the last payload committed to UI state. */
  const appliedJsonSigRef = useRef<string | null>(null);
  /**
   * The writer has typed a title / chosen a mood in this session. A late
   * re-resolution must never overwrite their own input with the stored value.
   */
  const titleTouchedRef = useRef(false);
  const moodTouchedRef = useRef(false);
  /**
   * Normalized getJSON() snapshot captured when the live editor mounted. A
   * later re-resolution may repaint only while the live document still equals
   * this snapshot — user typing diverges it and always wins.
   */
  const consumedDocSignatureRef = useRef<string | null>(null);
  /** The date a successful resolution belongs to (guards stale writes). */
  const loadedDateRef = useRef<string | null>(null);
  /** Track the last date the loader ran for so per-date refs reset once. */
  const loadDateRef = useRef<string | null>(null);

  const [stalledFor, setStalledFor] = useState<string | null>(null);
  const [loaderLabelFor, setLoaderLabelFor] = useState<string | null>(null);

  // Resolve what the editor displays for THIS date. Every branch decision
  // lives in the pure resolver so the unseeded / keyless windows can never
  // feed server ciphertext into a mounting Tiptap.
  useEffect(() => {
    let cancelled = false;
    const attempt = state.attempt;

    // Per-date refs reset here (not via setState): a day switch must not let
    // a previous day's signatures/instance suppress or repaint the new one.
    if (loadDateRef.current !== date) {
      loadDateRef.current = date;
      loadedDateRef.current = null;
      appliedJsonSigRef.current = null;
      consumedDocSignatureRef.current = null;
      editorInstanceRef.current = null;
      titleTouchedRef.current = false;
      moodTouchedRef.current = false;
    }

    void loadEditorContent(
      {
        seeded,
        isClientEncrypted,
        masterKey,
        date,
        initialTitle,
        initialContent,
        initialNotebookId,
      },
      port,
    )
      .then((outcome) => {
        if (cancelled || outcome.kind === "loading") return;

        if (isWritableLoadOutcome(outcome)) {
          loadedDateRef.current = date;
          dispatch({ type: "resolved", date, attempt });

          const nextSignature = payloadSignature(outcome.contentJson);
          const liveEditor = editorInstanceRef.current;
          const documentUntouched =
            liveEditor !== null &&
            consumedDocSignatureRef.current !== null &&
            payloadSignature(liveEditor.getJSON()) ===
              consumedDocSignatureRef.current;

          const duplicatePayload = nextSignature === appliedJsonSigRef.current;
          const target = decideResolutionTarget({
            hasLiveEditor: liveEditor !== null,
            duplicatePayload,
            documentUntouched,
          });
          if (target === "skip") {
            // A body repaint skipped because the writer has edited must still
            // advance the applied signature: the payload WAS applied, and an
            // identical re-resolution should stay deduped.
            if (!duplicatePayload) appliedJsonSigRef.current = nextSignature;
            return;
          }
          appliedJsonSigRef.current = nextSignature;

          if (target === "mount") {
            // First visibility: hand off to React; the mount consumes these.
            setTitle(outcome.commitTitle);
            setMood(outcome.mood ?? null);
            setNotebookId(outcome.notebookId ?? null);
            setDecryptedContent(outcome.contentJson);
            setEditorContent(outcome.editorSeed);
            return;
          }

          // A mounted editor still shows an older resolution. Repaint only
          // while its document equals the mount-time snapshot.
          if (outcome.commitTitle !== undefined && !titleTouchedRef.current) {
            setTitle(outcome.commitTitle);
          }
          if (!moodTouchedRef.current) {
            setMood(outcome.mood ?? null);
          }
          setNotebookId(outcome.notebookId ?? null);

          liveEditor!.commands.setContent(outcome.contentJson);
          consumedDocSignatureRef.current = payloadSignature(
            liveEditor!.getJSON(),
          );
          setDecryptedContent(outcome.contentJson);
          return;
        }

        // Failure. A date that already resolved keeps showing its content: a
        // transient re-resolve error must never replace what the user sees.
        if (loadedDateRef.current === date) return;
        dispatch({
          type: "failed",
          date,
          attempt,
          failure: describeLoadFailure(outcome),
        });
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Failed to load entry content:", err);
        if (loadedDateRef.current === date) return;
        dispatch({
          type: "failed",
          date,
          attempt,
          failure: {
            kind: "fetch_error",
            title: "This page couldn't be loaded",
            message:
              "We couldn't open this page. Your saved content has not been changed.",
            recoverable: true,
          },
        });
      });

    return () => {
      cancelled = true;
    };
  }, [
    seeded,
    initialTitle,
    initialContent,
    initialNotebookId,
    isClientEncrypted,
    masterKey,
    date,
    port,
    state.attempt,
    setNotebookId,
  ]);

  const retryLoad = useCallback(() => {
    dispatch({ type: "retry", date });
  }, [date]);

  // The mounted editor: capture its mount-time document so re-resolutions can
  // tell "still untouched" from "the writer has typed".
  const handleEditorReady = useCallback(
    (editor: MountedEditor) => {
      const live = editor;
      editorInstanceRef.current = live;
      consumedDocSignatureRef.current = payloadSignature(live.getJSON());
      setEditorForDate({ date, editor: live });
      setReadyForDate(date);
      const syncSelection = () => {
        const { from, to } = live.state.selection;
        setSelection({ from, to });
        setBlockState({
          active: BLOCK_STATE_BLOCKS.some((name) => live.isActive(name)),
          inSelection: from !== to,
        });
      };
      syncSelection();
      live.on("selectionUpdate", syncSelection);
      live.on("transaction", syncSelection);
    },
    [date],
  );

  const handleEditorChange = useCallback(
    (snapshot: { html: string; text: string; json: unknown }) => {
      setEditorContent(snapshot);
    },
    [],
  );

  const updateTitle = useCallback((next: string) => {
    titleTouchedRef.current = true;
    setTitle(next);
  }, []);

  const updateMood = useCallback((next: number | null) => {
    moodTouchedRef.current = true;
    setMood(next);
  }, []);

  /** Put the caret at the end — read the live ref at click time, not render. */
  const focusEditorEnd = useCallback(() => {
    editorInstanceRef.current?.commands.focus("end");
  }, []);

  // Cross the editor's debounce synchronously when the page is hidden: read
  // the mounted editor so an abrupt close is caught up to the last keystroke.
  const getLiveData = useCallback((): AutoSaveData | null => {
    const editor = editorInstanceRef.current;
    // A destroyed editor is a teardown race, not an empty page: report
    // "nothing live" so callers keep the last committed snapshot.
    if (!editor || editor.isDestroyed) return null;
    const html = editor.getHTML();
    return {
      date,
      title,
      mood,
      contentHtml: html === "<p></p>" ? "" : html,
      contentText: editor.getText().trim(),
      contentJson: editor.getJSON(),
      notebookId: notebookId ?? undefined,
    };
  }, [date, title, mood, notebookId]);

  const loadResolved = isLoadResolved(state);
  const unresolved = isLoadUnresolved(state);
  const editorInstance =
    editorForDate?.date === date ? editorForDate.editor : null;
  const editorReady = readyForDate === date;
  const masterKeyAvailable = isClientEncrypted ? !!masterKey : true;
  const loadFailure = state.failure;

  // Bounded loading: if no definitive state lands, stop spinning and offer an
  // explicit way forward. The signature keys the timers to the current
  // date/attempt/unlock, so a retry or day change clears them without a
  // state-reset effect.
  const stallSignature = useMemo(
    () =>
      `${date}:${state.attempt}:${isClientEncrypted}:${!!masterKey}:${seeded}`,
    [date, state.attempt, isClientEncrypted, masterKey, seeded],
  );

  useEffect(() => {
    if (!unresolved) return;
    const timer = setTimeout(
      () => setStalledFor(stallSignature),
      LOAD_STALL_MS,
    );
    return () => clearTimeout(timer);
  }, [unresolved, stallSignature]);

  useEffect(() => {
    if (!unresolved) return;
    const timer = setTimeout(
      () => setLoaderLabelFor(stallSignature),
      LOADER_LABEL_MS,
    );
    return () => clearTimeout(timer);
  }, [unresolved, stallSignature]);

  return {
    // document
    title,
    setTitle: updateTitle,
    mood,
    setMood: updateMood,
    decryptedContent,
    editorContent,
    editorInstance,
    editorInstanceRef,
    selection,
    blockState,
    // lifecycle
    loadResolved,
    isUnlocked: loadResolved && decryptedContent !== null,
    loadFailure,
    editorReady,
    canSafelySave: deriveCanSafelySave(state, editorReady, masterKeyAvailable),
    keyless: isClientEncrypted && !masterKey,
    loadStalled: unresolved && stalledFor === stallSignature,
    showLoaderLabel: unresolved && loaderLabelFor === stallSignature,
    // actions
    retryLoad,
    handleEditorReady,
    handleEditorChange,
    focusEditorEnd,
    getLiveData,
  };
}

/** The document lifecycle's public surface, for presentational components. */
export type EditorDocumentController = ReturnType<typeof useEditorDocument>;
