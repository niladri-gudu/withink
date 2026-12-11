import { describe, expect, it } from "vitest";

import type { Cipher } from "../crypto";
import { MemoryIndex } from "./memory-index";
import { MemoryInstrument, type MemoryIndexStore } from "./service";
import type { MemoryDocument } from "./types";
import { verifyHits } from "./verify";

/**
 * Large-journal soak.
 *
 * A deterministic 3,000-entry synthetic journal (≈8 years of daily-ish
 * writing) with repeated subjects, empty pages, unusually long pages, edits,
 * deletions, and explicitly marked decisions. Everything here is synthetic;
 * no real journal content is involved. The test runs the real engine through
 * its real lifecycle: first build, reopen, search, incremental edits,
 * deletion, corruption, rebuild, lock/account switch, and chunked warm-up.
 *
 * Mandate, verbatim: "Create a realistic synthetic journal corpus with at
 * least 2,000 entries ... Test: Initial indexing. Reopening. Search.
 * Incremental edits. Deletion. Index corruption. Rebuild. Locking. Account
 * switching. Concurrent tabs. Background warm-up."
 */

const ENTRY_COUNT = 3_000;
const START = Date.UTC(2014, 0, 1);

const TOPICS = [
  "river",
  "harbour",
  "lighthouse",
  "patience",
  "work",
  "music",
  "family",
  "walk",
  "night",
  "morning",
] as const;

const FILLER = [
  "quiet",
  "thought",
  "later",
  "small",
  "window",
  "light",
  "slow",
  "again",
  "street",
  "room",
  "letter",
  "coffee",
] as const;

/** Deterministic LCG so runs are reproducible and content is synthetic. */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function isoDay(dayIndex: number): string {
  return new Date(START + dayIndex * 86_400_000).toISOString().slice(0, 10);
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function buildCorpus(): MemoryDocument[] {
  const random = lcg(20261211);
  const docs: MemoryDocument[] = [];

  for (let i = 0; i < ENTRY_COUNT; i += 1) {
    const date = isoDay(i);
    const topic = TOPICS[Math.floor(i / 37) % TOPICS.length]!;
    const words: string[] = [];

    // Empty pages and unusually long pages are both real journaling states.
    if (i % 97 === 0) {
      docs.push({
        date,
        title: "",
        contentText: "",
        mood: null,
        notebookId: null,
        wordCount: 0,
        updatedAt: `2014-01-01T00:00:${String(i % 60).padStart(2, "0")}.000Z`,
      });
      continue;
    }

    if (i % 131 === 0) {
      for (let w = 0; w < 400; w += 1) {
        words.push(FILLER[Math.floor(random() * FILLER.length)]!);
      }
      words.push(topic);
    } else {
      const length = 18 + Math.floor(random() * 80);
      for (let w = 0; w < length; w += 1) {
        words.push(FILLER[Math.floor(random() * FILLER.length)]!);
      }
      words.push(topic);
    }

    // Every 211th page carries the user's own explicit decision marker.
    const prefix =
      i % 211 === 0 ? "^decision: I will keep the mornings free. " : "";
    const contentText = `${prefix}${words.join(" ")}.`;

    docs.push({
      date,
      title: `${topic} — ${date}`,
      contentText,
      mood: (i % 5) + 1,
      notebookId: i % 3 === 0 ? "nb_daily" : "nb_reflections",
      wordCount: countWords(contentText),
      updatedAt: `2014-01-01T00:00:${String(i % 60).padStart(2, "0")}.000Z`,
    });
  }

  return docs;
}

// Code-point hex keeps the core test free of Node and DOM typings.
function toHex(text: string): string {
  return Array.from(text)
    .map((char) => char.codePointAt(0)!.toString(16).padStart(6, "0"))
    .join("");
}

function fromHex(hex: string): string {
  const out: string[] = [];
  for (let i = 0; i < hex.length; i += 6) {
    out.push(String.fromCodePoint(Number.parseInt(hex.slice(i, i + 6), 16)));
  }
  return out.join("");
}

const KEY = "primary";
const OTHER_KEY = "second-account";

/** Cheap deterministic AEAD stand-in; the tag proves which key was used. */
const cipher: Cipher<string> = {
  async encryptText(plaintext, key) {
    return `${key}:${toHex(plaintext)}`;
  },
  async decryptText(ciphertext, key) {
    const at = ciphertext.indexOf(":");
    if (at < 0) throw new Error("corrupt");
    const tag = ciphertext.slice(0, at);
    if (tag !== key) throw new Error("wrong key");
    return fromHex(ciphertext.slice(at + 1));
  },
};

function memoryStore(initial: string | null = null): MemoryIndexStore & {
  readonly value: string | null;
  readonly writes: number;
} {
  let value = initial;
  let writes = 0;
  return {
    get value() {
      return value;
    },
    get writes() {
      return writes;
    },
    async read() {
      return value;
    },
    async write(next: string) {
      value = next;
      writes += 1;
    },
    async clear() {
      value = null;
    },
  };
}

function instrument(
  store: MemoryIndexStore,
  corpus: MemoryDocument[],
  key: string = KEY,
): MemoryInstrument<string> {
  return new MemoryInstrument({
    store,
    cipher,
    key,
    loadCorpus: async () => corpus,
  });
}

function p95(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]!;
}

describe("large-journal soak (3,000 entries)", () => {
  const corpus = buildCorpus();

  it("indexes the corpus and searches within budget", async () => {
    const store = memoryStore();
    const engine = instrument(store, corpus);

    const buildStart = performance.now();
    const index = await engine.ready();
    const buildMs = performance.now() - buildStart;

    expect(index.size).toBe(ENTRY_COUNT);
    expect(engine.rebuildReason).toBe("missing");

    const samples: number[] = [];
    for (let q = 0; q < 40; q += 1) {
      const term = TOPICS[q % TOPICS.length]!;
      const start = performance.now();
      const hits = await engine.search(term, { limit: 20 });
      samples.push(performance.now() - start);
      expect(hits.length).toBeGreaterThan(0);
      expect(verifyHits(hits, engine.documents)).toEqual([]);
    }

    console.log(
      `[soak] entries=${ENTRY_COUNT} build=${buildMs.toFixed(0)}ms p95=${p95(samples).toFixed(2)}ms`,
    );
    expect(p95(samples)).toBeLessThan(100);
    await engine.flush();
    expect(store.value).toBeTruthy();
    expect(store.value).not.toContain("lighthouse");
  });

  it("reopens without rebuilding and applies incremental edits quickly", async () => {
    const store = memoryStore();
    const first = instrument(store, corpus);
    await first.ready();
    await first.flush();

    const reopened = instrument(store, corpus);
    expect((await reopened.ready()).size).toBe(ENTRY_COUNT);
    expect(reopened.rebuildReason).toBe("clean");

    const samples: number[] = [];
    for (let i = 0; i < 60; i += 1) {
      const target = corpus[(i * 41) % corpus.length]!;
      const edited: MemoryDocument = {
        ...target,
        contentText: `${target.contentText} zephyr${i}`,
        updatedAt: `2026-12-11T00:00:${String(i % 60).padStart(2, "0")}.000Z`,
      };
      corpus[corpus.indexOf(target)] = edited;
      const start = performance.now();
      reopened.recordSave(edited);
      samples.push(performance.now() - start);
      expect((await reopened.search(`zephyr${i}`))[0]?.date).toBe(target.date);
    }

    console.log(`[soak] incremental-edit p95=${p95(samples).toFixed(2)}ms`);
    // This is a regression guard, not a microbenchmark: an incremental edit
    // must stay an order of magnitude below a full rebuild (hundreds of ms for
    // this corpus), which is what an accidental O(n) reindex would cost. The
    // ceiling is deliberately well above a single fast edit so shared-CI
    // scheduler jitter cannot fail an unrelated run (observed 10.3 ms on
    // GitHub's runner vs sub-millisecond locally).
    expect(p95(samples)).toBeLessThan(50);
  });

  it("keeps deletions deleted and additions searchable across a reload", async () => {
    const store = memoryStore();
    const live = [...corpus];
    const engine = instrument(store, live);
    await engine.ready();

    const deleted = new Set<string>();
    for (let i = 0; i < 25; i += 1) {
      const date = live[i * 97]!.date;
      deleted.add(date);
      engine.recordDelete(date);
      live.splice(
        live.findIndex((doc) => doc.date === date),
        1,
      );
    }

    const added: MemoryDocument = {
      date: isoDay(ENTRY_COUNT + 10),
      title: "Harbour at dusk",
      contentText: "The harbour returned at dusk with the lighthouse.",
      mood: 4,
      notebookId: "nb_daily",
      wordCount: 9,
      updatedAt: "2026-12-11T00:00:00.000Z",
    };
    live.push(added);
    engine.recordSave(added);
    await engine.flush();

    const reloaded = instrument(store, live);
    const index = await reloaded.ready();
    expect(reloaded.rebuildReason).toBe("clean");
    for (const date of deleted) {
      expect(index.has(date)).toBe(false);
    }
    expect((await reloaded.search("harbour")).map((hit) => hit.date)).toContain(
      added.date,
    );
    expect(
      (await reloaded.search("lighthouse")).map((hit) => hit.date),
    ).not.toContain([...deleted][0]);
  });

  it("rebuilds from the corpus after a corrupted blob", async () => {
    const store = memoryStore("{not-json");
    const engine = instrument(store, corpus);
    const index = await engine.ready();

    expect(engine.rebuildReason).toBe("corrupt");
    expect(index.size).toBe(corpus.length);
    expect((await engine.search("patience", { limit: 5 })).length).toBe(5);
  });

  it("a locked instrument cannot overwrite the next account's index", async () => {
    const store = memoryStore();
    const accountA = instrument(store, corpus, KEY);
    await accountA.ready();
    accountA.recordSave({
      date: isoDay(ENTRY_COUNT + 20),
      title: "A's page",
      contentText: "Account A private page.",
      wordCount: 4,
    });

    accountA.dispose(); // lock / account switch
    await accountA.flush();
    expect(store.writes).toBe(0);

    const accountB = instrument(store, corpus.slice(0, 50), OTHER_KEY);
    await accountB.ready();
    await accountB.flush();
    const writtenByB = store.value;

    // A's late flush must not replace B's blob.
    await accountA.flush();
    expect(store.value).toBe(writtenByB);

    const reloadedB = instrument(store, corpus.slice(0, 50), OTHER_KEY);
    await reloadedB.ready();
    expect(reloadedB.rebuildReason).toBe("clean");
    expect((await reloadedB.ready()).size).toBe(50);
  });

  it("the chunked background build yields and matches the direct build", async () => {
    let yields = 0;
    const chunked = await MemoryIndex.fromDocumentsChunked(corpus, {
      chunkSize: 200,
      yieldTo: async () => {
        yields += 1;
      },
    });
    expect(yields).toBe(Math.ceil(corpus.length / 200));

    const direct = MemoryIndex.fromDocuments(corpus);
    const corpusMap = new Map(corpus.map((doc) => [doc.date, doc]));
    for (const term of ["river", "work", "patience", "family"]) {
      const withDocs = chunked.search(term, corpusMap);
      const directDocs = direct.search(term, corpusMap);
      expect(JSON.stringify(withDocs)).toBe(JSON.stringify(directDocs));
    }
  });

  it("decisions and resurfacing stay verbatim at scale", async () => {
    const engine = instrument(memoryStore(), corpus);
    const decisions = await engine.decisions({ today: isoDay(ENTRY_COUNT) });
    expect(decisions.length).toBeGreaterThan(5);
    for (const decision of decisions) {
      const doc = engine.documents.get(decision.date)!;
      expect(doc.contentText).toContain("^decision");
      expect(decision.text.length).toBeGreaterThan(0);
      expect(decision.daysAgo).toBeGreaterThanOrEqual(0);
    }

    const sections = await engine.resurface({ today: isoDay(ENTRY_COUNT) });
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) {
      expect(section.hits.length).toBeGreaterThan(0);
      for (const hit of section.hits) {
        expect(verifyHits([hit], engine.documents)).toEqual([]);
      }
    }
  });
});
