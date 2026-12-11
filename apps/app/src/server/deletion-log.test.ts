// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  computeEventId,
  eventObjectKey,
  isDeletionLogEnabled,
  recordDeletionEventSafely,
} from "./deletion-log";

const ENTRY_AT = "2026-12-02T12:00:00.000Z";

describe("runtime deletion-log event identity", () => {
  it("matches the CLI golden vectors (no drift)", () => {
    expect(
      computeEventId({
        kind: "entry.deleted",
        userId: "user_abc",
        date: "2026-12-01",
        occurredAt: ENTRY_AT,
      }),
    ).toBe("b650b1c2ebfaefe33790c4baec81b9247f8c192a70034bbaed6f039e75a1815c");
    expect(
      computeEventId({
        kind: "account.deleted",
        userId: "user_abc",
        occurredAt: ENTRY_AT,
      }),
    ).toBe("343cf230ee372b570058f7b76505526ee2bb4a38c3095435ff0d8d10744cc321");
  });

  it("uses the same immutable object key layout as the CLI", () => {
    const eventId = computeEventId({
      kind: "entry.deleted",
      userId: "user_abc",
      date: "2026-12-01",
      occurredAt: ENTRY_AT,
    });
    expect(
      eventObjectKey({
        schemaVersion: 1,
        kind: "entry.deleted",
        userId: "user_abc",
        date: "2026-12-01",
        occurredAt: ENTRY_AT,
        recordedAt: ENTRY_AT,
        eventId,
      }),
    ).toBe(`v1/entry.deleted/user_abc/2026-12-01/${eventId}.json`);
  });
});

describe("runtime deletion-log writer safety", () => {
  it("is disabled (and records nothing) without DELETION_LOG_BUCKET", async () => {
    // The test env mock defines no DELETION_LOG_BUCKET, mirroring a deployment
    // that has not yet provisioned the log. Deletion must still succeed.
    expect(isDeletionLogEnabled()).toBe(false);
    await expect(
      recordDeletionEventSafely({
        kind: "entry.deleted",
        userId: "user_abc",
        date: "2026-12-01",
        occurredAt: ENTRY_AT,
      }),
    ).resolves.toBe("disabled");
  });

  it("rejects an unsafe userId instead of writing", async () => {
    await expect(
      recordDeletionEventSafely({
        kind: "entry.deleted",
        userId: "bad id with spaces",
        date: "2026-12-01",
        occurredAt: ENTRY_AT,
      }),
    ).resolves.toBe("disabled");
  });
});
