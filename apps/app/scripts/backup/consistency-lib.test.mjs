// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  buildServerRefs,
  classifyConsistency,
  normalizeUsers,
} from "./consistency-lib.mjs";

const PUBLIC_BASE = "https://assets.example.test";

function baseInput(overrides = {}) {
  return {
    objects: [],
    users: [{ id: "u1" }, { id: "u2" }],
    serverRefs: [],
    expectedEnvPrefix: "",
    publicBase: PUBLIC_BASE,
    ...overrides,
  };
}

describe("classifyConsistency", () => {
  it("is ok when every object belongs to a live user and refs resolve", () => {
    const report = classifyConsistency(
      baseInput({
        objects: [{ key: "avatars/u1/a.jpg" }],
        serverRefs: [
          {
            source: "user.image",
            ownerId: "u1",
            url: "/api/media/avatars/u1/a.jpg",
          },
        ],
      }),
    );

    expect(report.ok).toBe(true);
    expect(report.summary.orphanedObjects).toBe(0);
    expect(report.summary.missingReferences).toBe(0);
    expect(report.summary.journalObjectsUnverifiable).toBe(0);
  });

  it("flags objects whose owning account no longer exists as orphaned", () => {
    const report = classifyConsistency(
      baseInput({
        objects: [
          { key: "journal/u1/live.webp" },
          { key: "journal/deleted-user/ghost.webp" },
        ],
      }),
    );

    expect(report.ok).toBe(false);
    expect(report.orphanedObjects).toEqual([
      expect.objectContaining({ key: "journal/deleted-user/ghost.webp" }),
    ]);
    // Live journal object is counted as unverifiable, never as missing.
    expect(report.summary.journalObjectsUnverifiable).toBe(1);
    expect(report.summary.missingReferences).toBe(0);
  });

  it("flags a server-readable reference whose object is absent", () => {
    const report = classifyConsistency(
      baseInput({
        objects: [],
        serverRefs: [
          {
            source: "user.image",
            ownerId: "u1",
            url: "/api/media/avatars/u1/missing.jpg",
          },
        ],
      }),
    );

    expect(report.ok).toBe(false);
    expect(report.missingReferences).toEqual([
      expect.objectContaining({ key: "avatars/u1/missing.jpg" }),
    ]);
  });

  it("flags a reference that points into another tenant's namespace", () => {
    const report = classifyConsistency(
      baseInput({
        objects: [{ key: "avatars/u2/intruder.jpg" }],
        serverRefs: [
          {
            source: "user.image",
            ownerId: "u1",
            url: "/api/media/avatars/u2/intruder.jpg",
          },
        ],
      }),
    );

    expect(report.ok).toBe(false);
    expect(report.crossTenantReferences).toEqual([
      expect.objectContaining({ ownerId: "u1", keyOwnerId: "u2" }),
    ]);
  });

  it("flags an environment-prefix mismatch and unparsable keys", () => {
    const report = classifyConsistency(
      baseInput({
        objects: [{ key: "dev-journal/u1/a.webp" }, { key: "not-a-key" }],
        users: [{ id: "u1" }],
        expectedEnvPrefix: "",
      }),
    );

    expect(report.summary.envPrefixMismatches).toBe(1);
    expect(report.summary.unparsableKeys).toBe(1);
    expect(report.ok).toBe(false);
  });

  it("resolves legacy public URLs and ignores external references", () => {
    const report = classifyConsistency(
      baseInput({
        objects: [{ key: "system/u1/feedback/shot.png" }],
        serverRefs: [
          {
            source: "feedback.imageUrl",
            ownerId: "u1",
            url: `${PUBLIC_BASE}/system/u1/feedback/shot.png`,
          },
          {
            source: "user.image",
            ownerId: "u1",
            url: "https://cdn.example.com/elsewhere.png",
          },
        ],
      }),
    );

    expect(report.summary.checkedServerReferences).toBe(1);
    expect(report.summary.externalReferences).toBe(1);
    expect(report.ok).toBe(true);
  });
});

describe("normalizeUsers / buildServerRefs", () => {
  it("deduplicates id and _id and collects readable references", () => {
    const users = normalizeUsers([
      { _id: "abc", id: "abc", image: "/api/media/avatars/abc/a.jpg" },
      { _id: "def" },
    ]);
    expect(users).toEqual([
      { id: "abc", image: "/api/media/avatars/abc/a.jpg" },
      { id: "def", image: null },
    ]);

    const refs = buildServerRefs({
      users,
      feedback: [{ userId: "abc", imageUrl: `${PUBLIC_BASE}/system/abc/x.png` }],
    });
    expect(refs).toHaveLength(2);
    expect(refs.map((ref) => ref.source).sort()).toEqual([
      "feedback.imageUrl",
      "user.image",
    ]);
  });
});
