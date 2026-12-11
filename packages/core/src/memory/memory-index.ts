import { countWords } from "../text";
import { createMatchSnippet } from "../timeline";

import { dateTerms, termCounts, tokenize } from "./tokenize";
import type {
  MemoryCorpus,
  MemoryDocument,
  MemoryEvidence,
  MemoryEvolutionPoint,
  MemoryFilters,
  MemoryHit,
  MemoryHitKind,
  MemoryThread,
} from "./types";
import { MemoryIndexVersionError } from "./types";

/**
 * A deterministic, dependency-free inverted index over the decrypted journal.
 *
 * Properties that matter more than speed:
 *
 * - **No plaintext content is stored.** Only tokens (words) and non-secret
 *   metadata (date, mood, notebook, counts). Titles and body text never enter
 *   the serialized form; evidence is produced from the caller's decrypted
 *   corpus at render time.
 * - **Deterministic.** Documents are assigned ids in date order and every
 *   list is sorted, so the same corpus yields the same ranking on any device.
 * - **Incremental.** Upserting one entry touches only that entry's postings.
 * - **Rebuildable.** The index is derived data; deleting it never affects the
 *   journal, and `fromDocuments` reconstructs it from scratch.
 */

const BM25_K1 = 1.2;
const BM25_B = 0.75;
/** Title terms count more than body terms for the same query token. */
const TITLE_WEIGHT = 2.5;
/** A date-form token ("july", "2026") is a weak but real match. */
const DATE_WEIGHT = 1.5;
const DEFAULT_LIMIT = 24;
const MAX_QUERY_TOKENS = 12;
const SNIPPET_LENGTH = 240;

/** Current on-disk index format. Bump only with a documented migration. */
export const MEMORY_INDEX_VERSION = 1;

/** `[term, body tf, title tf]` — kept as the parsed tuple to avoid copies. */
export type IndexedTerm = readonly [string, number, number];

interface IndexedDoc {
  id: number;
  date: string;
  mood: number | null;
  notebookId: string | null;
  wordCount: number;
  /** Number of indexed tokens (title + body + date forms). */
  length: number;
  /** Unique terms, sorted for deterministic serialization. */
  terms: readonly IndexedTerm[];
}

interface PostingList {
  /** Ascending document ids. */
  docIds: number[];
  /** tf, parallel to `docIds`. */
  tfs: number[];
  /** Title tf, parallel to `docIds`. */
  titleTfs: number[];
}

export interface SerializedMemoryDoc {
  date: string;
  mood: number | null;
  notebookId: string | null;
  wordCount: number;
  length: number;
  /** `[term, tf, titleTf]` triples. */
  terms: ReadonlyArray<IndexedTerm>;
}

export interface SerializedMemoryIndex {
  v: number;
  docs: SerializedMemoryDoc[];
  /** Tokens introduced by date forms, so load never re-formats 5k dates. */
  dateTokens: string[];
  /**
   * Fingerprint of the corpus this index was built from. A load accepts the
   * blob only when this still matches the current corpus, so a same-date edit
   * made elsewhere (another tab, a crash before flush) is detected and rebuilt
   * instead of surfacing stale evidence. Optional: older blobs rebuild once.
   */
  sourceFingerprint?: string;
}

function yearOf(date: string): number | null {
  const year = Number(date.slice(0, 4));
  return Number.isFinite(year) && year > 0 ? year : null;
}

/** Binary search in a sorted posting list; the lists are sorted by doc id. */
function positionOf(list: PostingList, id: number): number {
  let low = 0;
  let high = list.docIds.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const value = list.docIds[mid]!;
    if (value === id) return mid;
    if (value < id) low = mid + 1;
    else high = mid - 1;
  }
  return -1;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** First case-insensitive occurrence of any token, or -1. */
function findAnchor(text: string, tokens: readonly string[]): number {
  if (!text) return -1;
  const lowered = text.toLowerCase();
  let best = -1;
  for (const token of tokens) {
    const at = lowered.indexOf(token);
    if (at === -1) continue;
    if (best === -1 || at < best) best = at;
  }
  return best;
}

/** True when the excerpt is a real slice of the entry (never generated). */
export function isVerbatimExcerpt(text: string, excerpt: string): boolean {
  if (!excerpt) return false;
  const stripEllipsis = excerpt.replace(/^…|…$/g, "");
  if (!stripEllipsis) return false;
  return text.replace(/\s+/g, " ").includes(stripEllipsis);
}

export class MemoryIndex {
  private readonly docsById = new Map<number, IndexedDoc>();
  private readonly idByDate = new Map<string, number>();
  private readonly postings = new Map<string, PostingList>();
  /** Tokens that exist only because of a date form. */
  private readonly dateTokens = new Set<string>();
  private nextId = 0;
  private totalLength = 0;
  /**
   * A freshly built index has postings ready; a deserialized one defers the
   * inverted-index construction until the first query. Unlock therefore pays
   * only for AEAD + JSON.parse, and the (larger) rebuild happens when the
   * user actually reaches the memory surface.
   */
  private postingsReady = true;
  /** Corpus version this index was built from (see `store.ts`). */
  private fingerprint: string | null = null;

  get sourceFingerprint(): string | null {
    return this.fingerprint;
  }

  set sourceFingerprint(value: string | null) {
    this.fingerprint = value;
  }

  private ensurePostings(): void {
    if (this.postingsReady) return;
    const records = [...this.docsById.values()].sort((a, b) => a.id - b.id);
    for (const record of records) {
      for (const [term, tf, titleTf] of record.terms) {
        this.addPosting(term, record.id, tf, titleTf);
      }
    }
    this.postingsReady = true;
  }

  /** Builds an index from a corpus. Later duplicates of a date win. */
  static fromDocuments(documents: Iterable<MemoryDocument>): MemoryIndex {
    const index = new MemoryIndex();
    const sorted = [...documents].sort((a, b) => a.date.localeCompare(b.date));
    for (const doc of sorted) index.upsert(doc);
    return index;
  }

  /**
   * Builds the same index without monopolising the event loop: every
   * `chunkSize` documents it yields a macrotask so the renderer can paint and
   * keystrokes are never stuck behind a multi-second build. Used for the
   * post-unlock warm-up and for large corpora; the synchronous builder remains
   * for small ones and for benchmarks.
   */
  static async fromDocumentsChunked(
    documents: Iterable<MemoryDocument>,
    options: { chunkSize?: number; yieldTo?: () => Promise<void> } = {},
  ): Promise<MemoryIndex> {
    const index = new MemoryIndex();
    const sorted = [...documents].sort((a, b) => a.date.localeCompare(b.date));
    const chunkSize = Math.max(1, options.chunkSize ?? 150);
    const yieldTo =
      options.yieldTo ??
      (() =>
        new Promise<void>((resolve) => {
          const timer = (
            globalThis as {
              setTimeout?: (fn: () => void, ms?: number) => unknown;
            }
          ).setTimeout;
          if (timer) timer(resolve, 0);
          else resolve();
        }));

    let sinceYield = 0;
    for (const doc of sorted) {
      index.upsert(doc);
      sinceYield += 1;
      if (sinceYield >= chunkSize) {
        sinceYield = 0;
        await yieldTo();
      }
    }
    return index;
  }

  get size(): number {
    return this.docsById.size;
  }

  get dates(): string[] {
    return [...this.idByDate.keys()].sort((a, b) => a.localeCompare(b));
  }

  has(date: string): boolean {
    return this.idByDate.has(date);
  }

  /** Inserts or replaces one entry. O(tokens + postings for its terms). */
  upsert(doc: MemoryDocument): void {
    this.ensurePostings();
    const existing = this.idByDate.get(doc.date);
    if (existing !== undefined) this.removeById(existing);

    const bodyTokens = tokenize(doc.contentText);
    const titleTokens = tokenize(doc.title);
    const dateTokens = dateTerms(doc.date);

    const bodyCounts = termCounts(bodyTokens);
    const titleCounts = termCounts(titleTokens);
    const dateCounts = termCounts(dateTokens);

    const combined = new Map<string, { tf: number; titleTf: number }>();
    for (const [term, tf] of bodyCounts) {
      combined.set(term, { tf, titleTf: titleCounts.get(term) ?? 0 });
    }
    for (const [term, tf] of titleCounts) {
      const current = combined.get(term);
      if (current) current.titleTf = tf;
      else combined.set(term, { tf: 0, titleTf: tf });
    }
    for (const [term, tf] of dateCounts) {
      const current = combined.get(term);
      if (current) current.tf += tf;
      else combined.set(term, { tf, titleTf: 0 });
      this.dateTokens.add(term);
    }

    const terms: IndexedTerm[] = [...combined.keys()]
      .sort()
      .map((term) => {
        const entry = combined.get(term)!;
        return [term, entry.tf, entry.titleTf] as const;
      });

    const id = this.nextId++;
    const wordCount =
      doc.wordCount ??
      (bodyTokens.length > 0 ? countWords(doc.contentText) : 0);

    const record: IndexedDoc = {
      id,
      date: doc.date,
      mood: doc.mood ?? null,
      notebookId: doc.notebookId ?? null,
      wordCount,
      length: terms.reduce((sum, [, tf]) => sum + tf, 0),
      terms,
    };

    this.docsById.set(id, record);
    this.idByDate.set(doc.date, id);
    this.totalLength += record.length;

    for (const [term, tf, titleTf] of terms) {
      this.addPosting(term, id, tf, titleTf);
    }
  }

  /** Removes an entry; returns whether it existed. */
  remove(date: string): boolean {
    this.ensurePostings();
    const id = this.idByDate.get(date);
    if (id === undefined) return false;
    this.removeById(id);
    this.idByDate.delete(date);
    return true;
  }

  private removeById(id: number): void {
    const record = this.docsById.get(id);
    if (!record) return;
    this.totalLength -= record.length;
    for (const [term] of record.terms) {
      const list = this.postings.get(term);
      if (!list) continue;
      const at = list.docIds.indexOf(id);
      if (at === -1) continue;
      list.docIds.splice(at, 1);
      list.tfs.splice(at, 1);
      list.titleTfs.splice(at, 1);
      if (list.docIds.length === 0) this.postings.delete(term);
    }
    this.docsById.delete(id);
  }

  private addPosting(
    term: string,
    id: number,
    tf: number,
    titleTf: number,
  ): void {
    let list = this.postings.get(term);
    if (!list) {
      list = { docIds: [], tfs: [], titleTfs: [] };
      this.postings.set(term, list);
    }
    // Ids are assigned in increasing order, so the common path is an append.
    const last = list.docIds[list.docIds.length - 1];
    if (last === undefined || last < id) {
      list.docIds.push(id);
      list.tfs.push(tf);
      list.titleTfs.push(titleTf);
      return;
    }
    // Otherwise keep doc ids ascending so scoring order is stable.
    let low = 0;
    let high = list.docIds.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (list.docIds[mid]! < id) low = mid + 1;
      else high = mid;
    }
    list.docIds.splice(low, 0, id);
    list.tfs.splice(low, 0, tf);
    list.titleTfs.splice(low, 0, titleTf);
  }

  private averageLength(): number {
    return this.docsById.size === 0 ? 0 : this.totalLength / this.docsById.size;
  }

  private idf(df: number): number {
    const n = this.docsById.size;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }

  /**
   * Relevance-ranked search. Every query token must occur in the entry
   * (conjunctive), matching the existing palette contract. Hits whose entry is
   * absent from `corpus` are dropped rather than rendered without evidence.
   */
  search(
    query: string,
    corpus: MemoryCorpus,
    options: { filters?: MemoryFilters; limit?: number } = {},
  ): MemoryHit[] {
    const tokens = [...new Set(tokenize(query))].slice(0, MAX_QUERY_TOKENS);
    if (tokens.length === 0) return [];
    this.ensurePostings();

    const lists: PostingList[] = [];
    for (const token of tokens) {
      const list = this.postings.get(token);
      if (!list) return [];
      lists.push(list);
    }

    // Intersect on the smallest posting list.
    const smallest = lists.reduce((a, b) =>
      a.docIds.length <= b.docIds.length ? a : b,
    );
    const avgdl = this.averageLength();

    const scores = new Map<number, number>();
    for (const id of smallest.docIds) {
      if (!lists.every((list) => positionOf(list, id) !== -1)) continue;
      const record = this.docsById.get(id);
      if (!record) continue;
      const dl = record.length;
      let score = 0;
      for (const token of tokens) {
        const list = this.postings.get(token)!;
        const at = positionOf(list, id);
        if (at === -1) continue;
        const tf = list.tfs[at] ?? 0;
        const titleTf = list.titleTfs[at] ?? 0;
        const idf = this.idf(list.docIds.length);
        const denom = tf + BM25_K1 * (1 - BM25_B + (BM25_B * dl) / (avgdl || 1));
        if (tf > 0) score += idf * ((tf * (BM25_K1 + 1)) / (denom || 1));
        if (titleTf > 0) {
          score +=
            TITLE_WEIGHT *
            idf *
            ((titleTf * (BM25_K1 + 1)) / (titleTf + BM25_K1));
        }
        if (this.dateTokens.has(token)) {
          score += DATE_WEIGHT * idf;
        }
      }
      if (score > 0) scores.set(id, score);
    }

    const filters = options.filters ?? {};
    const limit = options.limit ?? DEFAULT_LIMIT;

    // Rank first, build evidence only for the page the caller will render.
    // Building snippets for every match was the dominant query cost.
    const ranked: Array<{ id: number; date: string; score: number }> = [];
    for (const [id, score] of scores) {
      const record = this.docsById.get(id);
      if (!record) continue;
      if (!this.passesFilters(record, filters)) continue;
      ranked.push({ id, date: record.date, score });
    }
    ranked.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const byDate = b.date.localeCompare(a.date);
      if (byDate !== 0) return byDate;
      return a.id - b.id;
    });

    const hits: MemoryHit[] = [];
    for (const entry of ranked) {
      if (hits.length >= limit) break;
      const doc = corpus.get(entry.date);
      if (!doc) continue;

      const anchor = findAnchor(doc.contentText, tokens);
      const titleLower = doc.title.toLowerCase();
      const matchedTitle = tokens.some((token) => titleLower.includes(token));
      const evidence: MemoryEvidence = {
        date: entry.date,
        excerpt: anchor >= 0
          ? createMatchSnippet(doc.contentText, anchor, SNIPPET_LENGTH)
          : createMatchSnippet(doc.contentText, 0, SNIPPET_LENGTH) || doc.title,
        kind: matchedTitle
          ? "title"
          : this.matchedOnlyDates(tokens)
            ? "date"
            : "body",
        anchor: Math.max(0, anchor),
      };

      hits.push({
        id: `search:${entry.date}`,
        kind: "search",
        date: entry.date,
        title: doc.title,
        score: entry.score,
        evidence: [evidence],
      });
    }

    return hits;
  }

  private matchedOnlyDates(tokens: readonly string[]): boolean {
    return tokens.every((token) => this.dateTokens.has(token));
  }

  private passesFilters(record: IndexedDoc, filters: MemoryFilters): boolean {
    if (filters.dateFrom && record.date < filters.dateFrom) return false;
    if (filters.dateTo && record.date > filters.dateTo) return false;
    if (filters.mood !== undefined && filters.mood !== null) {
      if (record.mood !== filters.mood) return false;
    }
    if (filters.notebookId !== undefined && filters.notebookId !== null) {
      if (record.notebookId !== filters.notebookId) return false;
    }
    if (filters.minWords !== undefined && record.wordCount < filters.minWords) {
      return false;
    }
    if (filters.maxWords !== undefined && record.wordCount > filters.maxWords) {
      return false;
    }
    return true;
  }

  /** Deterministic ordering: score desc, date desc, id asc. */
  private sortHits(hits: MemoryHit[]): MemoryHit[] {
    return hits.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const byDate = b.date.localeCompare(a.date);
      if (byDate !== 0) return byDate;
      return a.id.localeCompare(b.id);
    });
  }

  /**
   * Terms that recur across multiple years. This is a *frequency* claim, not
   * an interpretation: the UI must present the dated excerpts, never a
   * generated summary.
   */
  threads(
    corpus: MemoryCorpus,
    options: {
      minDocuments?: number;
      maxDocumentRatio?: number;
      limit?: number;
      evidencePerThread?: number;
    } = {},
  ): MemoryThread[] {
    const minDocuments = options.minDocuments ?? 3;
    const maxDocumentRatio = options.maxDocumentRatio ?? 0.3;
    const limit = options.limit ?? 12;
    const evidencePerThread = options.evidencePerThread ?? 3;
    const maxDocuments = Math.max(
      minDocuments,
      Math.floor(this.docsById.size * maxDocumentRatio),
    );
    this.ensurePostings();

    const threads: MemoryThread[] = [];
    for (const [term, list] of this.postings) {
      if (this.dateTokens.has(term)) continue;
      if (/^\d+$/.test(term)) continue;
      const df = list.docIds.length;
      if (df < minDocuments || df > maxDocuments) continue;

      const docs: IndexedDoc[] = [];
      for (const id of list.docIds) {
        const record = this.docsById.get(id);
        if (record) docs.push(record);
      }
      if (docs.length === 0) continue;
      const years = new Set<number>();
      for (const doc of docs) {
        const year = yearOf(doc.date);
        if (year !== null) years.add(year);
      }
      if (years.size < 2) continue;

      const ordered = [...docs].sort((a, b) => a.date.localeCompare(b.date));
      const evidence = this.evidenceForTerm(
        term,
        ordered,
        corpus,
        evidencePerThread,
      );
      if (evidence.length === 0) continue;

      threads.push({
        term,
        documentCount: df,
        yearCount: years.size,
        firstDate: ordered[0]!.date,
        lastDate: ordered[ordered.length - 1]!.date,
        score: df * Math.log2(years.size + 1),
        evidence,
      });
    }

    return threads
      .sort((a, b) =>
        b.score !== a.score
          ? b.score - a.score
          : a.term.localeCompare(b.term),
      )
      .slice(0, limit);
  }

  private evidenceForTerm(
    term: string,
    ordered: readonly IndexedDoc[],
    corpus: MemoryCorpus,
    limit: number,
  ): MemoryEvidence[] {
    const picks = new Set<number>();
    const last = ordered.length - 1;
    picks.add(0);
    if (last > 0) picks.add(last);
    if (last > 1) picks.add(Math.floor(last / 2));
    // Fill remaining slots evenly across the tail.
    for (let i = 1; picks.size < limit && i <= last; i += 1) picks.add(i);

    const evidence: MemoryEvidence[] = [];
    for (const at of [...picks].sort((a, b) => a - b)) {
      const doc = ordered[at];
      if (!doc) continue;
      const source = corpus.get(doc.date);
      if (!source) continue;
      const anchor = findAnchor(source.contentText, [term]);
      if (anchor < 0) continue;
      evidence.push({
        date: doc.date,
        excerpt: createMatchSnippet(source.contentText, anchor, 200),
        kind: "body",
        anchor,
      });
      if (evidence.length >= limit) break;
    }
    return evidence;
  }

  /** Every appearance of a term, in chronological order. */
  evolution(
    term: string,
    corpus: MemoryCorpus,
    options: { limit?: number } = {},
  ): MemoryEvolutionPoint[] {
    const tokens = [...new Set(tokenize(term))];
    if (tokens.length === 0) return [];
    this.ensurePostings();
    let candidates = new Set<number>();
    let first = true;
    for (const token of tokens) {
      const list = this.postings.get(token);
      if (!list) return [];
      const ids = new Set(list.docIds);
      if (first) {
        candidates = ids;
        first = false;
        continue;
      }
      const intersection = new Set<number>();
      for (const id of candidates) {
        if (ids.has(id)) intersection.add(id);
      }
      candidates = intersection;
    }
    if (candidates.size === 0) return [];

    const points: MemoryEvolutionPoint[] = [];
    for (const id of candidates) {
      const record = this.docsById.get(id);
      if (!record) continue;
      const doc = corpus.get(record.date);
      if (!doc) continue;
      const anchor = findAnchor(doc.contentText, tokens);
      if (anchor < 0) continue;
      let count = 0;
      for (const token of tokens) {
        const list = this.postings.get(token);
        if (!list) continue;
        const at = positionOf(list, id);
        if (at === -1) continue;
        count += list.tfs[at] ?? 0;
      }
      points.push({
        date: record.date,
        title: doc.title,
        excerpt: createMatchSnippet(doc.contentText, anchor, 200),
        anchor,
        count,
      });
    }

    const ordered = points.sort((a, b) => a.date.localeCompare(b.date));
    return options.limit ? ordered.slice(0, options.limit) : ordered;
  }

  /** Number of entries containing every token of `term` (diagnostics/tests). */
  documentFrequency(term: string): number {
    const tokens = [...new Set(tokenize(term))];
    if (tokens.length === 0) return 0;
    this.ensurePostings();
    let smallest: PostingList | null = null;
    for (const token of tokens) {
      const list = this.postings.get(token);
      if (!list) return 0;
      if (!smallest || list.docIds.length < smallest.docIds.length) {
        smallest = list;
      }
    }
    if (!smallest) return 0;
    let count = 0;
    for (const id of smallest.docIds) {
      if (
        tokens.every(
          (token) => positionOf(this.postings.get(token)!, id) !== -1,
        )
      ) {
        count += 1;
      }
    }
    return count;
  }

  toJSON(): SerializedMemoryIndex {
    const docs = [...this.docsById.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    return {
      v: MEMORY_INDEX_VERSION,
      dateTokens: [...this.dateTokens].sort(),
      ...(this.fingerprint ? { sourceFingerprint: this.fingerprint } : {}),
      docs: docs.map((doc) => ({
        date: doc.date,
        mood: doc.mood,
        notebookId: doc.notebookId,
        wordCount: doc.wordCount,
        length: doc.length,
        terms: doc.terms,
      })),
    };
  }

  static fromJSON(data: SerializedMemoryIndex): MemoryIndex {
    if (data.v !== MEMORY_INDEX_VERSION) {
      throw new MemoryIndexVersionError(data.v, MEMORY_INDEX_VERSION);
    }
    const index = new MemoryIndex();
    const docs = [...data.docs].sort((a, b) => a.date.localeCompare(b.date));
    for (const doc of docs) {
      const id = index.nextId++;
      const record: IndexedDoc = {
        id,
        date: doc.date,
        mood: doc.mood,
        notebookId: doc.notebookId,
        wordCount: doc.wordCount,
        length: doc.length,
        // Reuse the parsed tuples; copying them was the dominant load cost.
        terms: doc.terms,
      };
      index.docsById.set(id, record);
      index.idByDate.set(doc.date, id);
      index.totalLength += doc.length;
    }
    for (const token of data.dateTokens ?? []) index.dateTokens.add(token);
    index.fingerprint = data.sourceFingerprint ?? null;
    // Build the inverted index on first use, not on unlock.
    index.postingsReady = false;
    return index;
  }
}

/** Typed re-export so consumers do not import from `types` directly. */
export { MemoryIndexVersionError } from "./types";

/** Escapes a term for a caller that wants to highlight matches in HTML. */
export function highlightRegExp(term: string): RegExp {
  return new RegExp(`(${escapeRegExp(term)})`, "giu");
}

export type { MemoryHitKind };
