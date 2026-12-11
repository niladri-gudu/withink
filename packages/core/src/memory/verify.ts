import { isVerbatimExcerpt } from "./memory-index";
import type {
  MemoryCorpus,
  MemoryEvolutionPoint,
  MemoryHit,
  MemoryThread,
} from "./types";

/**
 * Executable form of the Memory Instrument's core invariant:
 *
 *   A surfaced memory must be backed by a dated, verbatim excerpt of an
 *   entry that still exists in the corpus.
 *
 * These helpers are used by tests and by development-time assertions. They
 * are cheap relative to rendering and deliberately independent of the ranking
 * code so a regression in ranking cannot also silence the check.
 */

export interface EvidenceViolation {
  readonly date: string;
  readonly reason: string;
}

function excerptIsVerbatim(
  corpus: MemoryCorpus,
  date: string,
  excerpt: string,
): boolean {
  const doc = corpus.get(date);
  if (!doc) return false;
  return (
    isVerbatimExcerpt(doc.contentText, excerpt) ||
    isVerbatimExcerpt(doc.title, excerpt)
  );
}

export function verifyHits(
  hits: readonly MemoryHit[],
  corpus: MemoryCorpus,
): EvidenceViolation[] {
  const violations: EvidenceViolation[] = [];
  for (const hit of hits) {
    if (!corpus.has(hit.date)) {
      violations.push({
        date: hit.date,
        reason: `hit ${hit.id} has no entry in the corpus`,
      });
      continue;
    }
    if (hit.evidence.length === 0) {
      violations.push({ date: hit.date, reason: `hit ${hit.id} has no evidence` });
      continue;
    }
    for (const evidence of hit.evidence) {
      if (!corpus.has(evidence.date)) {
        violations.push({
          date: evidence.date,
          reason: `evidence for ${hit.id} points at a missing entry`,
        });
        continue;
      }
      if (!excerptIsVerbatim(corpus, evidence.date, evidence.excerpt)) {
        violations.push({
          date: evidence.date,
          reason: `evidence for ${hit.id} is not a verbatim excerpt`,
        });
      }
    }
  }
  return violations;
}

export function verifyThreads(
  threads: readonly MemoryThread[],
  corpus: MemoryCorpus,
): EvidenceViolation[] {
  const violations: EvidenceViolation[] = [];
  for (const thread of threads) {
    if (thread.evidence.length === 0) {
      violations.push({
        date: thread.lastDate,
        reason: `thread ${thread.term} has no evidence`,
      });
    }
    for (const evidence of thread.evidence) {
      if (!excerptIsVerbatim(corpus, evidence.date, evidence.excerpt)) {
        violations.push({
          date: evidence.date,
          reason: `thread ${thread.term} evidence is not verbatim`,
        });
      }
    }
  }
  return violations;
}

export function verifyEvolution(
  points: readonly MemoryEvolutionPoint[],
  corpus: MemoryCorpus,
): EvidenceViolation[] {
  const violations: EvidenceViolation[] = [];
  for (const point of points) {
    if (!excerptIsVerbatim(corpus, point.date, point.excerpt)) {
      violations.push({
        date: point.date,
        reason: "evolution excerpt is not verbatim",
      });
    }
  }
  return violations;
}

/** Throws with a readable list when any invariant is broken. */
export function assertEvidenceSupported(
  violations: readonly EvidenceViolation[],
): void {
  if (violations.length === 0) return;
  const detail = violations
    .map((violation) => `${violation.date}: ${violation.reason}`)
    .join("; ");
  throw new Error(`Memory evidence invariant violated: ${detail}`);
}
