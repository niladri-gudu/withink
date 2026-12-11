import { describe, expect, it, vi } from "vitest";
import type { Cipher } from "@withink/core/crypto";
import { MemoryIndex, type MemoryDocument } from "@withink/core/memory";
import type { CachedEntryMetadata } from "@withink/core/timeline";

import type { MasterKey } from "./crypto";
import { createMemoryLocalStore } from "./memory-store";
import {
  MOBILE_MEMORY_INDEX_KEY,
  createMobileMemoryIndexStore,
  createMobileMemoryInstrument,
  toMemoryDocument,
} from "./memory-index-core";

// The adapter imports the native crypto module (which imports expo-crypto),
// even though every test injects its own cipher. Vitest hoists this call.
vi.mock("expo-crypto", () => ({
  getRandomBytes: vi.fn((count: number) => new Uint8Array(count).fill(7)),
}));

/**
 * Behaviour under test (`memory-index-core.ts`, created this session; no prior
 * test file). Proves the native adapter persists only ciphertext, rebuilds on
 * every kind of mismatch, and returns exactly the same ranking as the shared
 * engine the web adapter uses.
 *
 * Mandate, verbatim: "Add coverage for: Wrong encryption key. Corrupted index.
 * Stale index. Rebuild. Incremental edit. Deletion. Account switching. Lock
 * during indexing. Reopening the application." "Verify that web and mobile
 * return equivalent results for the same corpus and query."
 */

const KEY: MasterKey = new Uint8Array([1, 1, 1]);
const OTHER_KEY: MasterKey = new Uint8Array([9, 9, 9]);

function toHex(value: string): string {
  return Array.from(value)
    .map((char) => char.codePointAt(0)!.toString(16).padStart(6, "0"))
    .join("");
}

function fromHex(value: string): string {
  const out: string[] = [];
  for (let i = 0; i < value.length; i += 6) {
    out.push(String.fromCodePoint(Number.parseInt(value.slice(i, i + 6), 16)));
  }
  return out.join("");
}

/** A deterministic stand-in for AES-GCM: the tag proves the key was right. */
const cipher: Cipher<MasterKey> = {
  async encryptText(plaintext, key) {
    return `${key[0]}:${toHex(plaintext)}`;
  },
  async decryptText(ciphertext, key) {
    const [tag, body] = ciphertext.split(":");
    if (Number(tag) !== key[0] || body === undefined) {
      throw new Error("wrong key");
    }
    return fromHex(body);
  },
};

function entry(
  date: string,
  title: string,
  contentText: string,
): CachedEntryMetadata {
  return {
    date,
    title,
    contentText,
    snippet: contentText,
    mood: 3,
    notebookId: "nb_daily",
    wordCount: contentText.split(/\s+/).filter(Boolean).length,
    updatedAt: "2026-01-01T00:00:00.000Z",
    v: 3,
  };
}

const DOCS: CachedEntryMetadata[] = [
  entry(
    "2021-03-15",
    "River walk",
    "I walked by the river and thought about patience.",
  ),
  entry("2022-07-04", "Work", "The river question came back at work."),
  entry("2023-11-20", "Quiet", "Nothing happened. I listened to music."),
];

function instrumentFor(
  store: ReturnType<typeof createMemoryLocalStore>,
  corpus: CachedEntryMetadata[],
  key: MasterKey = KEY,
) {
  return createMobileMemoryInstrument({
    store,
    key,
    cipher,
    loadTimeline: async () => corpus,
  });
}

describe("createMobileMemoryIndexStore", () => {
  it("uses a reserved key and never touches journal rows", async () => {
    const store = createMemoryLocalStore();
    await store.putMetadata("2021-03-15", "journal-ciphertext");
    const indexStore = createMobileMemoryIndexStore(store);

    await indexStore.write("index-blob");
    expect(await indexStore.read()).toBe("index-blob");
    expect(await store.getMetadata(MOBILE_MEMORY_INDEX_KEY)).toBe(
      "index-blob",
    );

    await indexStore.clear();
    expect(await indexStore.read()).toBeNull();
    expect(await store.getMetadata("2021-03-15")).toBe("journal-ciphertext");
  });
});

describe("createMobileMemoryInstrument", () => {
  it("maps the decrypted timeline without changing its content", () => {
    const mapped = toMemoryDocument(DOCS[0]!);
    expect(mapped).toEqual<MemoryDocument>({
      date: "2021-03-15",
      title: "River walk",
      contentText: "I walked by the river and thought about patience.",
      mood: 3,
      notebookId: "nb_daily",
      wordCount: 9,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("persists only ciphertext, then reopens without rebuilding", async () => {
    const store = createMemoryLocalStore();
    const first = instrumentFor(store, DOCS);
    await first.ready();
    expect(first.rebuildReason).toBe("missing");
    await first.flush();

    const raw = await store.getMetadata(MOBILE_MEMORY_INDEX_KEY);
    expect(raw).toBeTruthy();
    expect(raw).not.toContain("river");
    expect(raw).not.toContain("River walk");

    const second = instrumentFor(store, DOCS);
    expect((await second.ready()).size).toBe(DOCS.length);
    expect(second.rebuildReason).toBe("clean");
    expect(JSON.stringify(await second.search("river"))).toBe(
      JSON.stringify(await first.search("river")),
    );
  });

  it("rebuilds after a corrupt blob instead of failing", async () => {
    const store = createMemoryLocalStore();
    await store.putMetadata(MOBILE_MEMORY_INDEX_KEY, "{not json");
    const instrument = instrumentFor(store, DOCS);

    expect((await instrument.ready()).size).toBe(DOCS.length);
    expect(instrument.rebuildReason).toBe("corrupt");
    expect((await instrument.search("river")).length).toBeGreaterThan(0);
  });

  it("rejects a foreign key and rebuilds from the corpus", async () => {
    const store = createMemoryLocalStore();
    const first = instrumentFor(store, DOCS);
    await first.ready();
    await first.flush();

    // A different account (or a re-key) cannot decrypt the previous blob; the
    // corpus is authoritative, so the instrument rebuilds rather than leaking
    // the old account's ranking.
    const foreign = instrumentFor(store, DOCS, OTHER_KEY);
    expect((await foreign.ready()).size).toBe(DOCS.length);
    expect(foreign.rebuildReason).toBe("corrupt");
    await foreign.flush();

    const reopened = instrumentFor(store, DOCS, OTHER_KEY);
    await reopened.ready();
    expect(reopened.rebuildReason).toBe("clean");
  });

  it("rebuilds when an entry is deleted elsewhere", async () => {
    const store = createMemoryLocalStore();
    const first = instrumentFor(store, DOCS);
    await first.ready();
    await first.flush();

    const reduced = DOCS.slice(1);
    const second = instrumentFor(store, reduced);
    const index = await second.ready();
    expect(second.rebuildReason).toBe("stale");
    expect(index.has("2021-03-15")).toBe(false);
    expect((await second.search("river")).map((hit) => hit.date)).not.toContain(
      "2021-03-15",
    );
  });

  it("updates incrementally and never resurfaces a deletion", async () => {
    const store = createMemoryLocalStore();
    const corpus = [...DOCS];
    const instrument = instrumentFor(store, corpus);
    await instrument.ready();
    await instrument.flush();

    const added = entry("2024-01-02", "Harbour", "A new harbour appeared.");
    corpus.push(added);
    instrument.recordSave(toMemoryDocument(added));
    expect((await instrument.search("harbour"))[0]?.date).toBe("2024-01-02");

    instrument.recordDelete("2021-03-15");
    corpus.splice(0, 1);
    await instrument.flush();

    const reopened = instrumentFor(store, corpus);
    expect((await reopened.search("river")).map((hit) => hit.date)).toEqual([
      "2022-07-04",
    ]);
  });

  it("never writes after dispose (lock during an in-flight load)", async () => {
    const store = createMemoryLocalStore();
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const instrument = createMobileMemoryInstrument({
      store,
      key: KEY,
      cipher,
      loadTimeline: async () => {
        await gate;
        return DOCS;
      },
    });

    const ready = instrument.ready();
    instrument.dispose();
    open();

    await expect(ready).rejects.toThrow(/released/);
    await instrument.flush();
    expect(await store.getMetadata(MOBILE_MEMORY_INDEX_KEY)).toBeNull();
  });

  it("never writes a save buffered before an account switch", async () => {
    const store = createMemoryLocalStore();
    const instrument = instrumentFor(store, DOCS);
    await instrument.ready();
    instrument.recordSave(
      toMemoryDocument(entry("2024-05-05", "Harbour", "Harbour at dusk.")),
    );

    instrument.dispose();
    await instrument.flush();

    expect(await store.getMetadata(MOBILE_MEMORY_INDEX_KEY)).toBeNull();
  });

  it("returns the same ranking as the shared engine (web/mobile parity)", async () => {
    const store = createMemoryLocalStore();
    const instrument = instrumentFor(store, DOCS);
    const expected = MemoryIndex.fromDocuments(DOCS.map(toMemoryDocument));

    for (const query of ["river", "work", "music", "nothing"]) {
      expect(JSON.stringify(await instrument.search(query))).toBe(
        JSON.stringify(expected.search(query, instrument.documents)),
      );
    }
  });
});
