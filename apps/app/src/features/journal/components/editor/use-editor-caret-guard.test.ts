import { describe, expect, it } from "vitest";

import { computeCaretScrollDelta } from "./use-editor-caret-guard";

describe("computeCaretScrollDelta", () => {
  const visible = { top: 56, bottom: 400 };

  it("leaves a caret inside the visible box alone", () => {
    expect(computeCaretScrollDelta({ top: 120, bottom: 140 }, visible)).toBe(0);
  });

  it("scrolls down when the caret falls under the keyboard/dock", () => {
    // bottom 420 is 20px past the visible edge; + 8px breathing room.
    expect(computeCaretScrollDelta({ top: 400, bottom: 420 }, visible)).toBe(
      28,
    );
  });

  it("scrolls up when the caret is behind the header", () => {
    expect(computeCaretScrollDelta({ top: 30, bottom: 50 }, visible)).toBe(-34);
  });

  it("does not oscillate when the caret sits exactly on an edge", () => {
    expect(computeCaretScrollDelta({ top: 57, bottom: 400 }, visible)).toBe(0);
  });
});
