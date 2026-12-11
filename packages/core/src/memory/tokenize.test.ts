import { describe, expect, it } from "vitest";

import { dateTerms, termCounts, tokenize } from "./tokenize";

/**
 * Behaviour under test (`tokenize.ts`): the fixed tokenization rules and,
 * critically, that the Intl-free `dateTerms` emits exactly the same tokens as
 * the previous `toLocaleDateString("en-US")` implementation. That equivalence
 * is what lets an existing stored index survive the change unchanged.
 *
 * Mandate, verbatim: "Every persistence change gets compatibility tests."
 */

/** The implementation `dateTerms` replaced, kept here as the oracle. */
function legacyDateTerms(date: string): string[] {
  const [year, month, day] = date.split("-").map(Number);
  const dateObj = new Date(Date.UTC(year!, month! - 1, day!));
  const short = dateObj
    .toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    })
    .toLowerCase();
  const long = dateObj
    .toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    })
    .toLowerCase();
  return tokenize(`${date} ${short} ${long}`);
}

describe("tokenize", () => {
  it("keeps letters and numbers from any script", () => {
    expect(tokenize("Rivière, 2026 — 東京 νερό!")).toEqual([
      "rivière",
      "2026",
      "東京",
      "νερό",
    ]);
  });

  it("treats combining marks as separators (documented current rule)", () => {
    // Bengali vowel signs are marks, not letters, under Unicode's `\p{L}`.
    // Pinned here so a future tokenizer change is a deliberate migration.
    expect(tokenize("নদী")).toEqual(["নদ"]);
  });

  it("drops one-character and over-long tokens", () => {
    expect(tokenize("a ok")).toEqual(["ok"]);
    expect(tokenize("x".repeat(41))).toEqual([]);
  });

  it("counts occurrences in document order", () => {
    expect([...termCounts(["a1", "b2", "a1"])]).toEqual([
      ["a1", 2],
      ["b2", 1],
    ]);
  });
});

describe("dateTerms", () => {
  it("produces the documented forms", () => {
    expect(dateTerms("2026-12-11")).toEqual([
      "2026",
      "12",
      "11",
      "dec",
      "11",
      "2026",
      "december",
      "11",
      "2026",
    ]);
    // The human form uses the unpadded day ("4"), which is a one-character
    // token and is dropped exactly as it was before this change.
    expect(dateTerms("2021-03-04")).toEqual([
      "2021",
      "03",
      "04",
      "mar",
      "2021",
      "march",
      "2021",
    ]);
  });

  it("is byte-identical to the previous Intl implementation", () => {
    const random = (() => {
      let state = 7;
      return () =>
        (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    })();

    for (let i = 0; i < 120; i += 1) {
      const year = 1990 + Math.floor(random() * 40);
      const month = 1 + Math.floor(random() * 12);
      const day = 1 + Math.floor(random() * 28);
      const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      expect(dateTerms(date)).toEqual(legacyDateTerms(date));
    }
  });

  it("ignores a malformed date instead of inventing one", () => {
    expect(dateTerms("not-a-date")).toEqual([]);
    expect(dateTerms("2026-13-01")).toEqual([]);
    expect(dateTerms("2026-00-10")).toEqual([]);
  });
});
