import type { MemoryDocument } from "./types";

/**
 * Deterministic synthetic journal for tests and benchmarks.
 *
 * A fixed LCG (not `Math.random`) means the same seed produces byte-identical
 * corpora on every machine, so a published benchmark can be reproduced.
 */

const PEOPLE = [
  "Anika", "Rafiq", "Meera", "Tomas", "Jonas", "Priya", "Samir", "Lena",
  "Nadia", "Omar", "Ishaan", "Zara", "Felix", "Rumi", "Ayesha", "Kabir",
];
const PLACES = [
  "the river", "the office", "the market", "the station", "the hills",
  "the studio", "the garden", "the cafe", "the library", "the old house",
];
const VERBS = [
  "walked", "waited", "argued", "laughed", "listened", "wrote", "planned",
  "remembered", "avoided", "returned", "decided", "questioned",
];
const TOPICS = [
  "work", "family", "sleep", "money", "friendship", "health", "writing",
  "music", "travel", "fear", "patience", "grief", "hope", "discipline",
  "attention", "loneliness", "ambition", "forgiveness",
];
const FILLER = [
  "today", "again", "quietly", "finally", "somehow", "later", "still",
  "almost", "because", "afterwards", "perhaps", "clearly",
];
const MONTHS = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
];

function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function sentence(rand: () => number, index: number): string {
  const pick = <T,>(items: readonly T[]): T =>
    items[Math.floor(rand() * items.length)]!;
  const templates = [
    `I ${pick(VERBS)} with ${pick(PEOPLE)} at ${pick(PLACES)} and thought about ${pick(TOPICS)}.`,
    `This morning ${pick(FILLER)} felt like ${pick(TOPICS)}, so I ${pick(VERBS)}.`,
    `${pick(PEOPLE)} said something about ${pick(TOPICS)} that stayed with me.`,
    `We talked about ${pick(TOPICS)} and ${pick(TOPICS)} again, ${pick(FILLER)}.`,
    `The ${pick(TOPICS)} question came back while I ${pick(VERBS)}.`,
  ];
  const chosen = templates[index % templates.length]!;
  return chosen;
}

export interface CorpusOptions {
  seed?: number;
  count?: number;
  /** Average words per entry. */
  averageWords?: number;
  /** First year of the span; entries are spread across the following years. */
  startYear?: number;
  years?: number;
}

/**
 * Generates a back-dated corpus. Every seventh entry carries a decision line
 * so the decision ledger has realistic input; a small set of people and
 * places repeats across years so thread discovery has something true to find.
 */
export function generateCorpus(options: CorpusOptions = {}): MemoryDocument[] {
  const seed = options.seed ?? 20260101;
  const count = options.count ?? 5000;
  const averageWords = options.averageWords ?? 240;
  const startYear = options.startYear ?? 2020;
  // The journal key is the date, so entries cannot exceed one per day. Span
  // enough years to hold `count` distinct dates (5,000 ≈ 13.7 years).
  const years = options.years ?? Math.ceil(count / 365);
  const rand = lcg(seed);
  const docs: MemoryDocument[] = [];

  const totalDays = Math.max(years * 365, count);
  for (let i = 0; i < count; i += 1) {
    // Even, strictly increasing day offsets guarantee distinct dates.
    const dayOffset = Math.floor((i * totalDays) / count);
    const base = Date.UTC(startYear, 0, 1) + dayOffset * 86_400_000;
    const dateObj = new Date(base);
    const date = isoDate(
      dateObj.getUTCFullYear(),
      dateObj.getUTCMonth() + 1,
      dateObj.getUTCDate(),
    );

    const words: string[] = [];
    const sentences = Math.max(1, Math.round(averageWords / 12));
    for (let s = 0; s < sentences; s += 1) {
      words.push(sentence(rand, i + s));
    }
    let contentText = words.join(" ");
    if (i % 7 === 0) {
      contentText += `\n^decision: I will keep working on ${TOPICS[i % TOPICS.length]}.`;
    }
    if (i % 11 === 0) {
      contentText += `\nReflections on ${PEOPLE[i % PEOPLE.length]} and ${PLACES[i % PLACES.length]}.`;
    }

    const title = `${MONTHS[dateObj.getUTCMonth()]} ${dateObj.getUTCDate()} — ${TOPICS[i % TOPICS.length]}`;
    docs.push({
      date,
      title,
      contentText,
      mood: (i % 5) + 1,
      notebookId: i % 3 === 0 ? "nb_reflections" : "nb_daily",
      wordCount: contentText.trim().split(/\s+/).filter(Boolean).length,
    });
  }

  // The journal key is the date: keep the last write for a duplicated day.
  const byDate = new Map<string, MemoryDocument>();
  for (const doc of docs) byDate.set(doc.date, doc);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** The fixed 200-query benchmark set. Queries are derived from the corpus. */
export function generateQueries(
  corpus: readonly MemoryDocument[],
  count = 200,
): string[] {
  const rand = lcg(424242);
  const pool: string[] = [];
  for (const doc of corpus) {
    const words = doc.contentText.toLowerCase().match(/[\p{L}]{4,}/gu) ?? [];
    if (words.length === 0) continue;
    pool.push(words[Math.floor(rand() * words.length)]!);
  }
  const queries: string[] = [];
  while (queries.length < count) {
    const at = Math.floor(rand() * pool.length);
    const word = pool[at];
    if (!word) continue;
    const second = pool[(at + 97) % pool.length];
    queries.push(rand() > 0.6 && second ? `${word} ${second}` : word);
  }
  return queries;
}
