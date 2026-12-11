import { describe, expect, it } from "vitest";

import { canOpenGlobalSearch, isSearchChord } from "./search-shortcut";

function keyEvent(overrides: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key: "k",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    isComposing: false,
    defaultPrevented: false,
    target: document.body,
    ...overrides,
  } as unknown as KeyboardEvent;
}

describe("global search shortcut", () => {
  it("accepts Cmd+K and Ctrl+K", () => {
    expect(isSearchChord(keyEvent({ metaKey: true }))).toBe(true);
    expect(isSearchChord(keyEvent({ ctrlKey: true }))).toBe(true);
    expect(isSearchChord(keyEvent({ ctrlKey: true, key: "K" }))).toBe(true);
  });

  it("rejects other modifiers, repeats, IME composition and handled events", () => {
    expect(isSearchChord(keyEvent())).toBe(false);
    expect(isSearchChord(keyEvent({ ctrlKey: true, altKey: true }))).toBe(
      false,
    );
    expect(isSearchChord(keyEvent({ ctrlKey: true, shiftKey: true }))).toBe(
      false,
    );
    expect(isSearchChord(keyEvent({ ctrlKey: true, repeat: true }))).toBe(
      false,
    );
    expect(isSearchChord(keyEvent({ ctrlKey: true, isComposing: true }))).toBe(
      false,
    );
    expect(
      isSearchChord(keyEvent({ ctrlKey: true, defaultPrevented: true })),
    ).toBe(false);
    expect(isSearchChord(keyEvent({ ctrlKey: true, key: "j" }))).toBe(false);
  });

  it("stands down while typing in a field", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    expect(
      canOpenGlobalSearch(keyEvent({ ctrlKey: true, target: input })),
    ).toBe(false);
    input.remove();
  });

  it("stands down while typing in the editor (contenteditable)", () => {
    const editor = document.createElement("div");
    editor.setAttribute("contenteditable", "true");
    document.body.appendChild(editor);
    expect(
      canOpenGlobalSearch(keyEvent({ ctrlKey: true, target: editor })),
    ).toBe(false);
    editor.remove();
  });

  it("stands down while a dialog or sheet is open", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    document.body.appendChild(dialog);
    expect(canOpenGlobalSearch(keyEvent({ ctrlKey: true }))).toBe(false);
    dialog.remove();
  });

  it("opens from a neutral page target", () => {
    expect(canOpenGlobalSearch(keyEvent({ ctrlKey: true }))).toBe(true);
  });
});
