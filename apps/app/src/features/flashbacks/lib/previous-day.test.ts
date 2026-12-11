import { describe, expect, it } from "vitest";

import { resolvePreviousFlashbackDay } from "./previous-day";

describe("resolvePreviousFlashbackDay", () => {
  it("rolls across month, year and leap boundaries", () => {
    expect(resolvePreviousFlashbackDay("2026-03-01").date).toBe("2026-02-28");
    expect(resolvePreviousFlashbackDay("2024-03-01").date).toBe("2024-02-29");
    expect(resolvePreviousFlashbackDay("2026-01-01").date).toBe("2025-12-31");
  });

  it("disables the target when the archive knows that day is empty", () => {
    expect(
      resolvePreviousFlashbackDay("2026-07-10", ["2026-07-10"]).written,
    ).toBe(false);
    expect(
      resolvePreviousFlashbackDay("2026-07-10", ["2026-07-10", "2026-07-09"])
        .written,
    ).toBe(true);
  });

  it("stays enabled when archive dates are unknown (legacy fallback)", () => {
    expect(resolvePreviousFlashbackDay("2026-07-10").written).toBe(true);
  });
});
