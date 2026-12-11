"use client";

import {
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ComponentType,
} from "react";
import Link from "next/link";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Button } from "@withink/ui/button";
import { IconButton } from "@withink/ui/icon-button";
import { Skeleton } from "@withink/ui/skeleton";
import { cn } from "@withink/utils";
import {
  Angry,
  ChevronLeft,
  ChevronRight,
  FolderInput,
  Frown,
  Meh,
  SearchX,
  Smile,
  SmilePlus,
  Trash2,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";

import { ROUTES } from "@/constants/routes";
import { moodLabel } from "@/lib/moods";
import { formatDisplayDate } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MoveEntryDialog } from "@/features/notebooks/components/move-entry-dialog";

import {
  deleteEntryAction,
  getEntriesListAction,
} from "../actions/entry-actions";
import {
  diaryCacheService,
  filterLocalTimeline,
} from "../services/diary-cache-service";
import type { DecryptedEntry } from "../services/journal-service";
import { journalSyncService } from "../services/journal-sync-service";
import type { TimeFilter } from "./entries-controls";

interface EntriesTimelineProps {
  initialEntries: DecryptedEntry[];
  initialTotal: number;
  localToday: string;
  /** Server-derived: whether this account uses client-side encryption. */
  accountEncrypted: boolean;
  /** True while the initial background pull is filling an empty local cache. */
  localWarming?: boolean;
  /** Page-level filter state (owned by EntriesPageShell). */
  debouncedSearch: string;
  moodFilter: string;
  timeFilter: TimeFilter;
  /** "all" or a notebook id (owned by EntriesPageShell). */
  notebookFilter: string;
  /** The viewer's notebooks for meta-row labels (only when > 1). */
  notebooks: { id: string; name: string }[];
  onEntryDeleted?: () => void;
}

const moodIcons: Record<number, ComponentType<{ className?: string }>> = {
  1: Angry,
  2: Frown,
  3: Meh,
  4: Smile,
  5: SmilePlus,
};

const moodColors: Record<number, string> = {
  1: "text-mood-1 bg-mood-1-bg border-mood-1-border",
  2: "text-mood-2 bg-mood-2-bg border-mood-2-border",
  3: "text-mood-3 bg-mood-3-bg border-mood-3-border",
  4: "text-mood-4 bg-mood-4-bg border-mood-4-border",
  5: "text-mood-5 bg-mood-5-bg border-mood-5-border",
};

const LIMIT = 5;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function monthKey(date: string): string {
  return date.slice(0, 7);
}

function monthHeading(date: string): string {
  const [year, month] = date.split("-").map(Number);
  if (!year || !month) return date;
  return `${MONTH_NAMES[month - 1] ?? ""} ${year}`;
}

function weekdayAbbrev(date: string): string {
  return formatDisplayDate(date, { weekday: "short" });
}

function getSnippet(
  text: string,
  query: string,
  maxLength: number = 200,
): string {
  if (!query || !query.trim()) {
    return text.length > maxLength ? text.substring(0, maxLength) + "…" : text;
  }
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index === -1) {
    return text.length > maxLength ? text.substring(0, maxLength) + "…" : text;
  }

  if (index < maxLength / 3) {
    return text.length > maxLength ? text.substring(0, maxLength) + "…" : text;
  }

  const start = Math.max(0, index - Math.floor(maxLength / 3));
  const end = Math.min(text.length, start + maxLength);

  let snippet = text.substring(start, end);
  if (start > 0) snippet = "…" + snippet;
  if (end < text.length) snippet = snippet + "…";

  return snippet;
}

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query || !query.trim()) return <>{text}</>;
  const trimmedQuery = query.trim();

  const escapeRegExp = (str: string) => {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  };

  const parts = text.split(new RegExp(`(${escapeRegExp(trimmedQuery)})`, "gi"));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === trimmedQuery.toLowerCase() ? (
          <mark
            key={i}
            className="bg-accent-soft text-foreground rounded-xs px-0.5"
          >
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

/**
 * The observations timeline. Entries hang off a single meridian rule; each
 * day opens with its numeral and weekday in the left column, and months open
 * with a dated heading above them. All fetching, pagination, delete/move and
 * the background ZK cache sync are unchanged.
 */
export function EntriesTimeline({
  initialEntries,
  initialTotal,
  localToday,
  accountEncrypted,
  localWarming = false,
  debouncedSearch,
  moodFilter,
  timeFilter,
  notebookFilter,
  notebooks,
  onEntryDeleted,
}: EntriesTimelineProps) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const { isClientEncrypted, masterKey } = useEncryption();

  // Any page-level filter change restarts pagination from the first page.
  // (Render-time adjustment per the React docs — no cascading effect.)
  const [prevFilters, setPrevFilters] = useState({
    search: debouncedSearch,
    moodFilter,
    timeFilter,
    notebookFilter,
  });
  if (
    prevFilters.search !== debouncedSearch ||
    prevFilters.moodFilter !== moodFilter ||
    prevFilters.timeFilter !== timeFilter ||
    prevFilters.notebookFilter !== notebookFilter
  ) {
    setPrevFilters({
      search: debouncedSearch,
      moodFilter,
      timeFilter,
      notebookFilter,
    });
    setPage(1);
  }

  const [deleteDate, setDeleteDate] = useState<string | null>(null);
  const [moveDate, setMoveDate] = useState<string | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState({ current: 0, total: 0 });

  // Background Cache Sync Hook
  // Deferred to idle time (requestIdleCallback with a timeout fallback) so it
  // never competes with the page's first paint / search, throttled to at most
  // once per 5 minutes per session, and only runs for encrypted (ZK) users.
  const syncRanAtRef = useRef(0);
  const syncScheduledRef = useRef(false);
  useEffect(() => {
    if (!isClientEncrypted || !masterKey) return;

    const runSync = async () => {
      setIsSyncing(true);
      // Throttle progress updates to ~2/sec so background cache sync doesn't
      // re-render the whole timeline list on every completed chunk.
      let lastUpdate = 0;
      try {
        await diaryCacheService.syncDiaryCache(
          masterKey,
          localToday,
          (curr, tot) => {
            const now = Date.now();
            if (now - lastUpdate < 500 && curr < tot) return;
            lastUpdate = now;
            setSyncProgress({ current: curr, total: tot });
          },
        );
        // Invalidate query to trigger visual updates
        queryClient.invalidateQueries({ queryKey: ["entries"] });
        queryClient.invalidateQueries({ queryKey: ["local-journal"] });
      } catch (err) {
        console.error("Local cache sync error:", err);
      } finally {
        setIsSyncing(false);
      }
    };

    const schedule = () => {
      syncScheduledRef.current = false;
      const now = Date.now();
      if (now - syncRanAtRef.current < 5 * 60 * 1000) return;
      syncRanAtRef.current = now;
      void runSync();
    };

    if (syncScheduledRef.current) return;
    syncScheduledRef.current = true;
    let idleId = 0;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    if ("requestIdleCallback" in window) {
      idleId = window.requestIdleCallback(() => schedule(), { timeout: 3000 });
    } else {
      timerId = setTimeout(schedule, 2000);
    }
    return () => {
      if ("cancelIdleCallback" in window && idleId) {
        window.cancelIdleCallback(idleId);
      }
      if (timerId !== null) clearTimeout(timerId);
      syncScheduledRef.current = false;
    };
  }, [isClientEncrypted, masterKey, localToday, queryClient]);

  // Fetch updated page list using react-query (supporting fast local search for ZK mode)
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: [
      "entries",
      {
        page,
        search: debouncedSearch,
        moodFilter,
        timeFilter,
        notebookFilter,
        localToday,
        isClientEncrypted,
        isUnlocked: !!masterKey,
      },
    ],
    queryFn: async () => {
      if (isClientEncrypted && masterKey) {
        // Fetch and decrypt metadata directly from browser cache (no network overhead!)
        const cacheRead =
          await diaryCacheService.getLocalCacheTimelineWithStatus(masterKey);
        if (!cacheRead.ok) {
          // An unreadable database is NOT an empty diary. Throwing puts the
          // query into its error state so the recovery row renders.
          throw new Error("The on-device archive could not be read.");
        }
        const cached = cacheRead.value;

        // Filter against the FULL decrypted text so search matches words
        // anywhere in an entry, not just the preview snippet, plus
        // human-readable date forms ("Jul 1", "July 4, 2026").
        const filtered = filterLocalTimeline(cached, {
          moodFilter: moodFilter === "all" ? "all" : Number(moodFilter),
          timeFilter,
          search: debouncedSearch,
          notebookFilter,
          localToday,
        });

        // Paginate locally
        const startIndex = (page - 1) * LIMIT;
        const paginated = filtered.slice(startIndex, startIndex + LIMIT);

        return {
          entries: paginated.map((item) => ({
            ...item,
            id: item.date,
            userId: "",
            contentHtml: "",
            contentText: item.snippet,
            contentJson: {},
            createdAt: new Date(item.updatedAt),
            updatedAt: new Date(item.updatedAt),
          })) as unknown as DecryptedEntry[],
          total: filtered.length,
        };
      }

      // Default behavior for unencrypted users: remote search API call
      const res = await getEntriesListAction(page, LIMIT, {
        search: debouncedSearch || undefined,
        mood: moodFilter === "all" ? null : Number(moodFilter),
        timeFilter,
        today: localToday,
        notebookId: notebookFilter !== "all" ? notebookFilter : undefined,
      });

      if (!res.success || !res.data) {
        throw new Error(res.error || "Failed to fetch entries");
      }

      return res.data;
    },
    initialData: () => {
      const isDefaultState =
        page === 1 &&
        !debouncedSearch &&
        moodFilter === "all" &&
        timeFilter === "all" &&
        notebookFilter === "all";
      // Only trust the server-provided page when the account does NOT use
      // client-side encryption — otherwise these are ciphertext blobs, not
      // displayable titles.
      if (isDefaultState && !accountEncrypted) {
        return {
          entries: initialEntries,
          total: initialTotal,
        };
      }
      return undefined;
    },
    placeholderData: keepPreviousData,
  });

  const entries = data?.entries ?? [];
  const total = data?.total ?? 0;

  // ZK accounts have no displayable server page: until the local decrypted
  // cache resolves, show skeletons instead of an (incorrect) empty state.
  // Show skeletons while reading local, and also while the first background
  // pull is filling an empty cache — never the "no entries" empty state.
  const awaitingLocalCache =
    accountEncrypted &&
    // A failed read is not "still loading": without this guard the undefined
    // query data keeps the skeleton branch mounted forever and the recovery
    // row below can never render.
    !isError &&
    (!data || (localWarming && data.entries.length === 0));

  const deleteMutation = useMutation({
    mutationFn: (date: string) => deleteEntryAction(date),
    onSuccess: async (res, date) => {
      if (res.success) {
        if (isClientEncrypted) {
          await diaryCacheService.deleteLocalMetadata(date);
        }
        toast.success(`Entry for ${formatDisplayDate(date)} deleted.`);
        setDeleteDate(null);
        onEntryDeleted?.();

        // Adjust page if we deleted the last item on this page
        if (entries.length === 1 && page > 1) {
          setPage((p) => p - 1);
        }

        queryClient.invalidateQueries({ queryKey: ["entries"] });
        queryClient.invalidateQueries({ queryKey: ["local-journal"] });
      } else {
        toast.error(res.error || "Failed to delete entry.");
      }
    },
    onError: (err) => {
      const message =
        err instanceof Error ? err.message : "An unexpected error occurred.";
      toast.error(message);
    },
  });

  const handleDelete = async (date: string) => {
    deleteMutation.mutate(date);
  };

  const deletingEntry =
    deleteMutation.isPending && deleteMutation.variables
      ? deleteMutation.variables
      : null;

  const totalPages = Math.ceil(total / LIMIT);
  const scopedNotebook =
    notebookFilter !== "all"
      ? notebooks.find((n) => n.id === notebookFilter)
      : undefined;

  return (
    <div className="relative">
      {/* Background Syncing Progress Indicator */}
      {isSyncing && syncProgress.total > 0 && (
        <p
          role="status"
          className="text-readout text-muted-foreground mb-4 flex items-center gap-2 select-none"
        >
          <span
            aria-hidden="true"
            className="bg-accent h-1.5 w-1.5 animate-pulse rounded-full"
          />
          Syncing local archive — {syncProgress.current} / {syncProgress.total}
        </p>
      )}

      {/* Background fetching rides on the controls' own hairline rather than
          drawing a second rule nine pixels below it. */}
      {isFetching && (
        <div
          className="absolute inset-x-0 -top-px h-px overflow-hidden"
          aria-hidden="true"
        >
          <motion.div
            className="bg-accent h-px w-1/3"
            initial={{ x: "-100%" }}
            animate={{ x: "300%" }}
            transition={{ repeat: Infinity, duration: 1.4, ease: "easeInOut" }}
          />
        </div>
      )}

      {awaitingLocalCache ? (
        <div className="space-y-0" aria-busy="true">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="border-border grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-4 border-b py-5"
            >
              <div className="space-y-1.5">
                <Skeleton className="h-6 w-7" />
                <Skeleton className="h-3 w-6" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-5 w-3/5" />
                <Skeleton className="h-4 w-full" />
              </div>
            </div>
          ))}
        </div>
      ) : isError ? (
        // A failed read is not an empty diary and not a failed search:
        // nothing was deleted, and the user can safely retry.
        <div role="alert" className="px-2 py-16 text-center sm:px-6">
          <SearchX
            className="text-muted-foreground mx-auto h-5 w-5"
            aria-hidden="true"
          />
          <h2 className="text-h2 text-foreground mx-auto mt-3 max-w-[24ch]">
            Your archive couldn&apos;t be opened
          </h2>
          <p className="text-body-small text-muted-foreground mx-auto mt-2 max-w-[46ch]">
            Entries on this device couldn&apos;t be read. Nothing has been
            deleted.
          </p>
          <Button
            type="button"
            className="mt-6 h-10"
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        </div>
      ) : entries.length === 0 ? (
        !scopedNotebook &&
        !debouncedSearch &&
        timeFilter === "all" &&
        moodFilter === "all" ? (
          // A genuinely empty diary is not a failed search. Welcome instead.
          <div className="relative isolate overflow-hidden px-2 py-16 text-center sm:px-6">
            <div
              aria-hidden="true"
              className="observation-field absolute inset-0 -z-10 opacity-70"
            />
            <p className="text-readout text-muted-foreground">The first page</p>
            <h2 className="text-h2 text-foreground mx-auto mt-3 max-w-[24ch]">
              No entries yet
            </h2>
            <p className="text-body-small text-muted-foreground mx-auto mt-2 max-w-[44ch]">
              The streak begins with any page. Today&apos;s page will be the
              first.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
              <Button asChild className="h-10">
                <Link
                  href={
                    `${ROUTES.APP.ENTRY(localToday)}?today=${localToday}&from=entries` as unknown as ComponentPropsWithoutRef<
                      typeof Link
                    >["href"]
                  }
                >
                  Write today&apos;s entry
                </Link>
              </Button>
              <Link
                href={`${ROUTES.APP.SETTINGS}#data-export`}
                className="text-caption text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
              >
                Download a copy of your journal
              </Link>
            </div>
          </div>
        ) : scopedNotebook &&
          !debouncedSearch &&
          timeFilter === "all" &&
          moodFilter === "all" ? (
          // Scoped empty state: this notebook simply has no pages yet.
          <div className="relative isolate overflow-hidden px-2 py-16 text-center sm:px-6">
            <div
              aria-hidden="true"
              className="observation-field absolute inset-0 -z-10 opacity-70"
            />
            <p className="text-readout text-muted-foreground">
              Notebook · empty
            </p>
            <h2 className="text-h2 text-foreground mx-auto mt-3 max-w-[22ch]">
              {scopedNotebook.name} is waiting for its first page
            </h2>
            <p className="text-body-small text-muted-foreground mx-auto mt-2 max-w-[44ch]">
              Nothing has been filed here yet. Today is a fine day to start it.
            </p>
            <Button asChild className="mt-6 h-10">
              <Link
                href={
                  `${ROUTES.APP.ENTRY(localToday)}?today=${localToday}&notebook=${notebookFilter}` as unknown as ComponentPropsWithoutRef<
                    typeof Link
                  >["href"]
                }
              >
                Write today&apos;s entry here
              </Link>
            </Button>
          </div>
        ) : (
          <div className="px-2 py-16 text-center sm:px-6">
            <SearchX
              className="text-muted-foreground mx-auto h-5 w-5"
              aria-hidden="true"
            />
            <h2 className="text-h2 text-foreground mx-auto mt-3 max-w-[22ch]">
              Nothing matches that reading
            </h2>
            <p className="text-body-small text-muted-foreground mx-auto mt-2 max-w-[46ch]">
              Try a shorter search, or widen the time range and mood. Older
              entries are still in the archive.
            </p>
          </div>
        )
      ) : (
        <ol aria-label="Entries, newest first">
          <AnimatePresence initial={false} mode="popLayout">
            {entries.map((entry, index) => {
              const MoodIcon = entry.mood ? moodIcons[entry.mood] : null;
              const previous = index > 0 ? entries[index - 1] : undefined;
              const startsMonth =
                !previous || monthKey(previous.date) !== monthKey(entry.date);
              const day = entry.date.split("-")[2];
              const notebookName = entry.notebookId
                ? notebooks.find((n) => n.id === entry.notebookId)?.name
                : undefined;

              return (
                <motion.li
                  key={entry.date}
                  layout="position"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="border-border border-b"
                >
                  {startsMonth && (
                    <h3 className="text-readout text-muted-foreground flex items-center gap-2.5 pt-8 pb-3">
                      <span aria-hidden="true" className="bg-accent h-px w-5" />
                      {monthHeading(entry.date)}
                    </h3>
                  )}

                  <div className="group relative grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-4 py-5">
                    {/* Left column: the day, plotted against the meridian */}
                    <div className="relative flex flex-col items-end pt-0.5">
                      <span
                        aria-hidden="true"
                        className={cn(
                          "bg-border absolute left-[calc(100%+0.5rem)] w-px",
                          startsMonth ? "top-0 -bottom-5" : "-top-5 -bottom-5",
                        )}
                      />
                      <span
                        aria-hidden="true"
                        className="bg-accent border-background absolute top-[0.6875rem] left-[calc(100%+0.5rem)] h-2 w-2 -translate-x-1/2 rounded-full border-2"
                      />
                      <time
                        dateTime={entry.date}
                        className="text-foreground font-serif text-[1.625rem] leading-none font-semibold tracking-[-0.03em] tabular-nums"
                      >
                        {day}
                      </time>
                      <span className="text-readout text-muted-foreground mt-1.5">
                        {weekdayAbbrev(entry.date)}
                      </span>
                    </div>

                    {/* Main column: readout, title, excerpt, actions */}
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-readout text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span className="tabular-nums">
                            {entry.wordCount}{" "}
                            {entry.wordCount === 1 ? "word" : "words"}
                          </span>
                          {notebooks.length > 1 &&
                            notebookFilter === "all" &&
                            notebookName && (
                              <>
                                <span
                                  aria-hidden="true"
                                  className="bg-border h-3 w-px"
                                />
                                <span className="max-w-[12rem] truncate">
                                  {notebookName}
                                </span>
                              </>
                            )}
                          {entry.mood && MoodIcon && (
                            <>
                              <span
                                aria-hidden="true"
                                className="bg-border h-3 w-px"
                              />
                              <span
                                className={cn(
                                  "flex items-center gap-1 rounded-full border px-1.5 py-0.5",
                                  moodColors[entry.mood],
                                )}
                              >
                                <MoodIcon className="h-3 w-3" />
                                {moodLabel(entry.mood)}
                              </span>
                            </>
                          )}
                        </div>

                        {/* Actions: visible icons → confirm Dialog (the one
                            app-wide destructive convention; no hover-reveal). */}
                        <div className="-mt-1 -mr-1 flex shrink-0 items-center">
                          {notebooks.length > 1 && (
                            <IconButton
                              variant="ghost"
                              size="sm"
                              aria-label={`Move entry on ${formatDisplayDate(entry.date)} to another notebook`}
                              title="Move to notebook"
                              className="text-muted-foreground hover:text-foreground"
                              onClick={() => setMoveDate(entry.date)}
                            >
                              <FolderInput
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
                            </IconButton>
                          )}
                          <IconButton
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete entry on ${formatDisplayDate(entry.date)}`}
                            title="Delete entry"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => setDeleteDate(entry.date)}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </IconButton>
                        </div>
                      </div>

                      <h4 className="mt-1.5">
                        <Link
                          href={
                            `${ROUTES.APP.ENTRY(entry.date)}?today=${localToday}&from=entries` as unknown as ComponentPropsWithoutRef<
                              typeof Link
                            >["href"]
                          }
                          className="text-foreground hover:text-accent-text focus-visible:ring-ring line-clamp-1 rounded-md font-serif text-lg font-semibold tracking-[-0.01em] transition-colors focus-visible:ring-2 focus-visible:outline-none sm:text-xl"
                        >
                          {entry.title ? (
                            <Highlight
                              text={entry.title}
                              query={debouncedSearch}
                            />
                          ) : (
                            "Untitled Entry"
                          )}
                        </Link>
                      </h4>

                      <p className="text-journal text-muted-foreground mt-1.5 line-clamp-2 max-w-[68ch] text-[0.9375rem] leading-normal">
                        {entry.contentText ? (
                          <Highlight
                            text={getSnippet(
                              entry.contentText,
                              debouncedSearch,
                            )}
                            query={debouncedSearch}
                          />
                        ) : (
                          "This entry is waiting for your next reflection."
                        )}
                      </p>
                    </div>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <span className="text-readout text-muted-foreground tabular-nums">
            Page {page} / {totalPages} · {total} entries
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              aria-label="Previous page"
              className="h-10 cursor-pointer gap-1 sm:h-9"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Prev
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label="Next page"
              className="h-10 cursor-pointer gap-1 sm:h-9"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}

      {/* Delete confirmation — one convention for every destructive action */}
      <ConfirmDialog
        open={deleteDate !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteDate(null);
        }}
        title="Delete this reflection?"
        description={
          <>
            The entry written for{" "}
            <span className="text-foreground font-semibold">
              {deleteDate ? formatDisplayDate(deleteDate) : ""}
            </span>{" "}
            will be permanently erased. This cannot be undone.
          </>
        }
        pending={deletingEntry !== null}
        onConfirm={() => {
          if (deleteDate) void handleDelete(deleteDate);
        }}
      />

      {/* Move-to-notebook (shared dialog). ZK accounts pull right after so
          the local metadata cache learns the new filing. */}
      <MoveEntryDialog
        open={moveDate !== null}
        onOpenChange={(open) => {
          if (!open) setMoveDate(null);
        }}
        date={moveDate ?? ""}
        notebooks={notebooks}
        currentNotebookId={entries.find((e) => e.date === moveDate)?.notebookId}
        onMoved={() => {
          if (isClientEncrypted && masterKey) {
            void journalSyncService.requestSync(masterKey);
          }
        }}
      />
    </div>
  );
}
