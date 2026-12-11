/**
 * The canonical ProseMirror document helpers now live in `@withink/core` so the
 * native client validates and normalizes documents exactly like the web app.
 *
 * This module remains the stable import surface for the web feature; every
 * existing caller keeps working unchanged.
 */

export {
  EMPTY_EDITOR_DOCUMENT,
  emptyEditorDocument,
  isEmptyDocumentPayload,
  isProseMirrorDocument,
  normalizeEditorDocument,
  parseEditorDocument,
} from "@withink/core/document";
export type { ParsedEditorDocument } from "@withink/core/document";
