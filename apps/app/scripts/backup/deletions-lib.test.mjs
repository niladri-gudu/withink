// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  summarizeDeletionManifest,
  validateDeletionManifest,
} from "./deletions-lib.mjs";

const NOW = Date.parse("2026-12-02T12:00:00.000Z");

function manifest(overrides = {}) {
  return {
    version: 1,
    generatedAt: "2026-12-02T11:55:00.000Z",
    accounts: [{ userId: "u1", deletedAt: "2026-12-01T00:00:00.000Z" }],
    entries: [
      { userId: "u1", date: "2026-11-01", deletedAt: "2026-12-01T00:00:00.000Z" },
    ],
    ...overrides,
  };
}

describe("validateDeletionManifest", () => {
  it("accepts a well-formed manifest", () => {
    const result = validateDeletionManifest(manifest(), { now: NOW });
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.manifest.accounts).toHaveLength(1);
    expect(result.manifest.entries).toHaveLength(1);
  });

  it("rejects an unsupported version and a future timestamp", () => {
    const badVersion = validateDeletionManifest(manifest({ version: 2 }), {
      now: NOW,
    });
    expect(badVersion.ok).toBe(false);

    const future = validateDeletionManifest(
      manifest({ generatedAt: "2026-12-03T00:00:00.000Z" }),
      { now: NOW },
    );
    expect(future.ok).toBe(false);
  });

  it("rejects malformed entry dates and missing ids", () => {
    const result = validateDeletionManifest(
      manifest({
        accounts: [{ deletedAt: "2026-12-01T00:00:00.000Z" }],
        entries: [{ userId: "u1", date: "11/01/2026", deletedAt: "bad" }],
      }),
      { now: NOW },
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/userId is required/);
    expect(result.errors.join(" ")).toMatch(/YYYY-MM-DD/);
    expect(result.errors.join(" ")).toMatch(/deletedAt/);
  });

  it("deduplicates repeated entry deletions", () => {
    const result = validateDeletionManifest(
      manifest({
        entries: [
          { userId: "u1", date: "2026-11-01", deletedAt: "2026-12-01T00:00:00.000Z" },
          { userId: "u1", date: "2026-11-01", deletedAt: "2026-12-01T01:00:00.000Z" },
        ],
      }),
      { now: NOW },
    );
    expect(result.ok).toBe(true);
    expect(result.manifest.entries).toHaveLength(1);
  });

  it("summarizes without leaking ids beyond counts", () => {
    const { manifest: normalized } = validateDeletionManifest(manifest(), {
      now: NOW,
    });
    expect(summarizeDeletionManifest(normalized)).toEqual({
      version: 1,
      generatedAt: "2026-12-02T11:55:00.000Z",
      accounts: 1,
      entries: 1,
    });
  });
});
