import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { diaryCacheDB, setAccountScope } from "./diary-cache-db";

/**
 * Real IndexedDB (in-memory) coverage for the two durability invariants that
 * unit mocks cannot prove:
 *
 * - CORE-08: the sync-index revision is read and written inside the SAME
 *   transaction as the durable entry, so a concurrent flush cannot leave the
 *   row and its revision on different values.
 * - Account switching: conflicts and entries are account-scoped; switching
 *   accounts hides — but never deletes — the other account's conflict.
 */
const date = "2026-01-01";

function conflict(account: string) {
  return {
    date,
    kind: "conflict" as const,
    serverRev: 3,
    serverEntry: `ciphertext-${account}`,
    detectedAt: "2026-01-01T12:00:00.000Z",
  };
}

describe("diaryCacheDB atomic entry write", () => {
  beforeEach(async () => {
    await diaryCacheDB.clear();
    setAccountScope("account-a");
  });

  it("inherits the prior revision inside the write transaction", async () => {
    await diaryCacheDB.putSyncIndex({
      date,
      updatedAt: "2026-01-01T09:00:00.000Z",
      v: 3,
      rev: 6,
    });

    const committed = await diaryCacheDB.putLocalEntryAtomic({
      date,
      metadataCiphertext: "metadata",
      documentCiphertext: "document",
      queueCiphertext: "queue",
      syncIndex: {
        date,
        updatedAt: "2026-01-01T10:00:00.000Z",
        v: 3,
      },
    });

    // The entry, queue and index commit together, and the fresh server
    // revision (6) is not overwritten by a stale local one.
    expect(committed.rev).toBe(6);
    expect((await diaryCacheDB.getSyncIndex(date))?.rev).toBe(6);
    expect(await diaryCacheDB.get(date)).toBe("metadata");
    expect(await diaryCacheDB.getDocument(date)).toBe("document");
    expect(await diaryCacheDB.getSyncItem(date)).toBe("queue");
  });

  it("advances a revision monotonically without touching the local timestamp", async () => {
    await diaryCacheDB.putSyncIndex({
      date,
      updatedAt: "2026-01-01T09:00:00.000Z",
      v: 3,
      rev: 6,
    });

    await diaryCacheDB.advanceSyncIndexRev(date, 7);
    expect(await diaryCacheDB.getSyncIndex(date)).toEqual({
      date,
      updatedAt: "2026-01-01T09:00:00.000Z",
      v: 3,
      rev: 7,
    });

    // A stale push result must never move the observed revision backwards.
    await diaryCacheDB.advanceSyncIndexRev(date, 5);
    expect((await diaryCacheDB.getSyncIndex(date))?.rev).toBe(7);
  });

  it("reports a typed failure instead of an empty result when a read cannot start", async () => {
    const spy = vi
      .spyOn(IDBDatabase.prototype, "transaction")
      .mockImplementationOnce(() => {
        throw new DOMException("The database is closed", "InvalidStateError");
      });

    const result = await diaryCacheDB.tryGetAllEntries();

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("blocked");
    spy.mockRestore();

    // The legacy shape is preserved for callers that only need a value.
    expect(await diaryCacheDB.getAllEntries()).toEqual([]);
  });

  it("keeps accounts' entries in separate namespaces", async () => {
    await diaryCacheDB.putLocalEntryAtomic({
      date,
      metadataCiphertext: "a-metadata",
      documentCiphertext: "a-document",
      queueCiphertext: "a-queue",
      syncIndex: { date, updatedAt: "2026-01-01T10:00:00.000Z", v: 3 },
    });

    setAccountScope("account-b");
    expect(await diaryCacheDB.get(date)).toBeNull();

    await diaryCacheDB.putLocalEntryAtomic({
      date,
      metadataCiphertext: "b-metadata",
      documentCiphertext: "b-document",
      queueCiphertext: "b-queue",
      syncIndex: { date, updatedAt: "2026-01-01T11:00:00.000Z", v: 3 },
    });

    setAccountScope("account-a");
    expect(await diaryCacheDB.get(date)).toBe("a-metadata");
    expect(await diaryCacheDB.getSyncItem(date)).toBe("a-queue");
  });
});

describe("diaryCacheDB conflict retention across account switches", () => {
  beforeEach(async () => {
    await diaryCacheDB.clear();
    setAccountScope("account-a");
  });

  it("hides and preserves the other account's conflict on a switch", async () => {
    await diaryCacheDB.putConflict(conflict("a"));

    setAccountScope("account-b");
    // B sees no conflict (A's is out of scope, not deleted).
    expect(await diaryCacheDB.getAllConflicts()).toEqual([]);

    await diaryCacheDB.putConflict(conflict("b"));
    const bConflicts = await diaryCacheDB.getAllConflicts();
    expect(bConflicts).toHaveLength(1);
    expect(bConflicts[0]?.serverEntry).toBe("ciphertext-b");

    // Switching back must surface A's preserved conflict unchanged.
    setAccountScope("account-a");
    const aConflicts = await diaryCacheDB.getAllConflicts();
    expect(aConflicts).toHaveLength(1);
    expect(aConflicts[0]?.serverEntry).toBe("ciphertext-a");
  });

  it("clears only the signing-out account's conflicts", async () => {
    await diaryCacheDB.putConflict(conflict("a"));

    setAccountScope("account-b");
    await diaryCacheDB.putConflict(conflict("b"));
    await diaryCacheDB.clearCurrentAccount();

    // B's data is gone; A's encrypted conflict is untouched.
    expect(await diaryCacheDB.getAllConflicts()).toEqual([]);

    setAccountScope("account-a");
    const aConflicts = await diaryCacheDB.getAllConflicts();
    expect(aConflicts).toHaveLength(1);
    expect(aConflicts[0]?.serverEntry).toBe("ciphertext-a");
  });

  it("purges the account's encrypted memory index on sign-out only", async () => {
    await diaryCacheDB.putMemoryIndex("a-memory");
    setAccountScope("account-b");
    await diaryCacheDB.putMemoryIndex("b-memory");

    await diaryCacheDB.clearCurrentAccount();

    // The signing-out account's derived index is removed...
    expect(await diaryCacheDB.getMemoryIndex()).toBeNull();
    // ...while the other account's index (and key material) survives untouched.
    setAccountScope("account-a");
    expect(await diaryCacheDB.getMemoryIndex()).toBe("a-memory");
  });
});
