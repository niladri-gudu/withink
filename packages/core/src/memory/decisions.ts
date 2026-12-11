import { createSnippet } from "../timeline";

import type { MemoryDocument } from "./types";
import type { MemoryCorpus, MemoryDecision } from "./types";
import type { MemoryIndex } from "./memory-index";

/**
 * Decisions are the user's own claim, marked explicitly in the text with a
 * `^decision` line. The instrument only ever echoes that line back; it never
 * infers that something was a decision and never judges the outcome.
 *
 *     ^decision: I will stop taking the night shift.
 */
const DECISION_LINE = /^\s*\^decision\b[:\-–—]?\s*(.*)$/iu;

export interface ParsedDecision {
  readonly text: string;
  readonly anchor: number;
}

/** Finds every decision marker in one entry, with its offset. */
export function parseDecisions(doc: MemoryDocument): ParsedDecision[] {
  const text = doc.contentText;
  if (!text || !text.includes("^decision")) return [];
  const out: ParsedDecision[] = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    const match = DECISION_LINE.exec(line);
    if (match) {
      const body = (match[1] ?? "").trim();
      const lineText = line.trim().replace(/^\^decision\b[:\-–—]?\s*/iu, "");
      out.push({
        text: body || lineText || "Decision",
        anchor: offset + line.indexOf("^"),
      });
    }
    offset += line.length + 1;
  }
  return out;
}

/** Whole-day distance between two ISO dates (positive when `from` < `to`). */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/**
 * Every marked decision the index still holds, newest first. Entries removed
 * from the index (deleted journal entries) can never appear here.
 */
export function listDecisions(
  index: MemoryIndex,
  corpus: MemoryCorpus,
  options: { today: string; limit?: number } = { today: "" },
): MemoryDecision[] {
  const { today } = options;
  const decisions: MemoryDecision[] = [];
  for (const date of index.dates) {
    if (!index.has(date)) continue;
    const doc = corpus.get(date);
    if (!doc) continue;
    for (const parsed of parseDecisions(doc)) {
      decisions.push({
        date,
        title: doc.title,
        text: createSnippet(parsed.text, 200) || parsed.text,
        anchor: parsed.anchor,
        daysAgo: daysBetween(date, today),
      });
    }
  }
  return decisions
    .sort((a, b) =>
      b.date !== a.date ? b.date.localeCompare(a.date) : a.anchor - b.anchor,
    )
    .slice(0, options.limit ?? decisions.length);
}

/** Decisions old enough to be worth revisiting. Still never judged. */
export function decisionsForReview(
  index: MemoryIndex,
  corpus: MemoryCorpus,
  options: { today: string; minDays?: number; limit?: number },
): MemoryDecision[] {
  const minDays = options.minDays ?? 30;
  return listDecisions(index, corpus, { today: options.today })
    .filter((decision) => decision.daysAgo >= minDays)
    .sort((a, b) => b.daysAgo - a.daysAgo)
    .slice(0, options.limit ?? 3);
}
