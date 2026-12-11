/**
 * Memory Instrument contracts.
 *
 * A journal entry is the only source of truth; the index is a derived,
 * rebuildable artifact. Every thing the Memory Instrument surfaces is
 * expressed as {@link MemoryEvidence}: a date, a verbatim excerpt, and where
 * that excerpt came from. Interpretation is never stored or generated here,
 * so a supposed memory without evidence is unrepresentable by construction.
 */

/** One decrypted entry, as the caller already holds it on device. */
export interface MemoryDocument {
  /** ISO date key (`YYYY-MM-DD`); the journal's primary key. */
  date: string;
  title: string;
  /** Full plaintext. Used for tokenization and verbatim evidence only. */
  contentText: string;
  mood?: number | null;
  notebookId?: string | null;
  wordCount?: number;
  /**
   * The entry's last-write version (e.g. the cache's `updatedAt`). Used only to
   * detect that the index no longer matches the corpus after an edit made
   * elsewhere (another tab, a crash before flush). Optional so the engine
   * still works without a version column; the fallback is a cheaper
   * length/word-count fingerprint.
   */
  updatedAt?: string | null;
}

/** Structured filters that compose with a text query. */
export interface MemoryFilters {
  /** Inclusive ISO lower bound. */
  dateFrom?: string;
  /** Inclusive ISO upper bound. */
  dateTo?: string;
  mood?: number | null;
  notebookId?: string | null;
  minWords?: number;
  maxWords?: number;
}

/** Where the evidence came from. */
export type MemoryEvidenceKind = "title" | "body" | "date" | "decision";

export interface MemoryEvidence {
  readonly date: string;
  /** Verbatim slice of the stored entry. Never generated. */
  readonly excerpt: string;
  readonly kind: MemoryEvidenceKind;
  /** Offset of the match in the entry's raw `contentText` (0 when absent). */
  readonly anchor: number;
}

export type MemoryHitKind =
  | "search"
  | "thread"
  | "evolution"
  | "decision"
  | "resurface";

export interface MemoryHit {
  readonly id: string;
  readonly kind: MemoryHitKind;
  readonly date: string;
  readonly title: string;
  readonly score: number;
  readonly evidence: readonly MemoryEvidence[];
}

/** A recurring term with a multi-year footprint. Never a "theme" claim. */
export interface MemoryThread {
  readonly term: string;
  readonly documentCount: number;
  readonly yearCount: number;
  readonly firstDate: string;
  readonly lastDate: string;
  readonly score: number;
  readonly evidence: readonly MemoryEvidence[];
}

export interface MemoryEvolutionPoint {
  readonly date: string;
  readonly title: string;
  /** Verbatim excerpt centred on the term. */
  readonly excerpt: string;
  readonly anchor: number;
  /** Times the term occurs in that entry. */
  readonly count: number;
}

/** A line the user explicitly marked. The marker is the user's own claim. */
export interface MemoryDecision {
  readonly date: string;
  readonly title: string;
  readonly text: string;
  readonly anchor: number;
  readonly daysAgo: number;
}

export interface MemoryResurfacingSection {
  readonly kind: "on-this-day" | "decision" | "thread";
  readonly title: string;
  readonly hits: readonly MemoryHit[];
}

export type MemoryCorpus = ReadonlyMap<string, MemoryDocument>;

/** Raised when a stored index was written by an incompatible version. */
export class MemoryIndexVersionError extends Error {
  constructor(
    readonly found: number,
    readonly expected: number,
  ) {
    super(
      `Memory index version ${found} is not compatible with ${expected}; rebuild required.`,
    );
    this.name = "MemoryIndexVersionError";
  }
}
