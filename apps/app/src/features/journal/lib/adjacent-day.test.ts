import { describe, expect, it } from "vitest";

import {
  describeAdjacentDayReason,
  resolveAdjacentDay,
  type AdjacentDayContext,
} from "./adjacent-day";

function context(
  overrides: Partial<AdjacentDayContext> = {},
): AdjacentDayContext {
  return {
    date: "2026-12-03",
    today: "2026-12-03",
    windowStart: null,
    hasEntry: () => false,
    ...overrides,
  };
}

describe("resolveAdjacentDay", () => {
  it("rolls back across a month boundary", () => {
    const result = resolveAdjacentDay(
      "prev",
      context({ date: "2026-03-01", today: "2026-03-01" }),
    );
    expect(result).toEqual({
      date: "2026-02-28",
      disabled: false,
      disabledReason: null,
    });
  });

  it("rolls back across a year boundary", () => {
    expect(
      resolveAdjacentDay(
        "prev",
        context({ date: "2026-01-01", today: "2026-01-01" }),
      ).date,
    ).toBe("2025-12-31");
  });

  it("handles leap years", () => {
    expect(
      resolveAdjacentDay(
        "prev",
        context({ date: "2024-03-01", today: "2024-03-01" }),
      ).date,
    ).toBe("2024-02-29");
  });

  it("rolls forward across a month and year boundary", () => {
    expect(
      resolveAdjacentDay(
        "next",
        context({ date: "2025-12-31", today: "2026-01-01" }),
      ).date,
    ).toBe("2026-01-01");
  });

  it("disables next only beyond today", () => {
    const atToday = resolveAdjacentDay(
      "next",
      context({ date: "2026-12-03", today: "2026-12-03" }),
    );
    expect(atToday.disabled).toBe(true);
    expect(atToday.disabledReason).toBe("future");

    const yesterday = resolveAdjacentDay(
      "next",
      context({ date: "2026-12-02", today: "2026-12-03" }),
    );
    expect(yesterday.disabled).toBe(false);
    expect(yesterday.date).toBe("2026-12-03");
  });

  it("allows a day at the window edge but blocks an empty day before it", () => {
    const edge = resolveAdjacentDay(
      "prev",
      context({
        date: "2026-11-20",
        today: "2026-12-03",
        windowStart: "2026-11-19",
      }),
    );
    expect(edge.date).toBe("2026-11-19");
    expect(edge.disabled).toBe(false);

    const beyond = resolveAdjacentDay(
      "prev",
      context({
        date: "2026-11-19",
        today: "2026-12-03",
        windowStart: "2026-11-19",
      }),
    );
    expect(beyond.disabled).toBe(true);
    expect(beyond.disabledReason).toBe("window");
  });

  it("keeps an existing page beyond the window readable", () => {
    const result = resolveAdjacentDay(
      "prev",
      context({
        date: "2026-11-19",
        today: "2026-12-03",
        windowStart: "2026-11-19",
        hasEntry: (date) => date === "2026-11-18",
      }),
    );
    expect(result.disabled).toBe(false);
    expect(result.date).toBe("2026-11-18");
  });

  it("treats a null window as unlimited", () => {
    const result = resolveAdjacentDay(
      "prev",
      context({
        date: "2020-01-01",
        today: "2026-12-03",
        windowStart: null,
      }),
    );
    expect(result.disabled).toBe(false);
    expect(result.date).toBe("2019-12-31");
  });
});

describe("describeAdjacentDayReason", () => {
  it("explains both disabled states in plain language", () => {
    expect(describeAdjacentDayReason("future")).toMatch(/future/i);
    expect(describeAdjacentDayReason("window")).toMatch(/writing window/i);
  });
});
