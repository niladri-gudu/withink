import { describe, expect, it } from "vitest";

import type { Cipher } from "../crypto";
import { MemoryInstrument, type MemoryIndexStore } from "./service";
import type { MemoryDocument } from "./types";
import { verifyHits } from "./verify";

function doc(date: string, title: string, contentText: string): MemoryDocument {
  return {
    date,
    title,
    contentText,
    mood: 3,
    notebookId: "nb_daily",
    wordCount: contentText.trim().split(/\s+/).filter(Boolean).length,
  };
}

function toCodePointHex(value: string): string {
  return Array.from(value)
    .map((char) => char.codePointAt(0)!.toString(16).padStart(6, "0"))
    .join("");
}

function fromCodePointHex(value: string): string {
  const out: string[] = [];
  for (let i = 0; i < value.length; i += 6) {
    out.push(String.fromCodePoint(Number.parseInt(value.slice(i, i + 6), 16)));
  }
  return out.join("");
}

const cipher: Cipher<string> = {
  async encryptText(plaintext, key) {
    if (key !== "unlocked") throw new Error("locked");
    return `testiv:${toCodePointHex(plaintext)}`;
  },
  async decryptText(ciphertext, key) {
    if (key !== "unlocked") throw new Error("wrong key");
    const [iv, body] = ciphertext.split(":");
    if (iv !== "testiv" || !body) throw new Error("corrupt");
    return fromCodePointHex(body);
  },
};

function memoryStore(initial: string | null = null): MemoryIndexStore & {
  readonly value: string | null;
} {
  let value = initial;
  return {
    get value() {
      return value;
    },
    async read() {
      return value;
    },
    async write(next: string) {
      value = next;
    },
    async clear() {
      value = null;
    },
  };
}

const DOCS = [
  doc("2021-03-15", "River walk", "I walked by the river and thought about patience."),
  doc("2022-07-04", "Work", "The river question came back at work."),
  doc("2023-11-20", "Quiet", "Nothing happened. I listened to music."),
];

describe("MemoryInstrument lifecycle", () => {
  it("builds once, flushes ciphertext, then loads without rebuilding", async () => {
    const store = memoryStore();
    const first = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => DOCS,
    });

    const index = await first.ready();
    expect(index.size).toBe(DOCS.length);
    expect(first.rebuildReason).toBe("missing");
    expect(first.hasUnsavedChanges).toBe(true);
    await first.flush();
    expect(first.hasUnsavedChanges).toBe(false);
    expect(store.value).toBeTruthy();
    expect(store.value).not.toContain("river");

    const second = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => DOCS,
    });
    const restored = await second.ready();
    expect(second.rebuildReason).toBe("clean");
    expect(JSON.stringify(await second.search("river"))).toBe(
      JSON.stringify(await first.search("river")),
    );
    expect(restored.size).toBe(DOCS.length);
  });

  it("rebuilds when the corpus no longer matches the stored index", async () => {
    const store = memoryStore();
    const first = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => DOCS,
    });
    await first.ready();
    await first.flush();

    // One entry was deleted on another device while this one was closed.
    const reduced = DOCS.slice(1);
    const second = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => reduced,
    });
    const index = await second.ready();
    expect(second.rebuildReason).toBe("stale");
    expect(index.has("2021-03-15")).toBe(false);
    expect((await second.search("river")).map((hit) => hit.date)).not.toContain(
      "2021-03-15",
    );
  });

  it("rebuilds after a corrupt blob instead of failing", async () => {
    const store = memoryStore("{not json");
    const instrument = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => DOCS,
    });
    const index = await instrument.ready();
    expect(instrument.rebuildReason).toBe("corrupt");
    expect(index.size).toBe(DOCS.length);
    expect(instrument.lastLoadError).not.toBeNull();
  });

  it("never resurfaces a deleted entry, even after a reload", async () => {
    const store = memoryStore();
    const docs = [...DOCS];
    const instrument = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => docs,
    });
    await instrument.ready();

    instrument.recordDelete("2021-03-15");
    const at = docs.findIndex((entry) => entry.date === "2021-03-15");
    docs.splice(at, 1);
    await instrument.flush();

    const reloaded = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => docs,
    });
    expect(
      (await reloaded.search("river")).map((hit) => hit.date),
    ).not.toContain("2021-03-15");
  });

  it("rebuilds when an entry is edited on the same date elsewhere", async () => {
    const store = memoryStore();
    const v1: MemoryDocument[] = DOCS.map((entry) => ({
      ...entry,
      updatedAt: "2026-01-01T00:00:00.000Z",
    }));
    const first = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => v1,
    });
    await first.ready();
    await first.flush();

    // Another tab rewrote 2023-11-20: same date set, different text, newer
    // version. Same-date was previously treated as "clean" and the stale
    // terms leaked into search evidence.
    const v2 = v1.map((entry) =>
      entry.date === "2023-11-20"
        ? {
            ...entry,
            contentText: "Nothing happened. I listened to a lighthouse.",
            updatedAt: "2026-02-02T00:00:00.000Z",
          }
        : entry,
    );

    const second = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => v2,
    });
    await second.ready();
    expect(second.rebuildReason).toBe("stale");
    expect((await second.search("lighthouse")).map((hit) => hit.date)).toEqual([
      "2023-11-20",
    ]);
    expect(await second.search("music")).toEqual([]);
    expect(verifyHits(await second.search("lighthouse"), second.documents)).toEqual(
      [],
    );
  });

  it("stores a corpus fingerprint and accepts an unchanged corpus", async () => {
    const store = memoryStore();
    const docs: MemoryDocument[] = DOCS.map((entry) => ({
      ...entry,
      updatedAt: "2026-01-01T00:00:00.000Z",
    }));
    const first = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => docs,
    });
    await first.ready();
    await first.flush();
    // The fingerprint must not be plaintext entry content.
    expect(store.value).not.toContain("river");
    expect(store.value).not.toContain("lighthouse");

    const second = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => docs,
    });
    await second.ready();
    expect(second.rebuildReason).toBe("clean");
  });

  it("updates incrementally on save without re-encrypting", async () => {
    const store = memoryStore();
    const docs = [...DOCS];
    const instrument = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => docs,
    });
    await instrument.ready();
    await instrument.flush();
    const before = store.value;

    const created = doc("2024-01-02", "Harbour", "A new harbour appeared.");
    docs.push(created);
    instrument.recordSave(created);

    expect(store.value).toBe(before); // nothing written until flush
    expect(instrument.hasUnsavedChanges).toBe(true);
    expect((await instrument.search("harbour"))[0]?.date).toBe("2024-01-02");

    await instrument.flush();
    expect(store.value).not.toBe(before);
  });

  it("serves every capability and keeps evidence verbatim", async () => {
    const instrument = new MemoryInstrument({
      store: memoryStore(),
      cipher,
      key: "unlocked",
      loadCorpus: async () => DOCS,
    });

    const hits = await instrument.search("river");
    expect(verifyHits(hits, instrument.documents)).toEqual([]);

    const threads = await instrument.threads({ minDocuments: 2 });
    expect(Array.isArray(threads)).toBe(true);
    for (const thread of threads) {
      expect(thread.evidence.length).toBeGreaterThan(0);
    }

    const points = await instrument.evolution("river");
    expect(points.map((point) => point.date)).toEqual([
      "2021-03-15",
      "2022-07-04",
    ]);

    expect(await instrument.decisions({ today: "2024-01-01" })).toEqual([]);
    const sections = await instrument.resurface({ today: "2024-03-15" });
    expect(sections.map((section) => section.kind)).toEqual(["on-this-day"]);
    expect(sections[0]?.hits.map((hit) => hit.date)).toEqual(["2021-03-15"]);
  });

  it("replays a save that arrives while the corpus is loading", async () => {
    const store = memoryStore();
    let open: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const docs = [...DOCS];
    const instrument = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => {
        await gate;
        return docs;
      },
    });

    const ready = instrument.ready();
    // A chunked build yields, so the editor can save mid-build.
    instrument.recordSave(doc("2024-05-05", "Harbour", "Harbour at dusk."));
    open!();
    const index = await ready;

    expect(index.has("2024-05-05")).toBe(true);
    expect((await instrument.search("harbour")).map((hit) => hit.date)).toEqual([
      "2024-05-05",
    ]);
    expect(instrument.hasUnsavedChanges).toBe(true);
  });

  it("never writes after dispose (lock during an in-flight load)", async () => {
    const store = memoryStore();
    let open: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const instrument = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => {
        await gate;
        return DOCS;
      },
    });

    const ready = instrument.ready();
    instrument.dispose(); // lock while the corpus is loading
    open!();

    await expect(ready).rejects.toThrow(/released/);
    await instrument.flush();
    expect(store.value).toBeNull();
    await expect(instrument.ready()).rejects.toThrow(/released/);
  });

  it("never writes a save buffered before dispose", async () => {
    const store = memoryStore();
    const instrument = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => DOCS,
    });
    await instrument.ready();
    instrument.recordSave(doc("2024-05-05", "Harbour", "Harbour at dusk."));
    expect(instrument.hasUnsavedChanges).toBe(true);

    instrument.dispose(); // account switch / sign-out
    await instrument.flush();

    // The new account's stored index must not be overwritten by the old one.
    expect(store.value).toBeNull();
  });

  it("destroy() forgets the index but leaves the corpus intact", async () => {
    const store = memoryStore();
    const instrument = new MemoryInstrument({
      store,
      cipher,
      key: "unlocked",
      loadCorpus: async () => DOCS,
    });
    await instrument.ready();
    await instrument.flush();
    await instrument.destroy();
    expect(store.value).toBeNull();
    // Rebuild works without any journal loss.
    expect((await instrument.ready()).size).toBe(DOCS.length);
  });
});
