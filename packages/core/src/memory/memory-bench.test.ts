import { describe, expect, it } from "vitest";

import type { Cipher } from "../crypto";
import { bytesToHex, hexToBytes } from "../encoding";
import {
  rankLocalTimeline,
  type CachedEntryMetadata,
} from "../timeline";
import { generateCorpus, generateQueries } from "./corpus";
import { MemoryIndex } from "./memory-index";
import { decryptIndex, encryptIndex } from "./store";
import { tokenize } from "./tokenize";
import type { MemoryCorpus, MemoryDocument } from "./types";
import { verifyHits } from "./verify";

/**
 * Reproducible benchmark for the Memory Instrument at the scale the product
 * is designed for: 5,000 entries across six years.
 *
 * The assertions are intentionally loose (they guard against catastrophic
 * regressions); the measured numbers are printed so they can be published
 * honestly. Run `pnpm --filter @withink/core test` to see the table in the
 * test output.
 */

const ENTRY_COUNT = 5000;
const QUERY_COUNT = 200;

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[index] ?? 0;
}

function corpusOf(docs: readonly MemoryDocument[]): MemoryCorpus {
  return new Map(docs.map((doc) => [doc.date, doc]));
}

/** Token sets, built once, so ground truth does not rescan full text per query. */
function buildTruthIndex(docs: readonly MemoryDocument[]): {
  query(search: string): Map<string, true>;
} {
  const sets = docs.map((doc) => ({
    date: doc.date,
    tokens: new Set(tokenize(`${doc.title}\n${doc.contentText}`)),
  }));
  return {
    query(search: string) {
      const tokens = [...new Set(tokenize(search))];
      const matching = new Map<string, true>();
      if (tokens.length === 0) return matching;
      for (const entry of sets) {
        if (tokens.every((token) => entry.tokens.has(token))) {
          matching.set(entry.date, true);
        }
      }
      return matching;
    },
  };
}

/** Real AES-GCM through WebCrypto, same wire shape as the app. */
async function createCipher(): Promise<{
  cipher: Cipher<CryptoKey>;
  key: CryptoKey;
}> {
  const raw = new Uint8Array(32);
  globalThis.crypto.getRandomValues(raw);
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    raw,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  return {
    key,
    cipher: {
      async encryptText(plaintext) {
        const iv = new Uint8Array(12);
        globalThis.crypto.getRandomValues(iv);
        const ciphertext = await globalThis.crypto.subtle.encrypt(
          { name: "AES-GCM", iv },
          key,
          encoder.encode(plaintext),
        );
        return `${bytesToHex(iv)}:${bytesToHex(new Uint8Array(ciphertext))}`;
      },
      async decryptText(ciphertext) {
        const [ivHex, bodyHex] = ciphertext.split(":");
        const plaintext = await globalThis.crypto.subtle.decrypt(
          { name: "AES-GCM", iv: hexToBytes(ivHex ?? "") as unknown as BufferSource },
          key,
          hexToBytes(bodyHex ?? "") as unknown as BufferSource,
        );
        return decoder.decode(plaintext);
      },
    },
  };
}

describe("Memory Instrument benchmark", () => {
  it(`measures ${ENTRY_COUNT} entries across ${QUERY_COUNT} queries`, async () => {
    const docs = generateCorpus({ count: ENTRY_COUNT, averageWords: 240 });
    const corpus = corpusOf(docs);
    const queries = generateQueries(docs, QUERY_COUNT);
    const truthIndex = buildTruthIndex(docs);

    const buildStart = performance.now();
    const index = MemoryIndex.fromDocuments(docs);
    const buildMs = performance.now() - buildStart;
    expect(index.size).toBe(docs.length);

    const latencies: number[] = [];
    let recallSum = 0;
    let precisionSum = 0;
    let queried = 0;

    for (const query of queries) {
      const start = performance.now();
      const hits = index.search(query, corpus, { limit: 10 });
      latencies.push(performance.now() - start);

      const truth = truthIndex.query(query);
      if (truth.size === 0) continue;
      queried += 1;
      const returned = hits.map((hit) => hit.date);
      const relevant = returned.filter((date) => truth.has(date)).length;
      recallSum += relevant / Math.min(10, truth.size);
      precisionSum += returned.length === 0 ? 0 : relevant / returned.length;
    }

    const sorted = [...latencies].sort((a, b) => a - b);
    const p50 = percentile(sorted, 0.5);
    const p95 = percentile(sorted, 0.95);

    // Before/after: the linear ranker this index replaces.
    const legacyEntries: CachedEntryMetadata[] = docs.map((doc) => ({
      date: doc.date,
      title: doc.title,
      snippet: doc.contentText.slice(0, 240),
      contentText: doc.contentText,
      wordCount: doc.wordCount ?? 0,
      mood: doc.mood ?? null,
      updatedAt: `${doc.date}T12:00:00.000Z`,
      v: 3,
    }));
    // The linear ranker is ~1.6 s/query at this size, so a 20-query sample is
    // enough to characterise it without making the suite take minutes.
    const legacyQueries = queries.slice(0, 20);
    const legacyLatencies = legacyQueries.map((query) => {
      const start = performance.now();
      rankLocalTimeline(legacyEntries, query);
      return performance.now() - start;
    });
    legacyLatencies.sort((a, b) => a - b);

    // Incremental update: edit one existing entry, repeatedly.
    const incremental: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      const base = docs[i % docs.length]!;
      const start = performance.now();
      index.upsert({
        ...base,
        contentText: `${base.contentText} revised note ${i}`,
        wordCount: (base.wordCount ?? 0) + 3,
      });
      incremental.push(performance.now() - start);
    }
    incremental.sort((a, b) => a - b);

    const { cipher, key } = await createCipher();
    const serializeStart = performance.now();
    const stored = await encryptIndex(index, key, cipher);
    const encryptMs = performance.now() - serializeStart;
    const decryptStart = performance.now();
    const restored = await decryptIndex(stored, key, cipher);
    const decryptMs = performance.now() - decryptStart;
    // Split the load cost so the published number names its bottleneck.
    const aeadStart = performance.now();
    const plaintext = await cipher.decryptText(stored.ciphertext, key);
    const aeadMs = performance.now() - aeadStart;
    const parseStart = performance.now();
    JSON.parse(plaintext);
    const parseMs = performance.now() - parseStart;

    const firstQuery = queries.find(
      (query) => truthIndex.query(query).size > 0,
    );
    // The inverted index is built lazily; measure the first (cold) query too.
    const coldStart = performance.now();
    const firstHits = firstQuery
      ? restored.search(firstQuery, corpus, { limit: 10 })
      : [];
    const coldQueryMs = performance.now() - coldStart;
    const invariants = verifyHits(firstHits, corpus);

    const report = {
      entries: index.size,
      queries: latencies.length,
      buildMs: Number(buildMs.toFixed(1)),
      queryP50Ms: Number(p50.toFixed(2)),
      queryP95Ms: Number(p95.toFixed(2)),
      queryMaxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
      legacyLinearP50Ms: Number(
        (legacyLatencies[Math.floor(legacyLatencies.length / 2)] ?? 0).toFixed(2),
      ),
      legacyLinearP95Ms: Number(
        percentile(legacyLatencies, 0.95).toFixed(2),
      ),
      legacyLinearSampleQueries: legacyQueries.length,
      incrementalP50Ms: Number(
        (incremental[Math.floor(incremental.length / 2)] ?? 0).toFixed(3),
      ),
      incrementalP95Ms: Number(percentile(incremental, 0.95).toFixed(3)),
      serializeBytes: stored.ciphertext.length,
      encryptMs: Number(encryptMs.toFixed(1)),
      decryptMs: Number(decryptMs.toFixed(1)),
      aeadDecryptMs: Number(aeadMs.toFixed(1)),
      jsonParseMs: Number(parseMs.toFixed(1)),
      deferredRebuildAndFirstQueryMs: Number(coldQueryMs.toFixed(1)),
      recallAt10: queried === 0 ? 0 : Number((recallSum / queried).toFixed(4)),
      precisionAt10: queried === 0 ? 0 : Number((precisionSum / queried).toFixed(4)),
    };

    console.log("\n[memory-bench]", JSON.stringify(report, null, 2), "\n");

    // Correctness and catastrophic-regression guards only. The published
    // targets are reported above; a hard timing assertion here would be a
    // flaky test, not a guarantee.
    expect(report.recallAt10).toBeGreaterThanOrEqual(0.95);
    expect(report.queryP95Ms).toBeLessThan(500);
    expect(report.buildMs).toBeLessThan(15_000);
    expect(invariants).toEqual([]);
  }, 600_000);
});
