import { describe, expect, it, vi } from "vitest";

import {
  buildCachedMetadata,
  decryptLocalTimeline,
  encryptServerFields,
  isCachedEntryMetadata,
  LOCAL_METADATA_VERSION,
  MEMORY_INDEX_KEY,
  purgeLocalEntry,
  type JournalPurgeStore,
} from "./local-journal";

/** Reversible stand-in cipher so the tests assert records, not AES. */
const cipher = {
  async decryptText(value: string): Promise<string> {
    if (!value.startsWith("enc:")) throw new Error("bad ciphertext");
    return value.slice(4);
  },
};

function metadataRow(date: string, title: string) {
  return {
    date,
    title,
    snippet: title,
    contentText: title,
    wordCount: 2,
    mood: null,
    updatedAt: `${date}T12:00:00.000Z`,
    v: LOCAL_METADATA_VERSION,
  };
}

describe("buildCachedMetadata", () => {
  it("builds the canonical row with derived snippet, search text and version", () => {
    const row = buildCachedMetadata({
      date: "2026-07-04",
      title: "Morning",
      contentText: "A quiet  start\n\nand a long walk.",
      wordCount: 7,
      mood: 3,
      notebookId: null,
      createdAt: "2026-07-04T06:00:00.000Z",
      updatedAt: "2026-07-04T07:00:00.000Z",
    });

    expect(row.v).toBe(LOCAL_METADATA_VERSION);
    expect(row.snippet).toBe("A quiet start and a long walk.");
    expect(row.searchText).toContain("morning");
    expect(row.searchText).toContain("quiet");
    // Null notebook/createdAt are omitted, never persisted as null.
    expect(row.notebookId).toBeUndefined();
    expect(row.contentText).toBe("A quiet  start\n\nand a long walk.");
  });

  it("coerces missing title and word count", () => {
    const row = buildCachedMetadata({
      date: "2026-07-04",
      title: "",
      contentText: "",
      wordCount: 0,
      mood: null,
      updatedAt: "2026-07-04T07:00:00.000Z",
    });
    expect(row.title).toBe("");
    expect(row.wordCount).toBe(0);
    expect(row.snippet).toBe("");
  });
});

describe("isCachedEntryMetadata", () => {
  it("accepts a metadata row", () => {
    expect(isCachedEntryMetadata(metadataRow("2026-07-04", "Day"))).toBe(true);
  });

  it("rejects the memory-index blob, arrays and missing dates", () => {
    expect(
      isCachedEntryMetadata({
        format: 1,
        indexVersion: 1,
        ciphertext: "aa:bb",
      }),
    ).toBe(false);
    expect(isCachedEntryMetadata([])).toBe(false);
    expect(isCachedEntryMetadata(null)).toBe(false);
    expect(isCachedEntryMetadata({ title: "no date" })).toBe(false);
  });
});

describe("decryptLocalTimeline", () => {
  it("decrypts valid rows, sorts newest first, and skips the memory index", async () => {
    const onSkip = vi.fn();
    const rows = [
      {
        key: "2026-07-01",
        value: `enc:${JSON.stringify(metadataRow("2026-07-01", "Older"))}`,
      },
      {
        key: "2026-07-09",
        value: `enc:${JSON.stringify(metadataRow("2026-07-09", "Newer"))}`,
      },
      {
        key: MEMORY_INDEX_KEY,
        value: JSON.stringify({ format: 1, ciphertext: "x:y" }),
      },
    ];

    const timeline = await decryptLocalTimeline(rows, cipher, "key", { onSkip });

    expect(timeline.map((row) => row.title)).toEqual(["Newer", "Older"]);
    // The reserved key is skipped before decryption, so it is not an "error".
    expect(onSkip).not.toHaveBeenCalled();
  });

  it("skips an undecryptable row and reports it, without blanking the timeline", async () => {
    const onSkip = vi.fn();
    const rows = [
      { key: "2026-07-01", value: "not-ciphertext" },
      {
        key: "2026-07-02",
        value: `enc:${JSON.stringify(metadataRow("2026-07-02", "Survivor"))}`,
      },
    ];

    const timeline = await decryptLocalTimeline(rows, cipher, "key", { onSkip });

    expect(timeline.map((row) => row.title)).toEqual(["Survivor"]);
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onSkip.mock.calls[0]?.[0]).toBe("2026-07-01");
  });

  it("skips a row that decrypts to a non-metadata shape", async () => {
    const rows = [
      { key: "2026-07-01", value: `enc:${JSON.stringify({ hello: "world" })}` },
    ];

    expect(await decryptLocalTimeline(rows, cipher, "key")).toEqual([]);
  });
});

describe("encryptServerFields", () => {
  it("encrypts each field independently and stringifies the document", async () => {
    const encrypting = {
      async encryptText(value: string): Promise<string> {
        return `enc:${value}`;
      },
    };

    const fields = await encryptServerFields(
      {
        title: "Title",
        contentHtml: "<p>Body</p>",
        contentText: "Body",
        contentJson: { type: "doc" },
      },
      encrypting,
      "key",
    );

    expect(fields).toEqual({
      title: "enc:Title",
      contentHtml: "enc:<p>Body</p>",
      contentText: "enc:Body",
      contentJson: 'enc:{"type":"doc"}',
    });
  });
});

describe("purgeLocalEntry", () => {
  it("deletes metadata, document, queue and sync index for the date", async () => {
    const store: JournalPurgeStore = {
      deleteMetadata: vi.fn(async () => {}),
      deleteDocument: vi.fn(async () => {}),
      deleteSyncItem: vi.fn(async () => {}),
      deleteSyncIndex: vi.fn(async () => {}),
    };

    await purgeLocalEntry(store, "2026-07-04");

    expect(store.deleteMetadata).toHaveBeenCalledWith("2026-07-04");
    expect(store.deleteDocument).toHaveBeenCalledWith("2026-07-04");
    expect(store.deleteSyncItem).toHaveBeenCalledWith("2026-07-04");
    expect(store.deleteSyncIndex).toHaveBeenCalledWith("2026-07-04");
  });
});
