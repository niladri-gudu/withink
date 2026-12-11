import { createSnippet } from "../timeline";

import { decisionsForReview } from "./decisions";
import type { MemoryIndex } from "./memory-index";
import type {
  MemoryCorpus,
  MemoryHit,
  MemoryResurfacingSection,
} from "./types";

/**
 * Resurfacing never interrupts and never asserts. Each section is a list of
 * dated, verbatim excerpts; the reader decides what it means. Sections are
 * omitted entirely when they have nothing to show, so the UI has no empty
 * shells to explain away.
 */

const ON_THIS_DAY_LIMIT = 5;
const EXCERPT_LENGTH = 200;

/** Entries written on this calendar day in earlier years. */
export function onThisDay(
  index: MemoryIndex,
  corpus: MemoryCorpus,
  options: { today: string; limit?: number },
): MemoryHit[] {
  const today = options.today;
  if (!today) return [];
  const monthDay = today.slice(5);
  const limit = options.limit ?? ON_THIS_DAY_LIMIT;
  const hits: MemoryHit[] = [];

  for (const date of index.dates) {
    if (date >= today) continue;
    if (date.slice(5) !== monthDay) continue;
    const doc = corpus.get(date);
    if (!doc) continue;
    const excerpt =
      createSnippet(doc.contentText, EXCERPT_LENGTH) || doc.title;
    if (!excerpt) continue;
    hits.push({
      id: `on-this-day:${date}`,
      kind: "resurface",
      date,
      title: doc.title,
      score: 0,
      evidence: [{ date, excerpt, kind: "body", anchor: 0 }],
    });
    if (hits.length >= limit) break;
  }

  return hits.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * The resurfacing payload for the dashboard. Deterministic for a given corpus,
 * index, and `today`.
 */
export function resurface(
  index: MemoryIndex,
  corpus: MemoryCorpus,
  options: { today: string },
): MemoryResurfacingSection[] {
  const today = options.today;
  const sections: MemoryResurfacingSection[] = [];

  const memories = onThisDay(index, corpus, { today });
  if (memories.length > 0) {
    sections.push({
      kind: "on-this-day",
      title: "On this day",
      hits: memories,
    });
  }

  const decisions = decisionsForReview(index, corpus, { today, limit: 3 });
  if (decisions.length > 0) {
    sections.push({
      kind: "decision",
      title: "Decisions you wrote down",
      hits: decisions.map((decision) => ({
        id: `decision:${decision.date}:${decision.anchor}`,
        kind: "resurface" as const,
        date: decision.date,
        title: decision.title,
        score: decision.daysAgo,
        evidence: [
          {
            date: decision.date,
            excerpt: decision.text,
            kind: "decision" as const,
            anchor: decision.anchor,
          },
        ],
      })),
    });
  }

  const [thread] = index.threads(corpus, { limit: 1 });
  if (thread && thread.evidence.length > 0) {
    sections.push({
      kind: "thread",
      title: `A thread across ${thread.yearCount} years`,
      hits: [
        {
          id: `thread:${thread.term}`,
          kind: "resurface",
          date: thread.lastDate,
          title: thread.term,
          score: thread.score,
          evidence: thread.evidence,
        },
      ],
    });
  }

  return sections;
}
