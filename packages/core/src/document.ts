/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Canonical ProseMirror document handling for the journal.
 *
 * A single home for the "is this a document, and what is the valid empty one?"
 * question, shared by the web editor, the web cache ingest path, and the native
 * cache ingest path. Tiptap logs `Unknown node type: undefined` and fails to
 * initialise when handed `{}`, which historically left a blank,
 * autosave-disabled page. Empty payloads must ALWAYS become the canonical empty
 * document below, and a non-empty payload that is not document-shaped must be
 * treated as corrupt — never silently replaced with a blank page (that would
 * overwrite a real entry).
 */

/** The one valid empty ProseMirror document. */
export const EMPTY_EDITOR_DOCUMENT = {
  type: "doc",
  content: [{ type: "paragraph" }],
} as const;

/** A fresh, mutable copy so callers never share a frozen literal. */
export function emptyEditorDocument(): {
  type: "doc";
  content: { type: "paragraph" }[];
} {
  return { type: "doc", content: [{ type: "paragraph" }] };
}

/**
 * True when a payload carries no document at all: null/undefined, the empty
 * string, a key-less object, or a `doc` node with no content nodes.
 */
export function isEmptyDocumentPayload(value: unknown): boolean {
  if (value == null || value === "") return true;
  if (typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length === 0) return true;
  // `{ type: "doc" }` or `{ type: "doc", content: [] }` reads as empty.
  if (record.type === "doc") {
    const content = record.content;
    return !Array.isArray(content) || content.length === 0;
  }
  return false;
}

/** True when a value is document-shaped enough for ProseMirror to mount. */
export function isProseMirrorDocument(value: unknown): boolean {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record.type === "doc" && Array.isArray(record.content);
}

/**
 * Normalises a loaded payload for Tiptap. Empty payloads become the canonical
 * empty document; document-shaped values pass through by identity; any other
 * non-empty value (an array, a number, `{ foo: 1 }`) is returned unchanged so
 * the caller can flag it as corrupt rather than blank it.
 */
export function normalizeEditorDocument(value: unknown): any {
  if (isEmptyDocumentPayload(value)) return emptyEditorDocument();
  return value;
}

/**
 * Validates a decrypted JSON payload as a mountable document.
 * - `empty`    — nothing was written; use the canonical empty document.
 * - `valid`    — a real ProseMirror document.
 * - `corrupt`  — non-empty but not a document. Refuse to mount/overwrite.
 */
export type ParsedEditorDocument =
  | { status: "empty"; doc: any }
  | { status: "valid"; doc: any }
  | { status: "corrupt" };

export function parseEditorDocument(value: unknown): ParsedEditorDocument {
  if (isEmptyDocumentPayload(value)) {
    return { status: "empty", doc: emptyEditorDocument() };
  }
  if (isProseMirrorDocument(value)) {
    return { status: "valid", doc: value };
  }
  return { status: "corrupt" };
}
