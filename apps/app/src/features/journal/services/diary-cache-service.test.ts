import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  diaryCacheService,
  filterLocalTimeline,
  type CachedMetadata,
} from "./diary-cache-service";

const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    getAllEntries: vi.fn(),
    getAllSyncItems: vi.fn(),
    getAllKeys: vi.fn(),
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
    getDocument: vi.fn(),
    setDocument: vi.fn(),
    deleteDocument: vi.fn(),
    getSyncItem: vi.fn(),
    setSyncItem: vi.fn(),
    deleteSyncItem: vi.fn(),
    putSyncIndex: vi.fn(),
    advanceSyncIndexRev: vi.fn(),
    getAllSyncIndex: vi.fn(),
    getSyncIndex: vi.fn(),
    tryGetAllEntries: vi.fn(),
    tryGetAllSyncItems: vi.fn(),
    tryGetAllSyncIndex: vi.fn(),
    tryGetAllKeys: vi.fn(),
    tryGetSyncItem: vi.fn(),
    tryGetSyncIndex: vi.fn(),
    tryGetDocument: vi.fn(),
    deleteSyncIndex: vi.fn(),
    putLocalEntryAtomic: vi.fn(),
    getConflict: vi.fn(),
    getAllConflicts: vi.fn(),
    putConflict: vi.fn(),
    deleteConflict: vi.fn(),
    clear: vi.fn(),
  },
}));

const { cryptoMock } = vi.hoisted(() => ({
  cryptoMock: {
    encryptText: vi.fn(),
    decryptText: vi.fn(),
    // Mirrors `@/lib/crypto-client.isCiphertext` (the module is fully mocked).
    isCiphertext: (value: unknown): value is string =>
      typeof value === "string" && /^[0-9a-f]{24}:[0-9a-f]{32,}$/i.test(value),
  },
}));

const { actionsMock } = vi.hoisted(() => ({
  actionsMock: {
    getEntrySyncListAction: vi.fn(),
    getEntriesBulkAction: vi.fn(),
    saveEntryAction: vi.fn(),
  },
}));

// Mutable account-scope epoch, advanced by a test to simulate an account
// switch while an async flush/pull is in flight.
const { epochState } = vi.hoisted(() => ({ epochState: { epoch: 0 } }));

vi.mock("@/lib/diary-cache-db", () => ({
  diaryCacheDB: dbMock,
  getAccountScopeEpoch: () => epochState.epoch,
}));

vi.mock("@/lib/crypto-client", () => cryptoMock);

vi.mock("../actions/entry-actions", () => actionsMock);

const localEntry = {
  date: "2026-01-01",
  title: "Local title",
  snippet: "Local snippet",
  contentText: "Local full text used for searching beyond the preview snippet.",
  wordCount: 3,
  mood: null,
  notebookId: "nb-1",
  updatedAt: "2026-01-01T00:00:00.000Z",
  v: 3,
};

const masterKey = {} as CryptoKey;

function resetServiceMocks() {
  cryptoMock.encryptText.mockReset();
  cryptoMock.decryptText.mockReset();
  cryptoMock.encryptText.mockImplementation(async (value: string) => value);
  cryptoMock.decryptText.mockImplementation(async (value: string) => value);

  Object.values(dbMock).forEach((fn) => fn.mockReset());
  Object.values(actionsMock).forEach((fn) => fn.mockReset());

  diaryCacheService.clearTimelineCache();
  epochState.epoch = 0;

  dbMock.getAllEntries.mockResolvedValue([]);
  dbMock.getAllSyncItems.mockResolvedValue([]);
  dbMock.getAllSyncIndex.mockResolvedValue([]);
  dbMock.set.mockResolvedValue(undefined);
  dbMock.setDocument.mockResolvedValue(undefined);
  dbMock.putSyncIndex.mockResolvedValue(undefined);
  dbMock.deleteSyncIndex.mockResolvedValue(undefined);
  dbMock.putLocalEntryAtomic.mockResolvedValue({
    date: "2026-01-01",
    updatedAt: "2026-01-01T00:00:00.000Z",
    v: 3,
  });
  dbMock.getConflict.mockResolvedValue(null);
  dbMock.getAllConflicts.mockResolvedValue([]);
  dbMock.putConflict.mockResolvedValue(undefined);
  dbMock.deleteConflict.mockResolvedValue(undefined);
  dbMock.deleteSyncItem.mockResolvedValue(undefined);
  dbMock.delete.mockResolvedValue(undefined);
  dbMock.deleteDocument.mockResolvedValue(undefined);

  // Typed readers mirror their legacy counterparts so existing per-test
  // setups keep driving the service's new ok/error-aware code paths.
  dbMock.tryGetAllEntries.mockImplementation(async () => ({
    ok: true,
    value: await dbMock.getAllEntries(),
  }));
  dbMock.tryGetAllSyncItems.mockImplementation(async () => ({
    ok: true,
    value: await dbMock.getAllSyncItems(),
  }));
  dbMock.tryGetAllSyncIndex.mockImplementation(async () => ({
    ok: true,
    value: await dbMock.getAllSyncIndex(),
  }));
  dbMock.tryGetAllKeys.mockImplementation(async () => ({
    ok: true,
    value: await dbMock.getAllKeys(),
  }));
  dbMock.tryGetSyncItem.mockImplementation(async (key: string) => ({
    ok: true,
    value: await dbMock.getSyncItem(key),
  }));
  dbMock.tryGetSyncIndex.mockImplementation(async (date: string) => ({
    ok: true,
    value: await dbMock.getSyncIndex(date),
  }));
  dbMock.tryGetDocument.mockImplementation(async (key: string) => ({
    ok: true,
    value: await dbMock.getDocument(key),
  }));
}

describe("diaryCacheService.syncDiaryCache", () => {
  beforeEach(resetServiceMocks);

  it("backfills the sync index from existing metadata instead of refetching", async () => {
    // runPull reads (empty) -> the timeline backfill reads (empty) and writes
    // the index -> runPull re-reads (present).
    dbMock.getAllSyncIndex
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { date: "2026-01-01", updatedAt: localEntry.updatedAt, v: 3 },
      ]);
    dbMock.getAllKeys.mockResolvedValue(["2026-01-01"]);
    dbMock.getAllEntries.mockResolvedValue([
      { key: "2026-01-01", value: JSON.stringify(localEntry) },
    ]);
    actionsMock.getEntrySyncListAction.mockResolvedValue({
      success: true,
      data: [{ date: "2026-01-01", updatedAt: localEntry.updatedAt }],
    });

    await diaryCacheService.syncDiaryCache(masterKey, "2026-01-02");

    expect(dbMock.putSyncIndex).toHaveBeenCalledWith({
      date: "2026-01-01",
      updatedAt: localEntry.updatedAt,
      v: 3,
    });
    // Local backfill means the journal is not re-fetched from the server.
    expect(actionsMock.getEntriesBulkAction).not.toHaveBeenCalled();
  });

  it("diffs against the plaintext sync index without decrypting metadata", async () => {
    dbMock.getAllSyncIndex.mockResolvedValue([
      { date: "2026-01-01", updatedAt: localEntry.updatedAt, v: 3 },
    ]);
    actionsMock.getEntrySyncListAction.mockResolvedValue({
      success: true,
      data: [{ date: "2026-01-01", updatedAt: localEntry.updatedAt }],
    });

    await diaryCacheService.syncDiaryCache(masterKey, "2026-01-02");

    // The pull no longer reads/decrypts the encrypted metadata store.
    expect(dbMock.getAllEntries).not.toHaveBeenCalled();
    expect(cryptoMock.decryptText).not.toHaveBeenCalled();
  });

  it("does not overwrite a locally-pending entry even when the cloud is newer", async () => {
    dbMock.getAllSyncIndex.mockResolvedValue([
      { date: "2026-01-01", updatedAt: localEntry.updatedAt, v: 3 },
    ]);
    dbMock.getAllSyncItems.mockResolvedValue([
      { key: "2026-01-01", value: "pending" },
    ]);
    actionsMock.getEntrySyncListAction.mockResolvedValue({
      success: true,
      data: [{ date: "2026-01-01", updatedAt: "2026-01-01T01:00:00.000Z" }],
    });

    const ok = await diaryCacheService.syncDiaryCache(masterKey, "2026-01-02");

    expect(ok).toBe(true);
    // The pending edit is pushed, never clobbered by a pull.
    expect(actionsMock.getEntriesBulkAction).not.toHaveBeenCalled();
  });

  it("does not prune a pending local entry that is missing on the server", async () => {
    dbMock.getAllSyncIndex.mockResolvedValue([
      { date: "2026-01-01", updatedAt: localEntry.updatedAt, v: 3 },
    ]);
    dbMock.getAllSyncItems.mockResolvedValue([
      { key: "2026-01-01", value: "pending" },
    ]);
    actionsMock.getEntrySyncListAction.mockResolvedValue({
      success: true,
      data: [],
    });

    await diaryCacheService.syncDiaryCache(masterKey, "2026-01-02");

    expect(dbMock.delete).not.toHaveBeenCalled();
  });

  it("fetches an entry that was updated on the server and not pending locally", async () => {
    dbMock.getAllSyncIndex.mockResolvedValue([
      { date: "2026-01-01", updatedAt: "2026-01-01T00:00:00.000Z", v: 3 },
    ]);
    actionsMock.getEntrySyncListAction.mockResolvedValue({
      success: true,
      data: [{ date: "2026-01-01", updatedAt: "2026-01-01T01:00:00.000Z" }],
    });
    actionsMock.getEntriesBulkAction.mockResolvedValue({
      success: true,
      data: [
        {
          date: "2026-01-01",
          title: "enc:title",
          contentText: "enc:text",
          contentHtml: "enc:html",
          contentJson: "{}",
          mood: null,
          wordCount: 5,
          notebookId: null,
          updatedAt: new Date("2026-01-01T01:00:00.000Z"),
        },
      ],
    });

    const ok = await diaryCacheService.syncDiaryCache(masterKey, "2026-01-02");

    expect(ok).toBe(true);
    expect(actionsMock.getEntriesBulkAction).toHaveBeenCalledWith([
      "2026-01-01",
    ]);
    expect(dbMock.setDocument).toHaveBeenCalledWith(
      "2026-01-01",
      expect.any(String),
    );
    expect(dbMock.set).toHaveBeenCalledWith("2026-01-01", expect.any(String));
    // The freshly pulled record is indexed so the next pull can diff cheaply.
    expect(dbMock.putSyncIndex).toHaveBeenCalledWith({
      date: "2026-01-01",
      updatedAt: "2026-01-01T01:00:00.000Z",
      v: 3,
    });
  });

  it("prunes a synced local entry that was deleted on the server", async () => {
    dbMock.getAllSyncIndex.mockResolvedValue([
      { date: "2026-01-01", updatedAt: localEntry.updatedAt, v: 3 },
    ]);
    actionsMock.getEntrySyncListAction.mockResolvedValue({
      success: true,
      data: [],
    });

    await diaryCacheService.syncDiaryCache(masterKey, "2026-01-02");

    expect(dbMock.delete).toHaveBeenCalledWith("2026-01-01");
    expect(dbMock.deleteSyncIndex).toHaveBeenCalledWith("2026-01-01");
  });

  it("does nothing when sync list and local cache are in sync", async () => {
    dbMock.getAllSyncIndex.mockResolvedValue([
      { date: "2026-01-01", updatedAt: localEntry.updatedAt, v: 3 },
    ]);
    actionsMock.getEntrySyncListAction.mockResolvedValue({
      success: true,
      data: [{ date: "2026-01-01", updatedAt: localEntry.updatedAt }],
    });

    const ok = await diaryCacheService.syncDiaryCache(masterKey, "2026-01-02");

    expect(ok).toBe(true);
    expect(actionsMock.getEntriesBulkAction).not.toHaveBeenCalled();
    expect(dbMock.delete).not.toHaveBeenCalled();
  });

  it("re-fetches older-schema records once so missing fields are backfilled", async () => {
    // Same updatedAt, but the index predates the current metadata version — it
    // must be treated as stale so the pull backfills `notebookId`.
    dbMock.getAllSyncIndex.mockResolvedValue([
      { date: "2026-01-01", updatedAt: localEntry.updatedAt, v: 2 },
    ]);
    actionsMock.getEntrySyncListAction.mockResolvedValue({
      success: true,
      data: [{ date: "2026-01-01", updatedAt: localEntry.updatedAt }],
    });
    actionsMock.getEntriesBulkAction.mockResolvedValue({
      success: true,
      data: [
        {
          date: "2026-01-01",
          title: "enc:title",
          contentText: "enc:text",
          contentHtml: "enc:html",
          contentJson: "{}",
          mood: null,
          wordCount: 5,
          notebookId: "nb-1",
          updatedAt: new Date(localEntry.updatedAt),
        },
      ],
    });

    const ok = await diaryCacheService.syncDiaryCache(masterKey, "2026-01-02");

    expect(ok).toBe(true);
    expect(actionsMock.getEntriesBulkAction).toHaveBeenCalled();
    const savedMetadata = JSON.parse(
      dbMock.set.mock.calls[0]?.[1] ?? "{}",
    ) as CachedMetadata;
    expect(savedMetadata.v).toBe(3);
    expect(savedMetadata.notebookId).toBe("nb-1");
  });

  // Persistence-boundary guard: a partially-corrupt server row must not be
  // ingested as an empty document (which a later autosave could push back).
  it("refuses to ingest an entry whose content fields cannot be decrypted", async () => {
    dbMock.getAllSyncIndex.mockResolvedValue([
      { date: "2026-01-01", updatedAt: "2026-01-01T00:00:00.000Z", v: 3 },
    ]);
    actionsMock.getEntrySyncListAction.mockResolvedValue({
      success: true,
      data: [{ date: "2026-01-01", updatedAt: "2026-01-01T01:00:00.000Z" }],
    });
    const cipher = `00112233445566778899aabb:${"ab".repeat(32)}`;
    actionsMock.getEntriesBulkAction.mockResolvedValue({
      success: true,
      data: [
        {
          date: "2026-01-01",
          title: cipher,
          contentText: cipher,
          contentHtml: cipher,
          contentJson: cipher,
          mood: null,
          wordCount: 5,
          notebookId: null,
          updatedAt: new Date("2026-01-01T01:00:00.000Z"),
        },
      ],
    });
    // Decryption of the content ciphertext fails (corruption / wrong key).
    cryptoMock.decryptText.mockRejectedValue(new Error("bad tag"));

    const ok = await diaryCacheService.syncDiaryCache(masterKey, "2026-01-02");

    // The pull reports failure so it retries, and NOTHING overwrote the cache.
    expect(ok).toBe(false);
    expect(dbMock.setDocument).not.toHaveBeenCalled();
    expect(dbMock.set).not.toHaveBeenCalled();
  });
});

describe("diaryCacheService.persistLocalEntryDurably", () => {
  beforeEach(resetServiceMocks);

  it("resolves the revision inside the atomic write, not with a pre-read", async () => {
    await diaryCacheService.persistLocalEntryDurably({
      date: "2026-01-01",
      title: "Atomic",
      mood: null,
      contentHtml: "<p>Atomic</p>",
      contentText: "Atomic",
      contentJson: { type: "doc", content: [] },
      wordCount: 1,
      masterKey,
      savedAt: new Date("2026-01-01T10:00:00.000Z"),
    });

    // The revision is read by the IndexedDB helper inside the write
    // transaction; the service must not pre-read it (that was the race).
    expect(dbMock.getSyncIndex).not.toHaveBeenCalled();
    expect(dbMock.putLocalEntryAtomic).toHaveBeenCalledWith(
      expect.objectContaining({
        date: "2026-01-01",
        syncIndex: {
          date: "2026-01-01",
          updatedAt: "2026-01-01T10:00:00.000Z",
          v: 3,
        },
      }),
    );

    // The encrypted queue payload carries no frozen `baseRev`.
    const args = dbMock.putLocalEntryAtomic.mock.calls[0]![0] as {
      queueCiphertext: string;
    };
    const queued = JSON.parse(args.queueCiphertext) as { baseRev?: number };
    expect(queued.baseRev).toBeUndefined();
  });
});

describe("diaryCacheService.flushOfflineSyncQueue", () => {
  const queuedPayload = {
    date: "2026-01-01",
    title: "Queued",
    mood: null,
    contentHtml: "<p>Queued</p>",
    contentText: "Queued",
    contentJson: { type: "doc", content: [] },
    wordCount: 1,
    baseRev: 5,
  };

  beforeEach(() => {
    resetServiceMocks();
    dbMock.getAllSyncItems.mockResolvedValue([
      { key: "2026-01-01", value: JSON.stringify(queuedPayload) },
    ]);
    dbMock.getSyncIndex.mockResolvedValue({
      date: "2026-01-01",
      updatedAt: "2026-01-01T10:00:00.000Z",
      v: 3,
      rev: 6,
    });
  });

  it("pushes the atomically observed revision, not a stale queued baseRev", async () => {
    actionsMock.saveEntryAction.mockResolvedValue({
      success: true,
      data: {
        updatedAt: "2026-01-01T11:00:00.000Z",
        notebookId: null,
        createdAt: "2026-01-01T09:00:00.000Z",
        rev: 7,
      },
    });

    await diaryCacheService.flushOfflineSyncQueue(masterKey, "2026-01-02");

    expect(actionsMock.saveEntryAction).toHaveBeenCalledWith(
      expect.objectContaining({ date: "2026-01-01", baseRev: 6 }),
      expect.any(String),
    );
    expect(dbMock.deleteSyncItem).toHaveBeenCalledWith("2026-01-01");
  });

  it("advances the observed revision when a newer local edit is still queued", async () => {
    // A push of an older snapshot succeeds while autosave has already enqueued
    // a newer edit. The queue item must survive, and its future baseRev must
    // move to the revision this device just created — otherwise the server
    // reports a false conflict against our own write.
    actionsMock.saveEntryAction.mockResolvedValue({
      success: true,
      data: {
        updatedAt: "2026-01-01T11:00:00.000Z",
        notebookId: null,
        createdAt: "2026-01-01T09:00:00.000Z",
        rev: 7,
      },
    });
    dbMock.getSyncItem.mockResolvedValue(
      JSON.stringify({ ...queuedPayload, title: "Newer local edit" }),
    );

    const result = await diaryCacheService.flushOfflineSyncQueue(
      masterKey,
      "2026-01-02",
    );

    expect(dbMock.advanceSyncIndexRev).toHaveBeenCalledWith("2026-01-01", 7);
    expect(dbMock.deleteSyncItem).not.toHaveBeenCalled();
    expect(result.succeeded).toEqual([]);
    expect(result.failed).toEqual([]);
  });

  it("classifies a terminal rejection and keeps the encrypted entry queued", async () => {
    actionsMock.saveEntryAction.mockResolvedValue({
      success: false,
      error: "This page is beyond your writing window.",
      failure: { code: "invalid", retryable: false },
    });

    const result = await diaryCacheService.flushOfflineSyncQueue(
      masterKey,
      "2026-01-02",
    );

    expect(result.rejected).toEqual([
      {
        date: "2026-01-01",
        reason: "This page is beyond your writing window.",
        code: "invalid",
      },
    ]);
    expect(result.failed).toEqual([]);
    // Never discard the local encrypted writing just because the cloud said no.
    expect(dbMock.deleteSyncItem).not.toHaveBeenCalled();
  });

  it("rejects an oversized encrypted page locally without losing it", async () => {
    // Four 300k-char ciphertext fields serialize past the Server Action cap.
    cryptoMock.encryptText.mockResolvedValue("x".repeat(300_000));

    const result = await diaryCacheService.flushOfflineSyncQueue(
      masterKey,
      "2026-01-02",
    );

    expect(actionsMock.saveEntryAction).not.toHaveBeenCalled();
    expect(result.rejected).toEqual([
      expect.objectContaining({ date: "2026-01-01", code: "too_large" }),
    ]);
    expect(result.rejected[0]?.reason).toMatch(/too long to sync/i);
    expect(result.failed).toEqual([]);
    // The encrypted queue item stays for a later retry/export.
    expect(dbMock.deleteSyncItem).not.toHaveBeenCalled();
  });

  it("keeps a transient failure retryable instead of terminal", async () => {
    actionsMock.saveEntryAction.mockResolvedValue({
      success: false,
      error: "An error occurred with our systems.",
      failure: { code: "transient", retryable: true },
    });

    const result = await diaryCacheService.flushOfflineSyncQueue(
      masterKey,
      "2026-01-02",
    );

    expect(result.rejected).toEqual([]);
    expect(result.failed).toEqual(["2026-01-01"]);
  });

  it("does not send a held (already terminally rejected) date", async () => {
    const result = await diaryCacheService.flushOfflineSyncQueue(
      masterKey,
      "2026-01-02",
      { hold: new Set(["2026-01-01"]) },
    );

    expect(actionsMock.saveEntryAction).not.toHaveBeenCalled();
    expect(result).toEqual({
      succeeded: [],
      failed: [],
      conflicted: [],
      rejected: [],
      readFailed: false,
    });
  });

  it("aborts when the active account changes while a push is in flight", async () => {
    // Two queued dates. The first push simulates an account switch finishing
    // before it resolves; neither result may be written into the new account's
    // namespace and the second item must never be sent under the new session.
    dbMock.getAllSyncItems.mockResolvedValue([
      { key: "2026-01-01", value: JSON.stringify(queuedPayload) },
      {
        key: "2026-01-02",
        value: JSON.stringify({ ...queuedPayload, date: "2026-01-02" }),
      },
    ]);
    actionsMock.saveEntryAction.mockImplementation(async () => {
      epochState.epoch += 1;
      return {
        success: true,
        data: {
          updatedAt: "2026-01-01T11:00:00.000Z",
          notebookId: null,
          createdAt: "2026-01-01T09:00:00.000Z",
          rev: 7,
        },
      };
    });

    const result = await diaryCacheService.flushOfflineSyncQueue(
      masterKey,
      "2026-01-03",
    );

    expect(actionsMock.saveEntryAction).toHaveBeenCalledTimes(1);
    expect(dbMock.deleteSyncItem).not.toHaveBeenCalled();
    expect(dbMock.set).not.toHaveBeenCalled();
    // The in-flight item is reported as unflushed and both stay queued.
    expect(result.failed).toContain("2026-01-01");
    expect(result.succeeded).toEqual([]);
  });
});

describe("diaryCacheService unreadable local cache", () => {
  const failure = {
    ok: false as const,
    reason: "blocked" as const,
    error: new Error("IndexedDB is unavailable"),
  };

  beforeEach(resetServiceMocks);

  it("reports a typed failure instead of an empty diary, and writes nothing", async () => {
    dbMock.tryGetAllEntries.mockResolvedValue(failure);

    const outcome =
      await diaryCacheService.getLocalCacheTimelineWithStatus(masterKey);

    expect(outcome).toMatchObject({ ok: false, reason: "blocked" });
    // An unreadable timeline must not backfill or prune the sync index.
    expect(dbMock.putSyncIndex).not.toHaveBeenCalled();
    expect(dbMock.deleteSyncIndex).not.toHaveBeenCalled();
  });

  it("does not prune or fetch when the sync queue cannot be read", async () => {
    actionsMock.getEntrySyncListAction.mockResolvedValue({
      success: true,
      data: [],
    });
    dbMock.tryGetAllSyncItems.mockResolvedValue(failure);

    const ok = await diaryCacheService.syncDiaryCache(masterKey, "2026-01-02");

    expect(ok).toBe(false);
    expect(dbMock.delete).not.toHaveBeenCalled();
    expect(dbMock.deleteDocument).not.toHaveBeenCalled();
    expect(dbMock.deleteSyncItem).not.toHaveBeenCalled();
    expect(dbMock.deleteSyncIndex).not.toHaveBeenCalled();
  });

  it("flags a failed queue read instead of claiming a clean drain", async () => {
    dbMock.tryGetAllSyncItems.mockResolvedValue(failure);

    const result = await diaryCacheService.flushOfflineSyncQueue(
      masterKey,
      "2026-01-02",
    );

    expect(result.readFailed).toBe(true);
    expect(result.succeeded).toEqual([]);
    expect(actionsMock.saveEntryAction).not.toHaveBeenCalled();
  });

  it("keeps a date when its pending-queue re-check fails", async () => {
    actionsMock.getEntrySyncListAction.mockResolvedValue({
      success: true,
      data: [], // server says nothing exists → this date is a prune candidate
    });
    dbMock.getAllSyncIndex.mockResolvedValue([
      { date: "2026-01-01", updatedAt: "2026-01-01T09:00:00.000Z", v: 3 },
    ]);
    dbMock.tryGetSyncItem.mockResolvedValue(failure);

    await diaryCacheService.syncDiaryCache(masterKey, "2026-01-02");

    // Fail closed: the unreadable queue could hide an unsynced edit.
    expect(dbMock.delete).not.toHaveBeenCalledWith("2026-01-01");
    expect(dbMock.deleteDocument).not.toHaveBeenCalledWith("2026-01-01");
  });
});

describe("diaryCacheService.previewConflict", () => {
  beforeEach(resetServiceMocks);

  it("decrypts both versions for display without writing either one", async () => {
    const cipherTitle = `${"a".repeat(24)}:${"b".repeat(32)}`;
    const cipherText = `${"c".repeat(24)}:${"d".repeat(32)}`;

    dbMock.getSyncItem.mockResolvedValue(
      JSON.stringify({
        title: "Local title",
        wordCount: 12,
        contentText: "Local body",
      }),
    );
    dbMock.getSyncIndex.mockResolvedValue({
      date: "2026-01-01",
      updatedAt: "2026-01-01T10:00:00.000Z",
      v: 3,
      rev: 2,
    });
    cryptoMock.decryptText.mockImplementation(async (value: string) => {
      if (value === cipherTitle) return "Remote title";
      if (value === cipherText) return "Remote body";
      return value;
    });

    const conflict = {
      date: "2026-01-01",
      kind: "conflict" as const,
      serverRev: 3,
      serverEntry: JSON.stringify({
        date: "2026-01-01",
        title: cipherTitle,
        contentHtml: "",
        contentText: cipherText,
        contentJson: "",
        mood: null,
        wordCount: 20,
        notebookId: null,
        createdAt: "2026-01-01T09:00:00.000Z",
        updatedAt: "2026-01-01T11:00:00.000Z",
        rev: 3,
      }),
      detectedAt: "2026-01-01T12:00:00.000Z",
    };

    const preview = await diaryCacheService.previewConflict(
      conflict,
      masterKey,
    );

    expect(preview.local).toEqual({
      title: "Local title",
      wordCount: 12,
      editedAt: "2026-01-01T10:00:00.000Z",
      excerpt: "Local body",
    });
    expect(preview.remote).toEqual({
      title: "Remote title",
      wordCount: 20,
      editedAt: "2026-01-01T11:00:00.000Z",
      excerpt: "Remote body",
    });
    // A preview is read-only: no store was mutated.
    expect(dbMock.set).not.toHaveBeenCalled();
    expect(dbMock.putConflict).not.toHaveBeenCalled();
    expect(dbMock.deleteConflict).not.toHaveBeenCalled();
  });
});

describe("filterLocalTimeline", () => {
  const entry = (overrides: Partial<CachedMetadata> = {}): CachedMetadata => ({
    date: "2026-01-01",
    title: "Quiet Rainy Afternoon",
    snippet: "Short preview",
    contentText: `It has been raining all day. ${"x".repeat(300)} END_MARKER`,
    wordCount: 12,
    mood: 3,
    notebookId: "nb-1",
    updatedAt: "2026-01-01T14:00:00.000Z",
    v: 3,
    ...overrides,
  });

  it("matches words beyond the 240-char snippet (full-text search)", () => {
    const items = [entry()];
    const result = filterLocalTimeline(items, {
      search: "END_MARKER",
      localToday: "2026-01-02",
    });
    expect(result).toHaveLength(1);
  });

  it("matches the title case-insensitively", () => {
    const items = [entry()];
    expect(
      filterLocalTimeline(items, { search: "rainy", localToday: "2026-01-02" }),
    ).toHaveLength(1);
    expect(
      filterLocalTimeline(items, {
        search: "garden",
        localToday: "2026-01-02",
      }),
    ).toHaveLength(0);
  });

  it("matches ISO date fragments", () => {
    const items = [entry()];
    expect(
      filterLocalTimeline(items, {
        search: "2026-01-01",
        localToday: "2026-01-02",
      }),
    ).toHaveLength(1);
    expect(
      filterLocalTimeline(items, { search: "2025", localToday: "2026-01-02" }),
    ).toHaveLength(0);
  });

  it("matches human-readable dates ('Jan 1', 'January 1, 2026')", () => {
    const items = [entry()];
    expect(
      filterLocalTimeline(items, { search: "Jan 1", localToday: "2026-01-02" }),
    ).toHaveLength(1);
    expect(
      filterLocalTimeline(items, {
        search: "january 1, 2026",
        localToday: "2026-01-02",
      }),
    ).toHaveLength(1);
    expect(
      filterLocalTimeline(items, { search: "jul", localToday: "2026-01-02" }),
    ).toHaveLength(0);
  });

  it("falls back to the snippet for records without full text", () => {
    const items = [entry({ contentText: "" })];
    expect(
      filterLocalTimeline(items, {
        search: "preview",
        localToday: "2026-01-02",
      }),
    ).toHaveLength(1);
    expect(
      filterLocalTimeline(items, {
        search: "END_MARKER",
        localToday: "2026-01-02",
      }),
    ).toHaveLength(0);
  });

  it("filters by mood", () => {
    const items = [entry(), entry({ date: "2026-01-02", mood: 5 })];
    const result = filterLocalTimeline(items, {
      moodFilter: 5,
      localToday: "2026-01-03",
    });
    expect(result).toHaveLength(1);
    expect(result[0]?.date).toBe("2026-01-02");
  });

  it("filters by week time range", () => {
    const items = [entry(), entry({ date: "2025-12-01" })];
    const result = filterLocalTimeline(items, {
      timeFilter: "week",
      localToday: "2026-01-03",
    });
    expect(result).toHaveLength(1);
    expect(result[0]?.date).toBe("2026-01-01");
  });

  it("combines mood + search", () => {
    const items = [
      entry({ date: "2026-01-01", mood: 3, title: "Rain" }),
      entry({ date: "2026-01-02", mood: 5, title: "Sun" }),
    ];
    const result = filterLocalTimeline(items, {
      moodFilter: 3,
      search: "rain",
      localToday: "2026-01-03",
    });
    expect(result).toHaveLength(1);
    expect(result[0]?.date).toBe("2026-01-01");
  });
});
