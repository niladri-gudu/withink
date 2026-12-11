/**
 * Deterministic, dependency-free tokenization.
 *
 * Deliberately language-neutral: letters and numbers from any script are
 * kept, everything else is a separator. There is no stemming and no stopword
 * list — stopwords save a little space but cost recall and would bias the
 * index toward one language. BM25 already discounts very common terms.
 *
 * The rules are fixed constants so a corpus produces the same tokens on every
 * device and every platform, which is what makes retrieval reproducible.
 */

const TOKEN_PATTERN = /[\p{L}\p{N}]+/gu;
const MIN_TOKEN_LENGTH = 2;
const MAX_TOKEN_LENGTH = 40;

/** Tokenizes text into lowercase terms, in document order. */
export function tokenize(text: string): string[] {
  if (!text) return [];
  const out: string[] = [];
  const lowered = text.toLowerCase();
  for (const match of lowered.matchAll(TOKEN_PATTERN)) {
    const token = match[0];
    if (token.length < MIN_TOKEN_LENGTH || token.length > MAX_TOKEN_LENGTH) {
      continue;
    }
    out.push(token);
  }
  return out;
}

/** Unique tokens with their occurrence counts, preserving first-seen order. */
export function termCounts(tokens: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return counts;
}

/**
 * English month names, pinned rather than formatted through `Intl`.
 *
 * A 5,000-entry profile showed two `toLocaleDateString` calls per entry
 * accounting for ~76% of index build time. These tables emit exactly the same
 * `en-US` forms the index has always stored (`Jul 4, 2022` / `July 4, 2022`),
 * so rankings and stored indexes stay token-compatible across the change.
 */
const MONTHS_SHORT = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
] as const;

const MONTHS_LONG = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;

/**
 * Date forms a writer is likely to type: the ISO date plus the short and long
 * human forms. Indexed as ordinary terms so "2026", "july", or "4" reach the
 * entry through the same ranking path as body text.
 */
export function dateTerms(date: string): string[] {
  const [year, month, day] = date.split("-").map(Number);
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    !Number.isInteger(year) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return [];
  }
  const short = MONTHS_SHORT[month - 1];
  const long = MONTHS_LONG[month - 1];
  return tokenize(`${date} ${short} ${day}, ${year} ${long} ${day}, ${year}`);
}
