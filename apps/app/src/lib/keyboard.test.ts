import { afterEach, describe, expect, it } from "vitest";

import { hasOpenModal, isEditableTarget } from "./keyboard";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("isEditableTarget", () => {
  it("accepts inputs, textareas and selects", () => {
    for (const tag of ["input", "textarea", "select"]) {
      const element = document.createElement(tag);
      expect(isEditableTarget(element)).toBe(true);
    }
  });

  it("accepts a contenteditable surface and its descendants", () => {
    const editor = document.createElement("div");
    editor.setAttribute("contenteditable", "true");
    const child = document.createElement("span");
    editor.appendChild(child);
    document.body.appendChild(editor);

    expect(isEditableTarget(editor)).toBe(true);
    expect(isEditableTarget(child)).toBe(true);
  });

  it("rejects ordinary page targets and null", () => {
    expect(isEditableTarget(document.body)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});

describe("hasOpenModal", () => {
  it("is false with no dialog in the document", () => {
    expect(hasOpenModal()).toBe(false);
  });

  it("detects an open dialog or sheet", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    document.body.appendChild(dialog);
    expect(hasOpenModal()).toBe(true);
  });

  it("ignores a closed dialog", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "closed");
    document.body.appendChild(dialog);
    expect(hasOpenModal()).toBe(false);
  });
});
