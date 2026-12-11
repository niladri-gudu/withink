"use client";

import * as React from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@withink/ui/dialog";
import { Skeleton } from "@withink/ui/skeleton";
import { cn } from "@withink/utils";
import { Lock, Search } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { formatDisplayDate } from "@/lib/utils/date";

import { useGlobalSearch } from "../hooks/use-global-search";
import { SEARCH_RESULT_LIMIT } from "../lib/search-results";

interface GlobalSearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * The one global search surface. Desktop opens it from the rail or Cmd/Ctrl+K;
 * phones use the Entries search rail (the same engine) via the header and More
 * entry points. Results come from the decrypted in-memory timeline for
 * zero-knowledge accounts, so no plaintext is sent anywhere.
 */
export function GlobalSearchDialog({
  open,
  onOpenChange,
}: GlobalSearchDialogProps) {
  const router = useRouter();
  const listId = React.useId();
  const {
    query,
    setQuery,
    trimmed,
    results,
    total,
    archiveSize,
    hasMore,
    loadMore,
    isLocalSearch,
    status,
    isFetching,
    error,
    retry,
  } = useGlobalSearch(open);
  // Local search already holds every match in memory; reveal more in pages
  // instead of rendering the whole archive after one keystroke. Both paging
  // and the active row are keyed by the query, so a new search starts fresh
  // without a setState-in-effect reset.
  const [active, setActive] = React.useState({ query: "", index: 0 });
  const [paging, setPaging] = React.useState({
    query: "",
    shown: SEARCH_RESULT_LIMIT,
  });
  const activeIndex = active.query === trimmed ? active.index : 0;
  const shown = paging.query === trimmed ? paging.shown : SEARCH_RESULT_LIMIT;
  const setActiveIndex = (index: number) =>
    setActive({ query: trimmed, index });
  const revealTo = (next: number) =>
    setPaging({
      query: trimmed,
      shown: Math.max(SEARCH_RESULT_LIMIT, next),
    });

  const visible = React.useMemo(
    () => (isLocalSearch ? results.slice(0, shown) : results),
    [isLocalSearch, results, shown],
  );
  const canRevealMore = isLocalSearch
    ? results.length > visible.length
    : hasMore;

  const safeIndex =
    visible.length === 0
      ? -1
      : Math.min(Math.max(activeIndex, 0), visible.length - 1);

  const close = () => onOpenChange(false);
  const openResult = (date: string) => {
    close();
    router.push(ROUTES.APP.ENTRY(date) as Route);
  };

  const move = (delta: number) => {
    if (visible.length === 0) return;
    const next =
      (Math.max(safeIndex, 0) + delta + visible.length) % visible.length;
    setActiveIndex(next);
    window.requestAnimationFrame(() => {
      document
        .getElementById(`${listId}-option-${next}`)
        ?.scrollIntoView({ block: "nearest" });
    });
  };

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Home" && visible.length > 0) {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End" && visible.length > 0) {
      event.preventDefault();
      // Reveal the remaining local matches before jumping to the last one.
      if (canRevealMore) {
        if (isLocalSearch) revealTo(results.length);
        else loadMore();
      }
      setActiveIndex(Math.max(0, total - 1));
    } else if (event.key === "Enter" && safeIndex >= 0) {
      const result = visible[safeIndex];
      if (result) {
        event.preventDefault();
        openResult(result.date);
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" className="gap-0 overflow-hidden p-0">
        <DialogHeader className="sr-only">
          <DialogTitle>Search your diary</DialogTitle>
          <DialogDescription>
            Find a page by title, text, or date. Results stay on this device.
          </DialogDescription>
        </DialogHeader>

        <div className="border-border flex items-center gap-3 border-b py-3 pr-12 pl-4">
          <Search
            className="text-muted-foreground h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls={results.length > 0 ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={
              safeIndex >= 0 ? `${listId}-option-${safeIndex}` : undefined
            }
            aria-label="Search entries"
            placeholder="Search title, text, or date…"
            autoComplete="off"
            autoFocus
            enterKeyHint="search"
            className="text-foreground placeholder:text-muted-foreground h-10 w-full min-w-0 bg-transparent text-base outline-none md:text-sm"
          />
        </div>

        <p role="status" aria-live="polite" className="sr-only">
          {status === "loading"
            ? "Searching your diary."
            : status === "ready"
              ? `${results.length} ${results.length === 1 ? "page" : "pages"} found.`
              : ""}
        </p>

        <div className="max-h-[min(52dvh,24rem)] min-h-36 overflow-y-auto p-2">
          {status === "idle" && (
            <div className="flex h-36 flex-col items-center justify-center px-6 text-center">
              <Search
                className="text-muted-foreground/70 h-5 w-5"
                aria-hidden="true"
              />
              <p className="text-body-small text-foreground mt-3 font-medium">
                Search every page you have written
              </p>
              <p className="text-caption mt-1 max-w-[36ch]">
                Match a title, a phrase from the text, or a date like “Jul 1”.
              </p>
            </div>
          )}

          {status === "locked" && (
            <div className="flex h-36 flex-col items-center justify-center px-6 text-center">
              <Lock
                className="text-muted-foreground/70 h-5 w-5"
                aria-hidden="true"
              />
              <p className="text-body-small text-foreground mt-3 font-medium">
                Unlock your diary to search
              </p>
              <p className="text-caption mt-1 max-w-[36ch]">
                Search runs on this device after you unlock with your Diary
                Password.
              </p>
            </div>
          )}

          {status === "loading" && (
            <div className="space-y-1" aria-hidden="true">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="flex items-center gap-4 px-3 py-3">
                  <Skeleton className="h-3 w-20" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-2/5" />
                    <Skeleton className="h-3 w-4/5" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {status === "error" && (
            <div className="flex h-36 flex-col items-center justify-center px-6 text-center">
              <p className="text-body-small text-foreground font-medium">
                Search isn’t available right now
              </p>
              <p className="text-caption mt-1 max-w-[42ch]">
                {error || "Something went wrong while reading your journal."}
              </p>
              <button
                type="button"
                onClick={retry}
                className="border-border text-foreground hover:bg-secondary focus-visible:ring-ring mt-4 inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                Try again
              </button>
            </div>
          )}

          {status === "ready" && results.length === 0 && (
            <div className="flex h-36 flex-col items-center justify-center px-6 text-center">
              <p className="text-body-small text-foreground font-medium">
                {archiveSize === 0
                  ? "Nothing found on this device yet"
                  : `No pages match “${trimmed}”`}
              </p>
              <p className="text-caption mt-1 max-w-[42ch]">
                {archiveSize === 0 ? (
                  // Honest on a fresh device: a partial cache is not an empty
                  // diary. Only claim a match-free archive when pages exist here.
                  <>
                    Pages from the cloud may still be syncing to this device.
                    <button
                      type="button"
                      onClick={retry}
                      className="text-foreground focus-visible:ring-ring ml-1 underline underline-offset-4 focus-visible:ring-2 focus-visible:outline-none"
                    >
                      Check again
                    </button>
                  </>
                ) : (
                  "Try a shorter phrase, a different word, or a date."
                )}
              </p>
            </div>
          )}

          {status === "ready" && results.length > 0 && (
            <div>
              {/* The listbox must own its options directly: wrappers such as
                  <ul>/<li> or a generic <div> make the options grandchildren,
                  which is an ARIA required-children violation. "Show more"
                  stays a sibling, outside the listbox. */}
              <div
                id={listId}
                role="listbox"
                aria-label="Search results"
                className={cn(
                  "space-y-0.5 transition-opacity",
                  isFetching && "opacity-60",
                )}
              >
                {visible.map((result, index) => {
                  const active = index === safeIndex;
                  return (
                    <Link
                      key={result.date}
                      id={`${listId}-option-${index}`}
                      role="option"
                      aria-selected={active}
                      tabIndex={-1}
                      href={ROUTES.APP.ENTRY(result.date) as Route}
                      onClick={(event) => {
                        event.preventDefault();
                        openResult(result.date);
                      }}
                      onMouseEnter={() => setActiveIndex(index)}
                      className={cn(
                        "focus-visible:ring-ring flex items-start gap-4 rounded-md px-3 py-3 transition-colors focus-visible:ring-2 focus-visible:outline-none",
                        active ? "bg-secondary" : "hover:bg-secondary/60",
                      )}
                    >
                      <time
                        dateTime={result.date}
                        className="text-readout text-muted-foreground mt-0.5 w-24 shrink-0 tabular-nums"
                      >
                        {formatDisplayDate(result.date, {
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                          weekday: undefined,
                        })}
                      </time>
                      <span className="min-w-0 flex-1">
                        <span className="text-foreground block truncate text-sm font-medium">
                          {result.title}
                        </span>
                        {result.snippet && (
                          <span className="text-muted-foreground mt-0.5 line-clamp-2 block text-xs">
                            {result.snippet}
                          </span>
                        )}
                      </span>
                      <span className="text-readout text-muted-foreground mt-0.5 shrink-0 tabular-nums">
                        {result.wordCount}
                      </span>
                    </Link>
                  );
                })}
              </div>
              {canRevealMore && (
                <button
                  type="button"
                  onClick={() => {
                    if (isLocalSearch) {
                      revealTo(Math.min(shown + SEARCH_RESULT_LIMIT, total));
                    } else {
                      loadMore();
                    }
                  }}
                  className="border-border text-foreground hover:bg-secondary focus-visible:ring-ring mt-2 flex h-10 w-full items-center justify-center rounded-md border text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  Show more
                </button>
              )}
            </div>
          )}
        </div>

        <div className="border-border text-readout text-muted-foreground flex items-center justify-between gap-4 border-t px-4 py-2.5">
          <span className="hidden sm:inline">↑↓ move · ↵ open · esc close</span>
          <span className="sm:hidden">Tap a page to open</span>
          {status === "ready" && results.length > 0 && (
            <span className="tabular-nums">
              Showing {visible.length} of {total}
              {archiveSize !== null && archiveSize > results.length
                ? ` (${archiveSize} pages on this device)`
                : ""}
            </span>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
