import { describe, expect, it } from "vitest";

import { MemoryIndex, MEMORY_INDEX_VERSION } from "./memory-index";
import type { MemoryDocument } from "./types";
import { MemoryIndexVersionError } from "./types";
import { assertEvidenceSupported, verifyHits } from "./verify";

function doc(
  date: string,
  title: string,
  contentText: string,
  extra: Partial<MemoryDocument> = {},
): MemoryDocument {
  return {
    date,
    title,
    contentText,
    mood: 3,
    notebookId: "nb_daily",
    wordCount: contentText.trim().split(/\s+/).filter(Boolean).length,
    ...extra,
  };
}

function corpusOf(docs: readonly MemoryDocument[]): Map<string, MemoryDocument> {
  return new Map(docs.map((entry) => [entry.date, entry]));
}

const DOCS: MemoryDocument[] = [
  doc("2021-03-15", "River walk", "I walked by the river and thought about patience.", {
    mood: 4,
    notebookId: "nb_reflections",
  }),
  doc("2022-07-04", "Work and the river", "The river question came back at work.", {
    mood: 2,
    notebookId: "nb_daily",
  }),
  doc("2023-11-20", "Quiet day", "Nothing happened. I listened to music.", {
    mood: 4,
    notebookId: "nb_daily",
  }),
  doc("2024-01-02", "Patience again", "Patience with the river project and myself.", {
    mood: 5,
    notebookId: "nb_reflections",
  }),
];

describe("MemoryIndex search", () => {
  it("finds entries by body term", () => {
    const index = MemoryIndex.fromDocuments(DOCS);
    // Title matches outrank body-only matches, then shorter entries win.
    const hits = index.search("river", corpusOf(DOCS));
    expect(hits.map((hit) => hit.date)).toEqual([
      "2022-07-04",
      "2021-03-15",
      "2024-01-02",
    ]);
  });

  it("is conjunctive: every query token must appear", () => {
    const index = MemoryIndex.fromDocuments(DOCS);
    const hits = index.search("river patience", corpusOf(DOCS));
    expect(hits.map((hit) => hit.date)).toEqual(["2024-01-02", "2021-03-15"]);
  });

  it("ranks a title match above a body-only match", () => {
    const docs = [
      doc("2024-01-01", "Ordinary day", "we mentioned lighthouse once"),
      doc("2024-01-02", "Lighthouse", "nothing else of note"),
    ];
    const index = MemoryIndex.fromDocuments(docs);
    const hits = index.search("lighthouse", corpusOf(docs));
    expect(hits[0]?.date).toBe("2024-01-02");
    expect(hits[0]?.evidence[0]?.kind).toBe("title");
  });

  it("matches date forms through the same index", () => {
    const index = MemoryIndex.fromDocuments(DOCS);
    const hits = index.search("2022", corpusOf(DOCS));
    expect(hits.map((hit) => hit.date)).toContain("2022-07-04");
  });

  it("returns nothing for a term that is absent", () => {
    const index = MemoryIndex.fromDocuments(DOCS);
    expect(index.search("volcano", corpusOf(DOCS))).toEqual([]);
  });

  it("composes structured filters", () => {
    const index = MemoryIndex.fromDocuments(DOCS);
    const corpus = corpusOf(DOCS);

    expect(
      index.search("river", corpus, { filters: { mood: 2 } }).map((h) => h.date),
    ).toEqual(["2022-07-04"]);

    expect(
      index
        .search("river", corpus, { filters: { notebookId: "nb_reflections" } })
        .map((h) => h.date),
    ).toEqual(["2021-03-15", "2024-01-02"]);

    expect(
      index
        .search("river", corpus, {
          filters: { dateFrom: "2022-01-01", dateTo: "2023-12-31" },
        })
        .map((h) => h.date),
    ).toEqual(["2022-07-04"]);

    expect(
      index
        .search("river", corpus, { filters: { minWords: 8 } })
        .every((hit) => (corpus.get(hit.date)?.wordCount ?? 0) >= 8),
    ).toBe(true);
  });

  it("never emits a hit the corpus cannot evidence", () => {
    const index = MemoryIndex.fromDocuments(DOCS);
    const partial = new Map([[DOCS[0]!.date, DOCS[0]!]]);
    const hits = index.search("river", partial);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.date).toBe(DOCS[0]!.date);
  });
});

describe("MemoryIndex updates", () => {
  it("upserts new and edited entries incrementally", () => {
    const index = MemoryIndex.fromDocuments(DOCS);
    const corpus = corpusOf(DOCS);

    const created = doc("2025-02-02", "New entry", "A brand new harbour appeared.");
    index.upsert(created);
    corpus.set(created.date, created);
    expect(index.size).toBe(DOCS.length + 1);
    expect(index.search("harbour", corpus)[0]?.date).toBe("2025-02-02");

    // Edit the same date: the old token must stop matching.
    const edited = doc("2025-02-02", "New entry", "The harbour was a mistake.");
    index.upsert(edited);
    corpus.set(edited.date, edited);
    expect(index.size).toBe(DOCS.length + 1);
    expect(index.search("appeared", corpus)).toEqual([]);
    expect(index.search("mistake", corpus)[0]?.date).toBe("2025-02-02");
  });

  it("removes deleted entries from every retrieval path", () => {
    const index = MemoryIndex.fromDocuments(DOCS);
    const corpus = corpusOf(DOCS);
    expect(index.remove("2021-03-15")).toBe(true);
    expect(index.remove("2021-03-15")).toBe(false);

    corpus.delete("2021-03-15");
    expect(index.has("2021-03-15")).toBe(false);
    expect(index.search("river", corpus).map((hit) => hit.date)).not.toContain(
      "2021-03-15",
    );

    for (const thread of index.threads(corpus)) {
      expect(thread.evidence.map((e) => e.date)).not.toContain("2021-03-15");
    }
    for (const point of index.evolution("river", corpus)) {
      expect(point.date).not.toBe("2021-03-15");
    }
  });
});

describe("MemoryIndex determinism and storage shape", () => {
  it("produces identical rankings from an independent build", () => {
    const a = MemoryIndex.fromDocuments(DOCS);
    const b = MemoryIndex.fromDocuments([...DOCS].reverse());
    expect(JSON.stringify(a.search("river", corpusOf(DOCS)))).toBe(
      JSON.stringify(b.search("river", corpusOf(DOCS))),
    );
  });

  it("produces identical rankings after a serialize/deserialize roundtrip", () => {
    const original = MemoryIndex.fromDocuments(DOCS);
    const restored = MemoryIndex.fromJSON(original.toJSON());
    const corpus = corpusOf(DOCS);
    expect(JSON.stringify(restored.search("river", corpus))).toBe(
      JSON.stringify(original.search("river", corpus)),
    );
    expect(restored.dates).toEqual(original.dates);
  });

  it("stores tokens but never the entry's text or title", () => {
    const secret = doc(
      "2026-01-01",
      "The Unwritten Hour",
      "A confidential gardenia phrase appears only in the entry body.",
    );
    const serialized = JSON.stringify(MemoryIndex.fromDocuments([secret]).toJSON());
    expect(serialized).not.toContain("confidential gardenia phrase");
    expect(serialized).not.toContain("The Unwritten Hour");
    expect(serialized).not.toContain("contentText");
    // It is an index, not an empty shell: the tokens are there.
    expect(serialized).toContain("gardenia");
  });

  it("rejects a stored index from another version", () => {
    expect(() =>
      MemoryIndex.fromJSON({
        v: MEMORY_INDEX_VERSION + 1,
        docs: [],
        dateTokens: [],
      }),
    ).toThrow(MemoryIndexVersionError);
  });
});

describe("chunked build (background warm-up)", () => {
  it("yields between chunks and produces the same index as the sync build", async () => {
    const docs: MemoryDocument[] = [];
    const start = Date.UTC(2020, 0, 1);
    for (let i = 0; i < 1_000; i += 1) {
      const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
      docs.push(doc(date, `Entry ${i}`, `river patience entry number ${i}`));
    }

    let yields = 0;
    const chunked = await MemoryIndex.fromDocumentsChunked(docs, {
      chunkSize: 100,
      yieldTo: async () => {
        yields += 1;
      },
    });

    expect(chunked.size).toBe(1_000);
    expect(yields).toBe(10);
    expect(chunked.search("river patience", new Map(docs.map((d) => [d.date, d])))).toEqual(
      MemoryIndex.fromDocuments(docs).search(
        "river patience",
        new Map(docs.map((d) => [d.date, d])),
      ),
    );
  });
});

describe("Memory evidence invariant", () => {
  it("every search hit is backed by a verbatim excerpt", () => {
    const index = MemoryIndex.fromDocuments(DOCS);
    const corpus = corpusOf(DOCS);
    const violations = verifyHits(index.search("river", corpus), corpus);
    expect(violations).toEqual([]);
    assertEvidenceSupported(violations);
  });

  it("detects a fabricated excerpt", () => {
    const corpus = corpusOf(DOCS);
    const violations = verifyHits(
      [
        {
          id: "search:2021-03-15",
          kind: "search",
          date: "2021-03-15",
          title: "River walk",
          score: 1,
          evidence: [
            {
              date: "2021-03-15",
              excerpt: "a sentence the user never wrote",
              kind: "body",
              anchor: 0,
            },
          ],
        },
      ],
      corpus,
    );
    expect(violations.length).toBeGreaterThan(0);
  });

  it("detects evidence pointing at a deleted entry", () => {
    const index = MemoryIndex.fromDocuments(DOCS);
    const corpus = corpusOf(DOCS);
    const hits = index.search("river", corpus);
    const deleted = corpusOf(DOCS.filter((doc) => doc.date !== "2021-03-15"));
    expect(verifyHits(hits, deleted).length).toBeGreaterThan(0);
  });
});
