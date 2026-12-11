"use client";

import * as React from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createSnippet } from "@withink/core/timeline";

import { getLocalDateString } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";
import { getEntriesListAction } from "@/features/journal/actions/entry-actions";
import { diaryCacheService } from "@/features/journal/services/diary-cache-service";

import {
  buildLocalSearchResults,
  SEARCH_RESULT_LIMIT,
  type EntrySearchResult,
} from "../lib/search-results";

/**
 * The memory index returns ranked dates; the palette renders a page at a time
 * from this in-memory list, matching the old "all local matches" contract for
 * any realistic query.
 */
const MEMORY_SEARCH_LIMIT = 200;

export type GlobalSearchStatus =
  "idle" | "loading" | "ready" | "locked" | "error";

interface GlobalSearchPayload {
  results: EntrySearchResult[];
  /** Total matches (local archive size, or the server's match count). */
  total: number;
  /** Local archive size when known; null on the server-searched cohort. */
  archiveSize: number | null;
}

const DEBOUNCE_MS = 200;

/**
 * The single search engine for the global palette. It reads the same
 * already-decrypted local timeline the Entries page uses for zero-knowledge
 * accounts (no network, no plaintext persisted) and falls back to the existing
 * server action for legacy accounts. Nothing about the storage or crypto path
 * changes here.
 */
export function useGlobalSearch(open: boolean) {
  const { isClientEncrypted, masterKey } = useEncryption();
  const [query, setQuery] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");

  React.useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedQuery(query),
      DEBOUNCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [query]);

  const trimmed = debouncedQuery.trim();
  const locked = isClientEncrypted && !masterKey;
  const enabled = open && trimmed.length > 0 && !locked;
  // The server-searched cohort pages through matches; the local cohort
  // already has every match in memory and slices in the dialog.
  // Keyed by the query so a new search starts at its first page without a
  // setState-in-effect reset.
  const [legacyPaging, setLegacyPaging] = React.useState({
    query: "",
    limit: SEARCH_RESULT_LIMIT,
  });
  const legacyLimit =
    legacyPaging.query === trimmed ? legacyPaging.limit : SEARCH_RESULT_LIMIT;

  const search = useQuery<GlobalSearchPayload>({
    queryKey: [
      "global-search",
      trimmed,
      isClientEncrypted,
      !!masterKey,
      isClientEncrypted ? null : legacyLimit,
    ],
    enabled,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      if (isClientEncrypted) {
        if (!masterKey) {
          return { results: [], total: 0, archiveSize: 0 };
        }
        const read =
          await diaryCacheService.getLocalCacheTimelineWithStatus(masterKey);
        if (!read.ok) {
          // Never present an unreadable cache as "no matches".
          throw new Error("Your on-device archive could not be read.");
        }
        const timeline = read.value;
        // BM25 over the encrypted on-device index; falls back to the linear
        // ranking if the index cannot be built, so a search never silently
        // reports "no matches" because of a derived artifact.
        let results: EntrySearchResult[];
        try {
          // Loaded on first search so the index never inflates first paint.
          const { searchMemoryEntries } =
            await import("../services/memory-search");
          results = await searchMemoryEntries(
            masterKey,
            trimmed,
            MEMORY_SEARCH_LIMIT,
          );
        } catch {
          results = buildLocalSearchResults(
            timeline,
            trimmed,
            getLocalDateString(),
          );
        }
        return {
          results,
          total: results.length,
          archiveSize: timeline.length,
        };
      }

      const response = await getEntriesListAction(1, legacyLimit, {
        search: trimmed,
      });
      if (!response.success || !response.data) {
        throw new Error(response.error || "Search is unavailable right now.");
      }
      // Legacy accounts already store plaintext server-side; ranking this page
      // in memory keeps both cohorts on one relevance contract.
      const results = buildLocalSearchResults(
        response.data.entries.map((entry) => ({
          date: entry.date,
          title: entry.title,
          snippet: createSnippet(entry.contentText),
          contentText: entry.contentText,
          wordCount: entry.wordCount,
          mood: entry.mood,
          updatedAt: entry.updatedAt?.toISOString?.() ?? "",
          v: 3,
        })),
        trimmed,
        getLocalDateString(),
      );
      return {
        results,
        total: response.data.total,
        archiveSize: null,
      };
    },
  });

  let status: GlobalSearchStatus;
  if (!trimmed) {
    status = "idle";
  } else if (locked) {
    status = "locked";
  } else if (search.isError) {
    status = "error";
  } else if (search.isPending) {
    status = "loading";
  } else {
    status = "ready";
  }

  const results = search.data?.results ?? [];
  const total = search.data?.total ?? results.length;

  return {
    query,
    setQuery,
    trimmed,
    results,
    total,
    archiveSize: search.data?.archiveSize ?? null,
    /** Server-searched cohorts fetch another page; local cohorts slice. */
    hasMore: !isClientEncrypted && results.length < total,
    loadMore: () => {
      if (isClientEncrypted) return;
      setLegacyPaging({
        query: trimmed,
        limit: legacyLimit + SEARCH_RESULT_LIMIT,
      });
    },
    isLocalSearch: isClientEncrypted,
    status,
    /** True while a newer query is in flight, even if old rows remain. */
    isFetching: search.isFetching,
    error: search.error instanceof Error ? search.error.message : null,
    retry: () => void search.refetch(),
  };
}
