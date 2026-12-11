/**
 * Pure load-resolution for the journal editor's display state.
 *
 * Extracted from JournalEditorShell so the branching that decides WHAT the
 * editor shows is exhaustively unit-testable away from React. This is the
 * fix surface for two classes of data-loss bugs:
 *
 * 1. The zero-knowledge hard-reload race: during the hydration window where
 *    the provider's `isClientEncrypted` flag has not been seeded yet (or the
 *    master key is absent mid-unlock), the old inline logic fell into the
 *    plaintext branch and committed server ciphertext into a freshly mounting
 *    Tiptap instance — whose `content` prop only seeds at creation.
 * 2. The failed-load-as-empty-page bug: a decryption failure or a failed
 *    network fetch used to resolve to the same blank document as a genuinely
 *    empty day, which let autosave overwrite real entries.
 *
 * The resolver now returns an explicit discriminated outcome. Callers may only
 * mount a writable editor for `success_existing_entry` / `success_empty_entry`.
 * Errors never become an empty document.
 *
 * The module deliberately imports NOTHING from the app: callers inject the
 * crypto/cache port, keeping this file deterministic for tests.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { isCiphertext } from "@/lib/crypto-client";

import {
  EMPTY_EDITOR_DOCUMENT,
  isEmptyDocumentPayload,
  isProseMirrorDocument,
  normalizeEditorDocument,
} from "./editor-document";

export { EMPTY_EDITOR_DOCUMENT };

/** Shape returned by DiaryCacheService.getLocalDocument (structural copy). */
export interface CachedDocSnapshot {
  date?: string;
  title: string;
  mood: number | null;
  contentHtml: string;
  contentText: string;
  contentJson: any;
  notebookId?: string;
}

/** Inputs the shell resolves before asking the loader what to display. */
export interface EditorLoadFacts {
  /** Provider has received server-seeded encryption settings. */
  seeded: boolean;
  isClientEncrypted: boolean;
  masterKey: CryptoKey | null;
  date: string;
  /** Server-provided props (ciphertext on zero-knowledge accounts). */
  initialTitle: string;
  initialContent: unknown;
  initialNotebookId?: string | null;
}

/** A single entry fetched on demand when the local copy is missing. */
export interface FetchedEntry {
  /** Ciphertext on zero-knowledge accounts; plaintext on legacy rows. */
  title: unknown;
  contentJson: unknown;
  mood: number | null;
  notebookId?: string | null;
}

/**
 * The local document store can be absent (a blank day), valid, or present but
 * undecryptable. The last case must not be confused with "no entry": silently
 * treating a corrupt local copy as empty is how autosave overwrote real text.
 */
export type LocalDocumentOutcome =
  | { status: "found"; doc: CachedDocSnapshot }
  | { status: "missing" }
  | { status: "error"; error?: unknown };

/**
 * Explicit server-fetch result. Previously `fetchEntry` returned `null` for
 * both "this day has no entry" and "the request failed" — a network error
 * could therefore be mistaken for an empty day and overwritten.
 */
export type FetchEntryOutcome =
  | { status: "entry_found"; entry: FetchedEntry }
  | { status: "entry_not_found" }
  | { status: "network_error"; error?: unknown }
  | { status: "unauthorized" }
  | { status: "locked" }
  | { status: "server_error"; error?: unknown };

/** Injected side effects: cache read, decryption, error reporting. */
export interface EditorLoadPort {
  getLocalDocument(date: string, key: CryptoKey): Promise<LocalDocumentOutcome>;
  decryptText(value: string, key: CryptoKey): Promise<string>;
  onDecryptError(scope: "title" | "content", err: unknown): void;
  /**
   * Cold-device fallback: fetches the day from the server when the local cache
   * has no copy and the route no longer ships the entry as a prop. Must return
   * an explicit outcome — never a bare `null` that conflates "not found" with
   * "could not load".
   */
  fetchEntry?: (date: string, key: CryptoKey) => Promise<FetchEntryOutcome>;
}

// Canonical empty-document handling lives in ./editor-document so every write
// path (resolver, cache ingest, import, autosave) shares one definition.
const isEmptyPayload = isEmptyDocumentPayload;

/** What a freshly-mounted Tiptap should render / autosave should see. */
export interface EditorSeed {
  html: string;
  text: string;
  json: any;
}

/** Fields shared by the two definitive, writable resolutions. */
export interface LoadedEntryPayload {
  commitTitle: string;
  mood: number | null;
  notebookId: string | null;
  contentJson: any;
  editorSeed: EditorSeed;
}

/** Why a writable editor may NOT be mounted. */
export type EditorLoadError =
  | {
      kind: "decryption_error";
      /** Which stored field failed authentication / parsing. */
      scope: "cache" | "title" | "content";
      error?: unknown;
    }
  | {
      kind: "fetch_error";
      reason: "network_error" | "unauthorized" | "server_error";
      error?: unknown;
    }
  | { kind: "locked" }
  | { kind: "invalid_content"; scope: "cache" | "server"; error?: unknown };

export type EditorLoadOutcome =
  /**
   * Nothing may be committed yet — render the spinner. Covers the pre-seed
   * hydration window (THE race being fixed) and the keyless unlock beat.
   */
  | { kind: "loading" }
  /** A definitive display decision for a day that has content. */
  | ({ kind: "success_existing_entry" } & LoadedEntryPayload)
  /** A confirmed, genuinely-new blank page — the ONLY writable blank path. */
  | ({ kind: "success_empty_entry" } & LoadedEntryPayload)
  /** The stored bytes exist but cannot be read. Existing content is preserved. */
  | EditorLoadError;

/** True only for the outcomes that may mount a writable, autosaving editor. */
export function isWritableLoadOutcome(
  outcome: EditorLoadOutcome,
): outcome is
  | ({ kind: "success_existing_entry" } & LoadedEntryPayload)
  | ({ kind: "success_empty_entry" } & LoadedEntryPayload) {
  return (
    outcome.kind === "success_existing_entry" ||
    outcome.kind === "success_empty_entry"
  );
}

function buildPayload(input: {
  title: string;
  mood?: number | null;
  notebookId?: string | null;
  rawContent: unknown;
  editorialHtml?: string;
  editorialText?: string;
}): { payload: LoadedEntryPayload; isEmpty: boolean } {
  const contentJson = normalizeEditorDocument(input.rawContent);
  const isEmpty = isEmptyPayload(input.rawContent) && !input.title;
  return {
    isEmpty,
    payload: {
      commitTitle: input.title ?? "",
      mood: input.mood ?? null,
      notebookId: input.notebookId ?? null,
      contentJson,
      editorSeed: {
        html: input.editorialHtml ?? "",
        text: input.editorialText ?? "",
        json: contentJson,
      },
    },
  };
}

function blankPayload(notebookId: string | null): LoadedEntryPayload {
  return buildPayload({ title: "", notebookId, rawContent: {} }).payload;
}

/**
 * Decides what the editor should show for a given day.
 * Deterministic given (facts, port) — never touches React or globals.
 */
export async function loadEditorContent(
  facts: EditorLoadFacts,
  port: EditorLoadPort,
): Promise<EditorLoadOutcome> {
  // Unknowable-yet window: seeding flips this within one layout effect for
  // real accounts, so waiting costs a paint at most. Committing during it is
  // how server ciphertext historically reached a mounting editor.
  if (!facts.seeded) return { kind: "loading" };
  if (facts.isClientEncrypted && !facts.masterKey) return { kind: "loading" };

  // Legacy (non-ZK) account: server content arrives as plaintext.
  if (!facts.isClientEncrypted) {
    const { payload, isEmpty } = buildPayload({
      title: facts.initialTitle ?? "",
      notebookId: facts.initialNotebookId ?? null,
      rawContent: facts.initialContent ?? {},
    });
    return {
      kind: isEmpty ? "success_empty_entry" : "success_existing_entry",
      ...payload,
    };
  }

  const key = facts.masterKey as CryptoKey;

  // ----- 1. Local encrypted cache (works offline) --------------------------
  const local = await port.getLocalDocument(facts.date, key);
  if (local.status === "error") {
    port.onDecryptError("content", local.error);
    return { kind: "decryption_error", scope: "cache", error: local.error };
  }
  if (local.status === "found") {
    const doc = local.doc;
    const { payload, isEmpty } = buildPayload({
      title: doc.title ?? "",
      mood: doc.mood,
      notebookId: doc.notebookId ?? facts.initialNotebookId ?? null,
      rawContent: doc.contentJson,
      editorialHtml: doc.contentHtml,
      editorialText: doc.contentText,
    });
    return {
      kind: isEmpty ? "success_empty_entry" : "success_existing_entry",
      ...payload,
    };
  }

  // ----- 2. Server props, then a cold-device on-demand fetch ---------------
  let titleSource: unknown = facts.initialTitle;
  let contentSource: unknown = facts.initialContent;
  let fetchedMood: number | null | undefined;
  let fetchedNotebookId: string | null | undefined;

  const propsHaveEntry =
    !isEmptyPayload(titleSource) || !isEmptyPayload(contentSource);

  if (!propsHaveEntry && port.fetchEntry) {
    const fetched = await port.fetchEntry(facts.date, key);
    switch (fetched.status) {
      case "entry_not_found":
        // The ONLY path that may create a genuinely new blank page.
        return {
          kind: "success_empty_entry",
          ...blankPayload(facts.initialNotebookId ?? null),
        };
      case "unauthorized":
        return { kind: "fetch_error", reason: "unauthorized" };
      case "locked":
        return { kind: "locked" };
      case "network_error":
        return {
          kind: "fetch_error",
          reason: "network_error",
          error: fetched.error,
        };
      case "server_error":
        return {
          kind: "fetch_error",
          reason: "server_error",
          error: fetched.error,
        };
      case "entry_found":
        titleSource = fetched.entry.title;
        contentSource = fetched.entry.contentJson;
        fetchedMood = fetched.entry.mood;
        fetchedNotebookId = fetched.entry.notebookId ?? null;
        break;
    }
  }

  // Still nothing to show and no fetch port: a definitive empty day (the
  // caller has told us the props are authoritative).
  if (
    isEmptyPayload(titleSource) &&
    isEmptyPayload(contentSource) &&
    fetchedMood === undefined
  ) {
    return {
      kind: "success_empty_entry",
      ...blankPayload(facts.initialNotebookId ?? null),
    };
  }

  // ----- 3. Strict decryption: any failure is an error, never a blank doc --
  let commitTitle: string;
  if (isCiphertext(titleSource)) {
    try {
      commitTitle = await port.decryptText(titleSource, key);
    } catch (err) {
      port.onDecryptError("title", err);
      return { kind: "decryption_error", scope: "title", error: err };
    }
  } else {
    commitTitle = (titleSource as string) ?? "";
  }

  let rawContent: unknown;
  if (isCiphertext(contentSource)) {
    let decrypted: string;
    try {
      decrypted = await port.decryptText(contentSource, key);
    } catch (err) {
      port.onDecryptError("content", err);
      return { kind: "decryption_error", scope: "content", error: err };
    }
    try {
      rawContent = JSON.parse(decrypted);
    } catch (err) {
      // Ciphertext authenticated but the plaintext is not a document. This is
      // corrupt data, not an empty page — refuse to mount a writable editor.
      port.onDecryptError("content", err);
      return { kind: "invalid_content", scope: "server", error: err };
    }
    // Authenticated JSON that parses to something non-empty but is NOT a
    // ProseMirror document (an array, `{ foo: 1 }`, a bare number) is corrupt,
    // not an empty page. Mounting it would throw in Tiptap and, worse, invite
    // a blank overwrite. Refuse it.
    if (
      !isEmptyPayload(rawContent) &&
      !isProseMirrorDocument(rawContent)
    ) {
      const err = new Error("Decrypted content is not a ProseMirror document");
      port.onDecryptError("content", err);
      return { kind: "invalid_content", scope: "server", error: err };
    }
  } else {
    rawContent = contentSource ?? {};
  }

  const { payload, isEmpty } = buildPayload({
    title: commitTitle,
    mood: fetchedMood,
    notebookId: fetchedNotebookId ?? facts.initialNotebookId ?? null,
    rawContent,
  });
  return {
    kind: isEmpty ? "success_empty_entry" : "success_existing_entry",
    ...payload,
  };
}
