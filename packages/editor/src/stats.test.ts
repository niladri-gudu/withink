import { describe, expect, it } from "vitest";

import { computeWritingStats } from "./stats";

describe("computeWritingStats", () => {
  it("reports zeroes for an empty page", () => {
    expect(computeWritingStats({ text: "", wordCount: 0 })).toEqual({
      wordCount: 0,
      characters: 0,
      readingMinutes: 0,
      paragraphs: 0,
    });
  });

  it("counts characters without whitespace and paragraphs on blank lines", () => {
    const stats = computeWritingStats({ text: "hello world\n\nsecond line" });
    expect(stats.wordCount).toBe(4);
    expect(stats.characters).toBe("helloworldsecondline".length);
    expect(stats.paragraphs).toBe(2);
    expect(stats.readingMinutes).toBe(1);
  });

  it("counts Bengali, Japanese and Korean letters instead of collapsing to one word", () => {
    expect(computeWritingStats({ text: "আমি বাংলায় লিখি" }).wordCount).toBeGreaterThan(3);
    expect(computeWritingStats({ text: "今日は良い日" }).wordCount).toBeGreaterThan(5);
    expect(computeWritingStats({ text: "안녕 하세요" }).wordCount).toBeGreaterThan(4);
  });

  it("rounds reading time up at 220 words per minute", () => {
    expect(computeWritingStats({ text: "", wordCount: 221 }).readingMinutes).toBe(2);
  });
});
