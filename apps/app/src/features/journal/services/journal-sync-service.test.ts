import { beforeEach, describe, expect, it, vi } from "vitest";

import { JournalSyncService } from "./journal-sync-service";

const { flushMock, syncMock } = vi.hoisted(() => ({
  flushMock: vi.fn(),
  syncMock: vi.fn(),
}));

const { getAllSyncItemsMock } = vi.hoisted(() => ({
  getAllSyncItemsMock: vi.fn(),
}));

vi.mock("@/lib/diary-cache-db", () => ({
  diaryCacheDB: {
    getAllSyncItems: getAllSyncItemsMock,
  },
}));

vi.mock("./diary-cache-service", () => ({
  diaryCacheService: {
    flushOfflineSyncQueue: flushMock,
    syncDiaryCache: syncMock,
  },
}));

const masterKey = {} as CryptoKey;

describe("JournalSyncService", () => {
  beforeEach(() => {
    flushMock.mockReset().mockResolvedValue({
      succeeded: [],
      failed: [],
      conflicted: [],
      rejected: [],
    });
    syncMock.mockReset().mockResolvedValue(true);
    getAllSyncItemsMock.mockReset().mockResolvedValue([]);
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: true,
    });
  });

  it("reports synced for unknown dates", () => {
    const service = new JournalSyncService();
    expect(service.getStatus("2026-01-01")).toBe("synced");
  });

  it("marks a date pending and notifies listeners", () => {
    const service = new JournalSyncService();
    const listener = vi.fn();
    const unsubscribe = service.subscribe(listener);

    service.markPending("2026-01-01");

    expect(service.getStatus("2026-01-01")).toBe("pending");
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("flushes the pending queue then pulls during a full sync", async () => {
    flushMock.mockResolvedValue({ succeeded: ["2026-01-01"], failed: [] });

    const service = new JournalSyncService();
    await service.requestSync(masterKey);

    expect(flushMock).toHaveBeenCalledTimes(1);
    expect(syncMock).toHaveBeenCalledTimes(1);
    // After a successful push the queue is empty -> synced again.
    expect(service.getStatus("2026-01-01")).toBe("synced");
  });

  it("runs push-only on requestPush", async () => {
    const service = new JournalSyncService();
    await service.requestPush(masterKey);

    expect(flushMock).toHaveBeenCalledTimes(1);
    expect(syncMock).not.toHaveBeenCalled();
  });

  it("skips the network when offline without leaving queued work", async () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });

    const service = new JournalSyncService();
    await service.requestSync(masterKey);

    expect(flushMock).not.toHaveBeenCalled();
    expect(syncMock).not.toHaveBeenCalled();
    // The run terminates — a later online sync still works.
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: true,
    });
    await service.requestSync(masterKey);
    expect(flushMock).toHaveBeenCalledTimes(1);
  });

  it("tracks dates still queued as pending after a sync cycle", async () => {
    getAllSyncItemsMock.mockResolvedValue([{ key: "2026-01-02", value: "x" }]);

    const service = new JournalSyncService();
    await service.requestSync(masterKey);

    expect(service.getStatus("2026-01-02")).toBe("pending");
    expect(service.getStatus("2026-01-01")).toBe("synced");
  });

  it("coalesces concurrent sync requests into a single in-flight run", async () => {
    const resolvers: Array<
      (value: { succeeded: string[]; failed: string[] }) => void
    > = [];
    flushMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const service = new JournalSyncService();
    const first = service.requestSync(masterKey);
    const second = service.requestSync(masterKey);

    // Only one run is in flight despite two requests (no parallel push).
    await vi.waitFor(() => {
      expect(flushMock).toHaveBeenCalledTimes(1);
    });
    await Promise.resolve();
    expect(flushMock).toHaveBeenCalledTimes(1);

    // Resolve the first push; the queued second request starts a follow-up run.
    resolvers[0]?.({ succeeded: [], failed: [] });
    await vi.waitFor(() => {
      expect(flushMock).toHaveBeenCalledTimes(2);
    });
    resolvers[1]?.({ succeeded: [], failed: [] });

    await Promise.all([first, second]);
    // Only the first run pulled; the follow-up was push-only.
    expect(syncMock).toHaveBeenCalledTimes(1);
  });

  it("joins an in-flight run into a single pull instead of starting a second", async () => {
    // The timeline warm-up and the provider's unlock sync can both request a
    // full sync at once. They must collapse into one network pull (the
    // single-flight contract the entries gate relies on to avoid re-reading a
    // half-filled cache).
    let resolvePull: (ok: boolean) => void = () => {};
    syncMock.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          resolvePull = resolve;
        }),
    );

    const service = new JournalSyncService();
    const first = service.requestSync(masterKey);
    const second = service.requestSync(masterKey);
    await vi.waitFor(() => {
      expect(syncMock).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(syncMock).toHaveBeenCalledTimes(1);

    resolvePull(true);
    await Promise.all([first, second]);
  });

  it("resets pending dates once the queue is cleared by a sync", async () => {
    const service = new JournalSyncService();
    service.markPending("2026-01-01");
    expect(service.getStatus("2026-01-01")).toBe("pending");

    await service.requestPush(masterKey);

    expect(service.getStatus("2026-01-01")).toBe("synced");
  });

  it("never reports synced while the sync queue cannot be read", async () => {
    const service = new JournalSyncService();
    flushMock.mockResolvedValue({
      succeeded: [],
      failed: [],
      conflicted: [],
      rejected: [],
      readFailed: true,
    });
    getAllSyncItemsMock.mockRejectedValueOnce(new Error("unreadable queue"));

    await service.requestPush(masterKey);

    // A date that was never explicitly marked pending must still not claim a
    // cloud save when the queue's contents are unknown.
    expect(service.isQueueStateUnknown()).toBe(true);
    expect(service.getStatus("2026-01-01")).toBe("pending");

    // Once readable again, a clean queue settles back to synced.
    flushMock.mockResolvedValue({
      succeeded: [],
      failed: [],
      conflicted: [],
      rejected: [],
      readFailed: false,
    });
    getAllSyncItemsMock.mockResolvedValue([]);
    await service.requestPush(masterKey);

    expect(service.isQueueStateUnknown()).toBe(false);
    expect(service.getStatus("2026-01-01")).toBe("synced");
  });

  it("turns a terminal rejection into an honest blocked state, not endless syncing", async () => {
    getAllSyncItemsMock.mockResolvedValue([
      { key: "2025-01-01", value: "queued" },
    ]);
    flushMock.mockResolvedValue({
      succeeded: [],
      failed: [],
      conflicted: [],
      rejected: [
        {
          date: "2025-01-01",
          reason: "This page is beyond your writing window.",
          code: "invalid",
        },
      ],
    });

    const service = new JournalSyncService();
    await service.requestPush(masterKey);

    expect(service.getStatus("2025-01-01")).toBe("blocked");
    expect(service.getBlockedInfo("2025-01-01")).toEqual({
      reason: "This page is beyond your writing window.",
      code: "invalid",
    });
    expect(service.getBlockedCount()).toBe(1);
  });

  it("holds a blocked date out of later background pushes", async () => {
    getAllSyncItemsMock.mockResolvedValue([
      { key: "2025-01-01", value: "queued" },
    ]);
    flushMock.mockResolvedValueOnce({
      succeeded: [],
      failed: [],
      conflicted: [],
      rejected: [
        {
          date: "2025-01-01",
          reason: "Beyond the plan window.",
          code: "invalid",
        },
      ],
    });

    const service = new JournalSyncService();
    await service.requestPush(masterKey);
    flushMock.mockResolvedValue({
      succeeded: [],
      failed: [],
      conflicted: [],
      rejected: [],
    });

    await service.requestPush(masterKey);

    // The second run is told to hold the blocked date; it is not re-sent.
    const lastCall = flushMock.mock.calls.at(-1);
    expect(lastCall?.[2]?.hold?.has("2025-01-01")).toBe(true);
    expect(service.getStatus("2025-01-01")).toBe("blocked");
  });

  it("keeps a transient failure pending instead of terminal", async () => {
    getAllSyncItemsMock.mockResolvedValue([
      { key: "2026-01-01", value: "queued" },
    ]);
    flushMock.mockResolvedValue({
      succeeded: [],
      failed: ["2026-01-01"],
      conflicted: [],
      rejected: [],
    });

    const service = new JournalSyncService();
    await service.requestPush(masterKey);

    expect(service.getStatus("2026-01-01")).toBe("pending");
    expect(service.getBlockedInfo("2026-01-01")).toBeNull();
  });

  it("lifts a terminal block when the user edits the page again", async () => {
    getAllSyncItemsMock.mockResolvedValue([
      { key: "2025-01-01", value: "queued" },
    ]);
    flushMock.mockResolvedValue({
      succeeded: [],
      failed: [],
      conflicted: [],
      rejected: [
        {
          date: "2025-01-01",
          reason: "Beyond the plan window.",
          code: "invalid",
        },
      ],
    });

    const service = new JournalSyncService();
    await service.requestPush(masterKey);
    expect(service.getStatus("2025-01-01")).toBe("blocked");

    service.markPending("2025-01-01");
    expect(service.getStatus("2025-01-01")).toBe("pending");
  });

  it("recovers when an explicit retry succeeds after a terminal block", async () => {
    getAllSyncItemsMock.mockResolvedValue([
      { key: "2025-01-01", value: "queued" },
    ]);
    flushMock.mockResolvedValueOnce({
      succeeded: [],
      failed: [],
      conflicted: [],
      rejected: [
        {
          date: "2025-01-01",
          reason: "Beyond the plan window.",
          code: "invalid",
        },
      ],
    });

    const service = new JournalSyncService();
    await service.requestPush(masterKey);
    expect(service.getStatus("2025-01-01")).toBe("blocked");

    // The plan was upgraded / the user retried: the queue drains.
    getAllSyncItemsMock.mockResolvedValue([]);
    flushMock.mockResolvedValue({
      succeeded: ["2025-01-01"],
      failed: [],
      conflicted: [],
      rejected: [],
    });

    await service.retryBlocked(masterKey);

    expect(service.getStatus("2025-01-01")).toBe("synced");
    expect(service.getBlockedCount()).toBe(0);
  });
});
