import { describe, expect, it } from "vitest";

import { mergeSyncIndex } from "./diary-cache-db";

/**
 * CORE-08: the sync-index row written alongside a durable entry must keep the
 * last server revision the device observed. `putLocalEntryAtomic` reads the
 * prior row *inside* its transaction and applies this merge, so a concurrent
 * flush's newer revision can never be overwritten by a stale local one.
 */
describe("mergeSyncIndex", () => {
  it("inherits the prior revision when the write does not name one", () => {
    const merged = mergeSyncIndex(
      { date: "2026-01-01", updatedAt: "2026-01-01T10:00:00.000Z", v: 3 },
      {
        date: "2026-01-01",
        updatedAt: "2026-01-01T09:00:00.000Z",
        v: 3,
        rev: 6,
      },
    );

    expect(merged.rev).toBe(6);
  });

  it("keeps an explicit revision (server truth after a push/pull)", () => {
    const merged = mergeSyncIndex(
      {
        date: "2026-01-01",
        updatedAt: "2026-01-01T10:00:00.000Z",
        v: 3,
        rev: 7,
      },
      {
        date: "2026-01-01",
        updatedAt: "2026-01-01T09:00:00.000Z",
        v: 3,
        rev: 6,
      },
    );

    expect(merged.rev).toBe(7);
  });

  it("leaves the revision undefined for a brand-new local entry", () => {
    const merged = mergeSyncIndex(
      { date: "2026-01-01", updatedAt: "2026-01-01T10:00:00.000Z", v: 3 },
      null,
    );

    expect(merged.rev).toBeUndefined();
  });
});
