import { describe, expect, it } from "vitest";

import { formatObservationDate } from "./clock";

describe("formatObservationDate", () => {
  it("names the current page Today with its full date underneath", () => {
    const result = formatObservationDate("2026-12-03", "2026-12-03");
    expect(result.primary).toBe("Today");
    expect(result.secondary).toContain("December 3");
  });

  it("names the day before Yesterday", () => {
    const result = formatObservationDate("2026-12-02", "2026-12-03");
    expect(result.primary).toBe("Yesterday");
    expect(result.secondary).toContain("December 2");
  });

  it("keeps the weekday readout for another day in the same month", () => {
    const result = formatObservationDate("2026-12-01", "2026-12-03");
    expect(result.primary).toHaveLength(3);
    expect(result.secondary).toContain("December 1");
  });

  it("falls back to the year for a long-ago page", () => {
    const result = formatObservationDate("2025-09-21", "2026-12-03");
    expect(result.primary).toBe("2025");
    expect(result.secondary).toContain("September 21");
  });

  it("returns the raw date when unparseable", () => {
    expect(formatObservationDate("nope", "2026-12-03")).toEqual({
      primary: "nope",
      secondary: "",
    });
  });
});
