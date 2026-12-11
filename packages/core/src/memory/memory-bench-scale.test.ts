import { describe, expect, it } from "vitest";

import { generateCorpus, generateQueries } from "./corpus";
import { MemoryIndex } from "./memory-index";
import type { MemoryCorpus, MemoryDocument } from "./types";

/**
 * Scale check beyond the product's main benchmark: 10k and 25k entries.
 *
 * The 5k benchmark is the published baseline. This one exists to show the
 * ranking stays sub-100 ms when the archive is many years old. It prints its
 * numbers so they can be reported; the assertion is only a catastrophic-
 * regression guard (a hard timing assert would be flaky on shared CI).
 */

function corpusOf(docs: readonly MemoryDocument[]): MemoryCorpus {
  return new Map(docs.map((doc) => [doc.date, doc]));
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const at = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[at] ?? 0;
}

describe("Memory Instrument at scale", () => {
  for (const count of [10_000, 25_000]) {
    it(
      `${count} entries`,
      () => {
        const docs = generateCorpus({ count, averageWords: 240 });
        const corpus = corpusOf(docs);

        const buildStart = performance.now();
        const index = MemoryIndex.fromDocuments(docs);
        const buildMs = performance.now() - buildStart;
        expect(index.size).toBe(count);

        const queries = generateQueries(docs, 50);
        const latencies = queries.map((query) => {
          const start = performance.now();
          index.search(query, corpus, { limit: 10 });
          return performance.now() - start;
        });
        latencies.sort((a, b) => a - b);
        const p50 = percentile(latencies, 0.5);
        const p95 = percentile(latencies, 0.95);

        console.log(
          `[memory-scale] entries=${count} buildMs=${buildMs.toFixed(0)} p50Ms=${p50.toFixed(2)} p95Ms=${p95.toFixed(2)} maxMs=${(latencies[latencies.length - 1] ?? 0).toFixed(2)}`,
        );

        expect(p95).toBeLessThan(250);
      },
      600_000,
    );
  }
});
