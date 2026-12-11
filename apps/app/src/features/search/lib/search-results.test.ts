import type { CachedEntryMetadata } from "@withink/core/timeline";
import { describe, expect, it } from "vitest";

import { buildLocalSearchResults } from "./search-results";

function record(
  date: string,
  title: string,
  contentText: string,
  overrides: Partial<CachedEntryMetadata> = {},
): CachedEntryMetadata {
  return {
    date,
    title,
    snippet: contentText.slice(0, 40),
    contentText,
    wordCount: contentText.split(/\s+/).length,
    mood: null,
    updatedAt: `${date}T12:00:00.000Z`,
    v: 3,
    ...overrides,
  };
}

describe("buildLocalSearchResults", () => {
  const entries = [
    record("2026-07-01", "A quiet morning", "The moon was still up."),
    record("2026-06-15", "Rain", "The garden drank all afternoon."),
    record("2026-05-02", "Notes", "Nothing in particular happened."),
  ];

  it("returns nothing for an empty query", () => {
    expect(buildLocalSearchResults(entries, "   ", "2026-12-03")).toEqual([]);
  });

  it("matches full text and title, shaping date/title/snippet", () => {
    const results = buildLocalSearchResults(entries, "garden", "2026-12-03");
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      date: "2026-06-15",
      title: "Rain",
    });
    expect(results[0]?.snippet).toContain("garden");
  });

  it("matches human-readable date forms", () => {
    const results = buildLocalSearchResults(entries, "Jul 1", "2026-12-03");
    expect(results.map((result) => result.date)).toEqual(["2026-07-01"]);
  });

  it("ranks title matches above body matches", () => {
    const results = buildLocalSearchResults(
      [
        record("2026-07-02", "Ordinary", "garden notes in the body"),
        record("2026-07-01", "Garden", "a note about the weather"),
      ],
      "garden",
      "2026-12-03",
    );
    expect(results.map((result) => result.date)).toEqual([
      "2026-07-01",
      "2026-07-02",
    ]);
    expect(results[0]?.matchedIn).toBe("title");
  });

  it("ranks an exact phrase above a loose multi-token match", () => {
    const results = buildLocalSearchResults(
      [
        record("2026-07-03", "Weather", "the rain came later than summer"),
        record("2026-07-01", "Weather", "summer rain came early"),
      ],
      "summer rain",
      "2026-12-03",
    );
    expect(results[0]?.date).toBe("2026-07-01");
  });

  it("matches when one token is in the title and another in the body", () => {
    const results = buildLocalSearchResults(
      [
        record("2026-07-01", "Garden", "the weather turned"),
        record("2026-07-02", "Garden", "the weather and the rain turned"),
      ],
      "garden rain",
      "2026-12-03",
    );
    expect(results.map((result) => result.date)).toEqual(["2026-07-02"]);
  });

  it("boosts a date-term match above an ordinary body match", () => {
    const results = buildLocalSearchResults(
      [
        record("2026-07-02", "Weather", "the fourth of July"),
        record("2026-07-04", "Holiday", "fireworks"),
      ],
      "2026-07-04",
      "2026-12-03",
    );
    expect(results[0]?.date).toBe("2026-07-04");
    expect(results[0]?.matchedIn).toBe("date");
  });

  it("returns every ranked row when no page size is given", () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      record(
        `2026-07-${String((index % 28) + 1).padStart(2, "0")}`,
        "Garden",
        `garden note ${index}`,
      ),
    );
    expect(buildLocalSearchResults(many, "garden", "2026-12-03")).toHaveLength(
      30,
    );
    expect(
      buildLocalSearchResults(many, "garden", "2026-12-03", 24),
    ).toHaveLength(24);
  });

  it("falls back to an untitled label and caps the rows", () => {
    const results = buildLocalSearchResults(
      [
        record("2026-07-03", "  ", "one"),
        record("2026-07-02", "b", "two"),
        record("2026-07-01", "c", "three"),
      ],
      "o",
      "2026-12-03",
      2,
    );
    expect(results).toHaveLength(2);
    expect(results.some((result) => result.title === "Untitled page")).toBe(
      true,
    );
  });
});
