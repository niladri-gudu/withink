import { addDays } from "./date";

/**
 * A decrypted local timeline record. This is the shape persisted in the
 * encrypted metadata store and used by the client timeline/search.
 */
export interface CachedEntryMetadata {
  date: string;
  title: string;
  /** Short preview shown in timeline cards. */
  snippet: string;
  /** Full plaintext of the entry, used for local search. */
  contentText: string;
  wordCount: number;
  mood: number | null;
  /** Notebook filing (v3+). Absent on records written before notebooks. */
  notebookId?: string;
  updatedAt: string;
  /** Schema version so sync can re-fetch records written by older code. */
  v: number;
  /** Precomputed lowercase search blob (title + full text + date forms) so
   *  filtering never re-lowercases/re-locale-formats every record per keystroke.
   *  Absent on records written before this field was added; the filter falls
   *  back to computing it on the fly for those. */
  searchText?: string;
  /** Server-created timestamp. Optional on rows written before local insights. */
  createdAt?: string;
}

export interface LocalTimelineFilters {
  moodFilter?: number | "all";
  timeFilter?: "all" | "week" | "month";
  search?: string;
  /** Notebook scope ("all" or a notebook id); unset means all. */
  notebookFilter?: string;
  localToday: string;
}

/**
 * Builds the lowercase search blob used by `filterLocalTimeline`. Computed once
 * at save time (not per keystroke) so searching a large journal stays cheap.
 */
export function buildSearchText(
  date: string,
  title: string,
  contentText: string,
): string {
  const [year, month, day] = date.split("-").map(Number);
  let dateForms = "";
  if (year !== undefined && month !== undefined && day !== undefined) {
    const dateObj = new Date(year, month - 1, day);
    dateForms = [
      dateObj.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
      dateObj.toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      }),
    ]
      .join(" ")
      .toLowerCase();
  }
  return [title, contentText, date, dateForms].join(" ").toLowerCase();
}

/** Extracts a clean text snippet from content text. */
export function createSnippet(text: string, maxLength = 240): string {
  if (!text) return "";
  const cleaned = text.replace(/\s+/g, " ").trim();
  return cleaned.length > maxLength
    ? cleaned.substring(0, maxLength) + "…"
    : cleaned;
}

/** A ranked search hit, with enough context to show the match in the palette. */
export interface RankedEntryMatch {
  entry: CachedEntryMetadata;
  score: number;
  matchedIn: "title" | "body" | "date";
  /** First match offset in `contentText` (0 when the match is title/date only). */
  anchorIndex: number;
}

const TITLE_PHRASE = 100;
const TITLE_TOKENS = 60;
const BODY_PHRASE = 30;
const BODY_TOKENS = 15;
const ALL_TOKENS = 10;
const DATE_TERM = 40;

function lowercaseDateForms(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return "";
  const dateObj = new Date(year, month - 1, day);
  return [
    dateObj.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
    dateObj.toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    }),
  ]
    .join(" ")
    .toLowerCase();
}

/**
 * Relevance-ranks local entries for search. Matching keeps the existing
 * contract (the full phrase, or all query tokens, must appear in the title,
 * body, or date) while ordering results by where and how strongly they match:
 *
 *   1. Title matches outrank body matches.
 *   2. Exact phrase matches outrank loose multi-token matches.
 *   3. Date-term matches get a strong boost.
 *   4. Newer entries win ties.
 *
 * Pure and client-only: zero-knowledge entries never leave the device.
 */
export function rankLocalTimeline(
  cached: CachedEntryMetadata[],
  query: string,
): RankedEntryMatch[] {
  const phrase = query.trim().toLowerCase();
  if (!phrase) return [];
  const tokens = phrase.split(/\s+/).filter(Boolean).slice(0, 8);

  const ranked: RankedEntryMatch[] = [];
  for (const entry of cached) {
    const title = (entry.title || "").toLowerCase();
    const body = (entry.contentText || entry.snippet || "").toLowerCase();
    const dateForms = lowercaseDateForms(entry.date);
    const dateHaystack = `${entry.date} ${dateForms}`;

    const titleHasAll = tokens.every((token) => title.includes(token));
    const bodyHasAll = tokens.every((token) => body.includes(token));
    const dateHasAll = tokens.every((token) => dateHaystack.includes(token));
    // A token may match the title while another matches the body; that is still
    // a valid (weaker) hit, ranked below any phrase match.
    const hasEveryToken = tokens.every(
      (token) => title.includes(token) || body.includes(token),
    );
    if (!hasEveryToken && !dateHasAll) continue;

    const titlePhrase = title.includes(phrase);
    const bodyPhrase = body.includes(phrase);
    const datePhrase = dateHaystack.includes(phrase);

    let score = 0;
    if (titlePhrase) score += TITLE_PHRASE;
    else if (titleHasAll) score += TITLE_TOKENS;
    if (bodyPhrase) score += BODY_PHRASE;
    else if (bodyHasAll) score += BODY_TOKENS;
    if (
      tokens.every((token) => title.includes(token) || body.includes(token))
    ) {
      score += ALL_TOKENS;
    }
    if (datePhrase || dateHasAll) score += DATE_TERM;
    // More distinct query tokens in the title break near-ties.
    score += tokens.filter((token) => title.includes(token)).length;

    const anchorIndex = bodyPhrase
      ? body.indexOf(phrase)
      : bodyHasAll
        ? Math.max(0, body.indexOf(tokens[0] ?? ""))
        : 0;

    ranked.push({
      entry,
      score,
      matchedIn:
        titlePhrase || titleHasAll
          ? "title"
          : datePhrase || dateHasAll
            ? "date"
            : "body",
      anchorIndex,
    });
  }

  return ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const byDate = b.entry.date.localeCompare(a.entry.date);
    if (byDate !== 0) return byDate;
    return (b.entry.updatedAt || "").localeCompare(a.entry.updatedAt || "");
  });
}

/**
 * Snippet centred on the first match, so the palette shows the words the
 * writer searched for instead of the entry's opening line.
 */
export function createMatchSnippet(
  text: string,
  anchorIndex: number,
  maxLength = 240,
): string {
  if (!text) return "";
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLength) return cleaned;

  // Map the anchor from the raw text to the whitespace-collapsed text.
  const before = text.slice(0, Math.max(0, anchorIndex));
  const collapsedAnchor = before.replace(/\s+/g, " ").length;
  const start = Math.max(0, collapsedAnchor - Math.floor(maxLength / 3));
  const end = Math.min(cleaned.length, start + maxLength);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < cleaned.length ? "…" : "";
  return `${prefix}${cleaned.slice(start, end)}${suffix}`;
}

/**
 * Pure filter over a decrypted local timeline. Extracted from the timeline
 * component so the search/filter behavior is unit-testable and shared by web
 * and native clients.
 *
 * Search matches the FULL entry text (falling back to the snippet for records
 * not yet re-synced to the full-text format), the title, the ISO date, and
 * human-readable date forms ("Jul 1", "July 4, 2026").
 */
export function filterLocalTimeline(
  cached: CachedEntryMetadata[],
  filters: LocalTimelineFilters,
): CachedEntryMetadata[] {
  const {
    moodFilter = "all",
    timeFilter = "all",
    search = "",
    notebookFilter,
    localToday,
  } = filters;

  let filtered = cached;

  // Records written before the notebook field was added carry no notebookId;
  // they are excluded from a scoped view until a re-sync backfills it.
  if (notebookFilter && notebookFilter !== "all") {
    filtered = filtered.filter((item) => item.notebookId === notebookFilter);
  }

  if (moodFilter !== "all") {
    const m = Number(moodFilter);
    filtered = filtered.filter((item) => item.mood === m);
  }

  if (timeFilter !== "all") {
    filtered = filtered.filter((item) => {
      if (timeFilter === "week") {
        return item.date >= addDays(localToday, -7) && item.date <= localToday;
      }
      if (timeFilter === "month") {
        return item.date >= addDays(localToday, -30) && item.date <= localToday;
      }
      return true;
    });
  }

  if (search.trim()) {
    const queryLower = search.trim().toLowerCase();
    filtered = filtered.filter((item) => {
      // Fast path: precomputed lowercase blob written at save time. Records
      // written before that field existed fall back to computing it inline.
      const searchText = (
        item.searchText ||
        buildSearchText(item.date, item.title, item.contentText || item.snippet)
      ).toLowerCase();
      return searchText.includes(queryLower);
    });
  }

  return filtered;
}
