import { describe, expect, it } from "vitest";

import {
  MEMORY_DISMISSAL_TTL_MS,
  addMemoryDismissals,
  parseMemoryDismissals,
  pruneMemoryDismissals,
} from "./dismissals";

/**
 * Behaviour under test (`dismissals.ts`, created this session; no prior test
 * file). The same rules are consumed by the web and native memory surfaces, so
 * these assertions pin the shared contract.
 *
 * Mandate, verbatim: "Respect user dismissal and preferences." "Do not
 * duplicate ranking, tokenization, evidence verification, or decision
 * extraction logic in the mobile application."
 */

const DAY = 24 * 60 * 60 * 1000;

describe("memory dismissals", () => {
  it("drops expired, future and malformed records", () => {
    const now = 1_000 * DAY;
    const pruned = pruneMemoryDismissals(
      {
        fresh: now - 2 * DAY,
        expired: now - 120 * DAY,
        future: now + DAY,
        junk: Number.NaN,
        text: "yesterday",
      },
      now,
    );
    expect(Object.keys(pruned)).toEqual(["fresh"]);
  });

  it("keeps the documented 90-day window", () => {
    expect(MEMORY_DISMISSAL_TTL_MS).toBe(90 * DAY);
  });

  it("treats unreadable or non-object snapshots as empty", () => {
    for (const raw of [null, undefined, "", "{not json", "[1,2]", '"text"']) {
      expect(parseMemoryDismissals(raw).size).toBe(0);
    }
    expect(parseMemoryDismissals(JSON.stringify({ a: Date.now() })).size).toBe(
      1,
    );
  });

  it("adds keys, pruning the expired ones on the way", () => {
    const now = 10_000 * DAY;
    const previous = JSON.stringify({
      old: now - 400 * DAY,
      recent: now - DAY,
    });

    const next = JSON.parse(addMemoryDismissals(previous, ["new"], now)) as
      Record<string, number>;
    expect(Object.keys(next).sort()).toEqual(["new", "recent"]);
    expect(next.new).toBe(now);
  });

  it("is idempotent for the same key", () => {
    const now = 5 * DAY;
    const once = addMemoryDismissals(null, ["hit"], now);
    const twice = addMemoryDismissals(once, ["hit"], now);
    expect(JSON.parse(twice)).toEqual(JSON.parse(once));
  });
});
