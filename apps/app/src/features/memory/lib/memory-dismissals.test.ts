import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  dismissMemories,
  parseDismissals,
  pruneDismissals,
  readDismissalsRaw,
  subscribeToDismissals,
} from "./memory-dismissals";

/**
 * Behaviour under test (`memory-dismissals.ts`, created this session; it had
 * no prior test file): 90-day TTL pruning, per-account keying, unreadable
 * snapshot tolerance, and change notification to same-tab subscribers.
 *
 * Mandate, verbatim: "Respect user dismissal and preferences. Avoid repeatedly
 * displaying the same material. Do not create engagement loops or manipulative
 * notifications."
 */

const DAY = 24 * 60 * 60 * 1000;
const USER = "user_ada";
const OTHER = "user_grace";

describe("memory dismissals", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("drops expired, future and malformed records", () => {
    const now = 1_000 * DAY;
    const pruned = pruneDismissals(
      {
        fresh: now - 2 * DAY,
        expired: now - 120 * DAY,
        future: now + DAY,
        junk: Number.NaN,
      },
      now,
    );

    expect(Object.keys(pruned)).toEqual(["fresh"]);
  });

  it("returns an empty set for unreadable snapshots", () => {
    expect(parseDismissals(null).size).toBe(0);
    expect(parseDismissals("{not json").size).toBe(0);
    expect(parseDismissals("[1,2,3]").size).toBe(0);
    expect(parseDismissals('"text"').size).toBe(0);
  });

  it("keeps dismissals per account and hides only the given items", () => {
    dismissMemories(USER, ["2021-03-15#river", "2022-07-04#work"]);
    expect(parseDismissals(readDismissalsRaw(USER))).toEqual(
      new Set(["2021-03-15#river", "2022-07-04#work"]),
    );
    // A second account in the same browser sees nothing hidden.
    expect(parseDismissals(readDismissalsRaw(OTHER)).size).toBe(0);
  });

  it("prunes expired entries when a new dismissal is recorded", () => {
    const now = 10_000 * DAY;
    window.localStorage.setItem(
      `withink:memory:dismissed:${USER}`,
      JSON.stringify({ old: now - 400 * DAY, recent: now - DAY }),
    );

    dismissMemories(USER, ["new"], now);

    const stored = JSON.parse(readDismissalsRaw(USER)) as Record<string, number>;
    expect(Object.keys(stored).sort()).toEqual(["new", "recent"]);
  });

  it("notifies subscribers when a dismissal is recorded", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToDismissals(listener);

    dismissMemories(USER, ["2021-03-15#river"]);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    dismissMemories(USER, ["2021-03-16#river"]);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
