import { describe, expect, it } from "vitest";

import {
  EMPTY_EDITOR_DOCUMENT,
  isEmptyDocumentPayload,
  isProseMirrorDocument,
  normalizeEditorDocument,
  parseEditorDocument,
} from "./editor-document";

const VALID_DOC = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }],
};

describe("EMPTY_EDITOR_DOCUMENT", () => {
  it("is the canonical valid empty ProseMirror document", () => {
    expect(EMPTY_EDITOR_DOCUMENT).toEqual({
      type: "doc",
      content: [{ type: "paragraph" }],
    });
  });
});

describe("isEmptyDocumentPayload", () => {
  it.each([
    null,
    undefined,
    "",
    {},
    { type: "doc" },
    { type: "doc", content: [] },
  ])("treats %j as empty", (value) => {
    expect(isEmptyDocumentPayload(value)).toBe(true);
  });

  it.each([VALID_DOC, { type: "paragraph" }, [], 42, { foo: 1 }])(
    "treats %j as not empty",
    (value) => {
      expect(isEmptyDocumentPayload(value)).toBe(false);
    },
  );
});

describe("isProseMirrorDocument", () => {
  it("accepts a document-shaped value", () => {
    expect(isProseMirrorDocument(VALID_DOC)).toBe(true);
    expect(isProseMirrorDocument({ type: "doc", content: [] })).toBe(true);
  });

  it.each([null, "", {}, { type: "doc" }, [], 42, { type: "paragraph" }])(
    "rejects %j",
    (value) => {
      expect(isProseMirrorDocument(value)).toBe(false);
    },
  );
});

describe("normalizeEditorDocument", () => {
  it("replaces an empty payload with a fresh canonical document", () => {
    const first = normalizeEditorDocument({});
    expect(first).toEqual(EMPTY_EDITOR_DOCUMENT);
    expect(first).not.toBe(EMPTY_EDITOR_DOCUMENT);
  });

  it("passes a real document through by identity", () => {
    expect(normalizeEditorDocument(VALID_DOC)).toBe(VALID_DOC);
  });

  it("does NOT blank a non-empty but non-document payload", () => {
    const corrupt = { foo: 1 };
    expect(normalizeEditorDocument(corrupt)).toBe(corrupt);
  });
});

describe("parseEditorDocument", () => {
  it("classifies empties", () => {
    expect(parseEditorDocument({}).status).toBe("empty");
    expect(parseEditorDocument("").status).toBe("empty");
    expect(parseEditorDocument((parseEditorDocument({}) as { doc: unknown }).doc).status).toBe(
      "valid",
    );
  });

  it("classifies valid documents", () => {
    const parsed = parseEditorDocument(VALID_DOC);
    expect(parsed.status).toBe("valid");
    if (parsed.status === "valid") expect(parsed.doc).toBe(VALID_DOC);
  });

  it("classifies non-empty non-documents as corrupt", () => {
    expect(parseEditorDocument({ foo: 1 }).status).toBe("corrupt");
    expect(parseEditorDocument([]).status).toBe("corrupt");
    expect(parseEditorDocument(42).status).toBe("corrupt");
  });
});
