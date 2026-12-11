import { describe, expect, it } from "vitest";

import {
  EMPTY_EDITOR_DOCUMENT,
  isEmptyDocumentPayload,
  isProseMirrorDocument,
  normalizeEditorDocument,
  parseEditorDocument,
} from "./document";

const VALID_DOC = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }],
};

describe("shared document helpers", () => {
  it("exposes one canonical empty document", () => {
    expect(EMPTY_EDITOR_DOCUMENT).toEqual({
      type: "doc",
      content: [{ type: "paragraph" }],
    });
  });

  it("treats keyless and doc-without-content payloads as empty", () => {
    expect(isEmptyDocumentPayload({})).toBe(true);
    expect(isEmptyDocumentPayload({ type: "doc", content: [] })).toBe(true);
    expect(isEmptyDocumentPayload(VALID_DOC)).toBe(false);
  });

  it("only accepts doc-shaped values as ProseMirror documents", () => {
    expect(isProseMirrorDocument(VALID_DOC)).toBe(true);
    expect(isProseMirrorDocument({ foo: 1 })).toBe(false);
    expect(isProseMirrorDocument([])).toBe(false);
  });

  it("normalises empty payloads but never blanks a corrupt one", () => {
    expect(normalizeEditorDocument({})).toEqual(EMPTY_EDITOR_DOCUMENT);
    expect(normalizeEditorDocument(VALID_DOC)).toBe(VALID_DOC);
    // Corrupt payloads pass through unchanged so callers can refuse to mount.
    expect(normalizeEditorDocument({ foo: 1 })).toEqual({ foo: 1 });
  });

  it("classifies empty, valid and corrupt payloads", () => {
    expect(parseEditorDocument({}).status).toBe("empty");
    expect(parseEditorDocument(VALID_DOC).status).toBe("valid");
    expect(parseEditorDocument({ foo: 1 }).status).toBe("corrupt");
  });
});
