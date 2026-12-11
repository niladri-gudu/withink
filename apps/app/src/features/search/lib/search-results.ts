import {
  createMatchSnippet,
  createSnippet,
  rankLocalTimeline,
  type CachedEntryMetadata,
  type RankedEntryMatch,
} from "@withink/core/timeline";

/** One row in the global search result list. */
export interface EntrySearchResult {
  date: string;
  title: string;
  snippet: string;
  mood: number | null;
  wordCount: number;
  /** Relevance score from `rankLocalTimeline` (higher first). */
  score: number;
  /** Where the query matched, so the palette can show title/body context. */
  matchedIn: RankedEntryMatch["matchedIn"];
}

/** Initial page size; the palette can reveal more without re-running search. */
export const SEARCH_RESULT_LIMIT = 24;

/**
 * Runs the same pure local relevance ranking the palette uses and shapes the
 * matches for display. Nothing here touches the network or writes plaintext
 * anywhere — the input is the already-decrypted in-memory timeline.
 *
 * Returns ALL ranked matches when `limit` is omitted, so "Show more" only
 * slices an in-memory array; it never truncates the reachable result set.
 */
export function buildLocalSearchResults(
  entries: CachedEntryMetadata[],
  query: string,
  _localToday: string,
  limit?: number,
): EntrySearchResult[] {
  if (!query.trim()) return [];

  const ranked = rankLocalTimeline(entries, query);
  const mapped = ranked.map(({ entry, anchorIndex, matchedIn, score }) => ({
    date: entry.date,
    title: entry.title.trim() || "Untitled page",
    snippet:
      createMatchSnippet(entry.contentText, anchorIndex) ||
      entry.snippet ||
      createSnippet(entry.contentText),
    mood: entry.mood,
    wordCount: entry.wordCount,
    score,
    matchedIn,
  }));

  return limit === undefined ? mapped : mapped.slice(0, limit);
}
