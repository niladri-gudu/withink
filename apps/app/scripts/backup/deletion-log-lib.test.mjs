// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  buildEvent,
  buildManifest,
  computeEventId,
  dedupeEvents,
  evaluateCompleteness,
  eventObjectKey,
  foldDeletionState,
  parseEvent,
  validateCheckpoint,
} from "./deletion-log-lib.mjs";
import { validateDeletionManifest } from "./deletions-lib.mjs";

const NOW = Date.parse("2026-12-02T12:05:00.000Z");
const ENTRY_AT = "2026-12-02T12:00:00.000Z";

function entryEvent(overrides = {}) {
  return buildEvent(
    {
      kind: "entry.deleted",
      userId: "user_abc",
      date: "2026-12-01",
      occurredAt: ENTRY_AT,
      ...overrides,
    },
    { now: NOW },
  );
}

describe("computeEventId / eventObjectKey", () => {
  it("matches the golden vector shared with the runtime writer", () => {
    // Pinned so the Node CLI and the Next runtime writer cannot drift.
    expect(
      computeEventId({
        kind: "entry.deleted",
        userId: "user_abc",
        date: "2026-12-01",
        occurredAt: ENTRY_AT,
      }),
    ).toBe(
      "b650b1c2ebfaefe33790c4baec81b9247f8c192a70034bbaed6f039e75a1815c",
    );
    expect(
      computeEventId({
        kind: "account.deleted",
        userId: "user_abc",
        occurredAt: ENTRY_AT,
      }),
    ).toBe(
      "343cf230ee372b570058f7b76505526ee2bb4a38c3095435ff0d8d10744cc321",
    );
  });

  it("produces a deterministic, key-safe object key", () => {
    const result = entryEvent();
    expect(result.ok).toBe(true);
    expect(eventObjectKey(result.event)).toBe(
      `v1/entry.deleted/user_abc/2026-12-01/${result.event.eventId}.json`,
    );
  });
});

describe("buildEvent", () => {
  it("accepts an entry deletion and fills a deterministic id", () => {
    const result = entryEvent();
    expect(result.ok).toBe(true);
    expect(result.event).toMatchObject({
      schemaVersion: 1,
      kind: "entry.deleted",
      userId: "user_abc",
      date: "2026-12-01",
      occurredAt: ENTRY_AT,
      recordedAt: ENTRY_AT,
    });
    // Same inputs -> same id (idempotent retry).
    expect(entryEvent().event.eventId).toBe(result.event.eventId);
  });

  it("accepts an account deletion without a date", () => {
    const result = buildEvent(
      {
        kind: "account.deleted",
        userId: "user_abc",
        occurredAt: ENTRY_AT,
      },
      { now: NOW },
    );
    expect(result.ok).toBe(true);
    expect(result.event.date).toBeUndefined();
  });

  it("rejects malformed input", () => {
    expect(buildEvent(null).ok).toBe(false);
    expect(entryEvent({ kind: "nope" }).ok).toBe(false);
    expect(entryEvent({ userId: "has space" }).ok).toBe(false);
    expect(entryEvent({ date: "12/01/2026" }).ok).toBe(false);
    expect(entryEvent({ occurredAt: "not-a-date" }).ok).toBe(false);
    expect(
      buildEvent(
        {
          kind: "account.deleted",
          userId: "u1",
          date: "2026-12-01",
          occurredAt: ENTRY_AT,
        },
        { now: NOW },
      ).ok,
    ).toBe(false);
  });

  it("rejects a mismatched eventId (tamper detection)", () => {
    const good = entryEvent();
    const tampered = buildEvent(
      { ...good.event, eventId: "0".repeat(64) },
      { now: NOW },
    );
    expect(tampered.ok).toBe(false);
  });
});

describe("parseEvent", () => {
  it("rejects invalid JSON and unsupported versions", () => {
    expect(parseEvent("{not json").ok).toBe(false);
    expect(parseEvent(JSON.stringify({ schemaVersion: 2 })).ok).toBe(false);
  });

  it("round-trips a stored event", () => {
    const stored = JSON.stringify(entryEvent().event);
    expect(parseEvent(stored, { now: NOW }).ok).toBe(true);
  });
});

describe("dedupeEvents", () => {
  it("collapses identical retries and reports conflicts", () => {
    const event = entryEvent().event;
    const deduped = dedupeEvents([
      { ok: true, event },
      { ok: true, event }, // identical retry
      // Same id but different timestamp -> a corrupt/tampered write.
      {
        ok: true,
        event: { ...event, occurredAt: "2026-12-02T12:03:00.000Z" },
      },
      { ok: false, key: "bad", errors: ["event is not valid JSON"] },
    ]);
    expect(deduped.events).toHaveLength(1);
    expect(deduped.duplicates).toHaveLength(1);
    expect(deduped.conflicts).toHaveLength(1);
    expect(deduped.malformed).toHaveLength(1);
  });
});

describe("foldDeletionState", () => {
  function event(kind, occurredAt, date = "2026-12-01") {
    return buildEvent(
      {
        kind,
        userId: "user_abc",
        ...(kind.startsWith("entry") ? { date } : {}),
        occurredAt,
      },
      { now: NOW },
    ).event;
  }

  it("treats a deleted-then-restored entry as live", () => {
    const state = foldDeletionState([
      event("entry.restored", "2026-12-02T12:02:00.000Z"),
      event("entry.deleted", "2026-12-02T12:00:00.000Z"), // out of order on purpose
    ]);
    expect(state.deletedEntries).toHaveLength(0);
  });

  it("treats a restored-then-deleted entry as deleted", () => {
    const state = foldDeletionState([
      event("entry.deleted", "2026-12-02T12:02:00.000Z"),
      event("entry.restored", "2026-12-02T12:00:00.000Z"),
    ]);
    expect(state.deletedEntries).toEqual([
      {
        userId: "user_abc",
        date: "2026-12-01",
        deletedAt: "2026-12-02T12:02:00.000Z",
      },
    ]);
  });

  it("treats account deletion as terminal", () => {
    const state = foldDeletionState([
      event("account.deleted", "2026-12-02T12:00:30.000Z", ""),
      event("account.deleted", "2026-12-02T12:01:00.000Z", ""),
    ]);
    expect(state.deletedAccounts).toEqual([
      { userId: "user_abc", deletedAt: "2026-12-02T12:00:30.000Z" },
    ]);
  });

  it("is insensitive to duplicate events (repeated reconciliation)", () => {
    const e = event("entry.deleted", "2026-12-02T12:00:00.000Z");
    const once = foldDeletionState([e]);
    const twice = foldDeletionState([e, e, e]);
    expect(twice).toEqual(once);
  });
});

describe("buildManifest", () => {
  it("emits a manifest the existing reconcile validator accepts", () => {
    const deleted = entryEvent().event;
    const manifest = buildManifest([deleted], {
      generatedAt: "2026-12-02T12:04:00.000Z",
    });
    const validated = validateDeletionManifest(manifest, { now: NOW });
    expect(validated.ok).toBe(true);
    expect(validated.manifest.entries).toEqual([
      { userId: "user_abc", date: "2026-12-01", deletedAt: ENTRY_AT },
    ]);
  });
});

describe("evaluateCompleteness", () => {
  it("is incomplete with no checkpoint", () => {
    const result = evaluateCompleteness({ generatedAt: ENTRY_AT, now: NOW });
    expect(result.complete).toBe(false);
    expect(result.reasons.join(" ")).toMatch(/no writer-health checkpoint/);
  });

  it("is complete with a fresh checkpoint", () => {
    const result = evaluateCompleteness({
      checkpoints: [
        validateCheckpoint(
          { schemaVersion: 1, coveredThrough: "2026-12-02T12:04:00.000Z" },
          { now: NOW },
        ).checkpoint,
      ],
      generatedAt: "2026-12-02T12:05:00.000Z",
      now: NOW,
      maxAgeMinutes: 60,
    });
    expect(result.complete).toBe(true);
  });

  it("is incomplete with a stale checkpoint (partial export)", () => {
    const result = evaluateCompleteness({
      checkpoints: [
        validateCheckpoint(
          { schemaVersion: 1, coveredThrough: "2026-12-02T10:00:00.000Z" },
          { now: NOW },
        ).checkpoint,
      ],
      generatedAt: "2026-12-02T12:05:00.000Z",
      now: NOW,
      maxAgeMinutes: 60,
    });
    expect(result.complete).toBe(false);
    expect(result.reasons.join(" ")).toMatch(/covers only through/);
  });

  it("is incomplete when any event is malformed or conflicting", () => {
    const result = evaluateCompleteness({
      checkpoints: [
        validateCheckpoint(
          { schemaVersion: 1, coveredThrough: "2026-12-02T12:04:00.000Z" },
          { now: NOW },
        ).checkpoint,
      ],
      generatedAt: "2026-12-02T12:05:00.000Z",
      now: NOW,
      malformed: [{ key: "x", errors: ["bad"] }],
      conflicts: ["abc"],
    });
    expect(result.complete).toBe(false);
    expect(result.reasons.join(" ")).toMatch(/malformed/);
    expect(result.reasons.join(" ")).toMatch(/conflicting/);
  });
});
