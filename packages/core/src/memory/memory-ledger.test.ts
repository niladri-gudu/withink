import { describe, expect, it } from "vitest";

import type { Cipher } from "../crypto";
import { generateCorpus } from "./corpus";
import {
  daysBetween,
  decisionsForReview,
  listDecisions,
  parseDecisions,
} from "./decisions";
import { MemoryIndex } from "./memory-index";
import { onThisDay, resurface } from "./resurface";
import { decryptIndex, encryptIndex } from "./store";
import type { MemoryDocument } from "./types";
import { verifyEvolution, verifyThreads } from "./verify";

function doc(
  date: string,
  title: string,
  contentText: string,
): MemoryDocument {
  return {
    date,
    title,
    contentText,
    mood: 3,
    notebookId: "nb_daily",
    wordCount: contentText.trim().split(/\s+/).filter(Boolean).length,
  };
}

function corpusOf(docs: readonly MemoryDocument[]): Map<string, MemoryDocument> {
  return new Map(docs.map((entry) => [entry.date, entry]));
}

const LEDGER_DOCS: MemoryDocument[] = [
  doc(
    "2021-03-15",
    "River walk",
    "I walked by the river.\n^decision: I will stop taking the late shift.",
  ),
  doc("2022-03-15", "Again by the river", "The river was high again this year."),
  doc(
    "2023-03-15",
    "River and work",
    "The river project finally closed.\n^decision: Move the studio closer to the river.",
  ),
  doc("2024-06-01", "Unrelated", "Market day. Bought bread."),
];

describe("threads", () => {
  it("finds a term that recurs across years", () => {
    const index = MemoryIndex.fromDocuments(LEDGER_DOCS);
    const threads = index.threads(corpusOf(LEDGER_DOCS), { minDocuments: 3 });
    const river = threads.find((thread) => thread.term === "river");
    expect(river).toBeDefined();
    expect(river?.yearCount).toBeGreaterThanOrEqual(2);
    expect(river?.evidence.length).toBeGreaterThan(0);
    expect(verifyThreads(threads, corpusOf(LEDGER_DOCS))).toEqual([]);
  });

  it("does not treat a single-year term as a thread", () => {
    const docs = [
      doc("2024-01-01", "A", "lighthouse"),
      doc("2024-02-01", "B", "lighthouse"),
      doc("2024-03-01", "C", "lighthouse"),
    ];
    const index = MemoryIndex.fromDocuments(docs);
    expect(index.threads(corpusOf(docs), { minDocuments: 3 })).toEqual([]);
  });

  it("never surfaces date-form or numeric tokens as threads", () => {
    const index = MemoryIndex.fromDocuments(LEDGER_DOCS);
    for (const thread of index.threads(corpusOf(LEDGER_DOCS))) {
      expect(thread.term).not.toMatch(/^\d+$/);
      expect(["jan", "feb", "mar", "apr", "may", "jun"]).not.toContain(
        thread.term,
      );
    }
  });
});

describe("evolution", () => {
  it("returns every appearance in chronological order with verbatim excerpts", () => {
    const index = MemoryIndex.fromDocuments(LEDGER_DOCS);
    const corpus = corpusOf(LEDGER_DOCS);
    const points = index.evolution("river", corpus);
    expect(points.map((point) => point.date)).toEqual([
      "2021-03-15",
      "2022-03-15",
      "2023-03-15",
    ]);
    expect(verifyEvolution(points, corpus)).toEqual([]);
  });

  it("returns nothing for an unknown term", () => {
    const index = MemoryIndex.fromDocuments(LEDGER_DOCS);
    expect(index.evolution("volcano", corpusOf(LEDGER_DOCS))).toEqual([]);
  });
});

describe("decision ledger", () => {
  it("parses markers and keeps the user's own words", () => {
    const parsed = parseDecisions(LEDGER_DOCS[0]!);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.text).toBe("I will stop taking the late shift.");
  });

  it("lists decisions newest first with an honest age", () => {
    const index = MemoryIndex.fromDocuments(LEDGER_DOCS);
    const decisions = listDecisions(index, corpusOf(LEDGER_DOCS), {
      today: "2024-06-01",
    });
    expect(decisions.map((decision) => decision.date)).toEqual([
      "2023-03-15",
      "2021-03-15",
    ]);
    expect(decisions[0]?.daysAgo).toBe(daysBetween("2023-03-15", "2024-06-01"));
  });

  it("drops decisions whose entry was deleted", () => {
    const index = MemoryIndex.fromDocuments(LEDGER_DOCS);
    index.remove("2021-03-15");
    const decisions = listDecisions(index, corpusOf(LEDGER_DOCS), {
      today: "2024-06-01",
    });
    expect(decisions.map((decision) => decision.date)).not.toContain("2021-03-15");
  });

  it("only offers decisions old enough for review", () => {
    const index = MemoryIndex.fromDocuments(LEDGER_DOCS);
    const review = decisionsForReview(index, corpusOf(LEDGER_DOCS), {
      today: "2024-06-01",
      minDays: 365,
    });
    // Oldest first: the longest-unrevisited decision is the one worth showing.
    expect(review.map((decision) => decision.date)).toEqual([
      "2021-03-15",
      "2023-03-15",
    ]);
  });
});

describe("resurfacing", () => {
  it("finds earlier entries on the same calendar day", () => {
    const index = MemoryIndex.fromDocuments(LEDGER_DOCS);
    const hits = onThisDay(index, corpusOf(LEDGER_DOCS), { today: "2024-03-15" });
    expect(hits.map((hit) => hit.date)).toEqual([
      "2023-03-15",
      "2022-03-15",
      "2021-03-15",
    ]);
  });

  it("never includes today's own entry", () => {
    const index = MemoryIndex.fromDocuments(LEDGER_DOCS);
    const hits = onThisDay(index, corpusOf(LEDGER_DOCS), { today: "2023-03-15" });
    expect(hits.map((hit) => hit.date)).not.toContain("2023-03-15");
  });

  it("omits empty sections instead of rendering placeholders", () => {
    const empty: MemoryDocument[] = [];
    const index = MemoryIndex.fromDocuments(empty);
    expect(resurface(index, corpusOf(empty), { today: "2024-03-15" })).toEqual([]);
  });
});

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

/** A deterministic stand-in for AES-GCM; the real cipher is tested elsewhere. */
const memoryCipher: Cipher<string> = {
  async encryptText(plaintext, key) {
    if (key !== "unlocked") throw new Error("diary is locked");
    return `testiv:${toCodePointHex(plaintext)}`;
  },
  async decryptText(ciphertext, key) {
    if (key !== "unlocked") throw new Error("wrong key");
    const [iv, body] = ciphertext.split(":");
    if (iv !== "testiv" || !body) throw new Error("corrupt index");
    return fromCodePointHex(body);
  },
};

describe("encrypted index storage", () => {
  it("roundtrips an index and never stores plaintext tokens", async () => {
    const corpus = corpusOf(LEDGER_DOCS);
    const index = MemoryIndex.fromDocuments(LEDGER_DOCS);
    const stored = await encryptIndex(index, "unlocked", memoryCipher);

    expect(stored.ciphertext).not.toContain("river");
    expect(stored.indexVersion).toBe(1);

    const restored = await decryptIndex(stored, "unlocked", memoryCipher);
    expect(JSON.stringify(restored.search("river", corpus))).toBe(
      JSON.stringify(index.search("river", corpus)),
    );
  });

  it("fails closed when the key is wrong", async () => {
    const stored = await encryptIndex(
      MemoryIndex.fromDocuments(LEDGER_DOCS),
      "unlocked",
      memoryCipher,
    );
    await expect(decryptIndex(stored, "locked", memoryCipher)).rejects.toThrow();
  });

  it("fails closed on a corrupt blob", async () => {
    await expect(
      decryptIndex(
        { format: 1, indexVersion: 1, ciphertext: "garbage" },
        "unlocked",
        memoryCipher,
      ),
    ).rejects.toThrow();
  });

  it("does not resurrect a deleted entry after a storage roundtrip", async () => {
    const corpus = corpusOf(LEDGER_DOCS);
    const index = MemoryIndex.fromDocuments(LEDGER_DOCS);
    index.remove("2021-03-15");
    corpus.delete("2021-03-15");

    const restored = await decryptIndex(
      await encryptIndex(index, "unlocked", memoryCipher),
      "unlocked",
      memoryCipher,
    );
    expect(restored.has("2021-03-15")).toBe(false);
    expect(restored.search("river", corpus).map((hit) => hit.date)).not.toContain(
      "2021-03-15",
    );
  });
});

describe("scale sanity (deterministic corpus)", () => {
  it("indexes a multi-year corpus and keeps evidence verbatim", () => {
    const docs = generateCorpus({ seed: 7, count: 400, averageWords: 120 });
    const index = MemoryIndex.fromDocuments(docs);
    const corpus = corpusOf(docs);
    expect(index.size).toBe(docs.length);
    const hits = index.search("river", corpus);
    expect(hits.length).toBeGreaterThan(0);
    expect(verifyEvolution(index.evolution("river", corpus, { limit: 50 }), corpus)).toEqual([]);
  });
});
