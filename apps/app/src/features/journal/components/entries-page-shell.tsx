"use client";

import {
  useCallback,
  useEffect,
  useId,
  useState,
  type ComponentPropsWithoutRef,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@withink/ui/button";
import { Plus } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { PageHeader } from "@/features/app-shell/components/page-header";
import { useLocalPlan } from "@/features/profile/use-local-plan";

import {
  getCalendarEntriesAction,
  getStreakAndStatsAction,
  type CalendarEntry,
} from "../actions/entry-actions";
import { useLocalJournal } from "../hooks/use-local-journal";
import { useLocalNotebooks } from "../hooks/use-local-notebooks";
import type { DecryptedEntry } from "../services/journal-service";
import { EntriesCalendar } from "./entries-calendar";
import { EntriesControls, type TimeFilter } from "./entries-controls";
import { EntriesFolio } from "./entries-folio";
import { EntriesTimeline } from "./entries-timeline";

interface EntriesPageShellProps {
  initialEntries: DecryptedEntry[];
  initialTotal: number;
  initialCalendarEntries: CalendarEntry[];
  initialStreakData: {
    currentStreak: number;
    totalEntries: number;
    totalWords: number;
    averageWords: number;
  };
  localToday: string;
  accountEncrypted: boolean;
  /**
   * Viewer's plan backfill window (days); Infinity = unlimited. Omitted for
   * encrypted accounts, which read the cached plan locally instead.
   */
  backfillDays?: number;
  /** The viewer's notebooks (id + name), default first. Omitted for
   *  encrypted accounts (read from the IndexedDB notebook store). */
  notebooks?: { id: string; name: string }[];
  /** Notebook scope resolved server-side from ?notebook= (deep links). */
  initialNotebookFilter?: string;
  /**
   * Legacy-account deep links. Zero-knowledge accounts deliberately do not
   * restore a query from the URL: the URL is sent to the server on reload, and
   * a search phrase is still private writing metadata.
   */
  initialSearch?: string;
  initialMoodFilter?: string;
  initialTimeFilter?: "all" | "week" | "month";
}

export function EntriesPageShell({
  initialEntries,
  initialTotal,
  initialCalendarEntries,
  initialStreakData,
  localToday,
  accountEncrypted,
  backfillDays,
  notebooks,
  initialNotebookFilter = "all",
  initialSearch = "",
  initialMoodFilter = "all",
  initialTimeFilter = "all",
}: EntriesPageShellProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchInputId = useId();

  // Zero-knowledge accounts derive the calendar/streak from the local
  // timeline (progressive: cached data first, bulk pull in the background).
  // Non-ZK accounts keep the server-seeded values.
  const local = useLocalJournal(localToday);
  const isLocal = local.isLocal;

  // Local-first plan + notebooks for encrypted accounts: both paint from the
  // device cache and refresh in the background, so the archive never waits on
  // an entitlements/notebooks round-trip to render.
  // A missing prop means the route took the local-first path; a present prop
  // (legacy account, or the rollout flag switched off) wins.
  const useLocalPlanValues = backfillDays === undefined;
  const useLocalNotebookValues = notebooks === undefined;
  const localPlan = useLocalPlan();
  const localNotebooks = useLocalNotebooks(useLocalNotebookValues);
  const effectiveBackfillDays = useLocalPlanValues
    ? localPlan.backfillDays
    : (backfillDays ?? localPlan.backfillDays);
  const notebookList = useLocalNotebookValues
    ? localNotebooks.notebooks.map((notebook) => ({
        id: notebook.id,
        name: notebook.name,
      }))
    : (notebooks ?? []);
  const [serverCalendarEntries, setServerCalendarEntries] = useState<
    CalendarEntry[]
  >(initialCalendarEntries);
  const [serverStreakData, setServerStreakData] = useState(initialStreakData);
  const calendarEntries = isLocal
    ? local.calendarEntries
    : serverCalendarEntries;
  const streakData = isLocal ? local.streakData : serverStreakData;

  // Search + filters live at the page level so the sticky controls bar can sit
  // above both the calendar (phones) and the timeline in one DOM flow.
  const [search, setSearch] = useState(accountEncrypted ? "" : initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [moodFilter, setMoodFilter] = useState<string>(initialMoodFilter);
  const [timeFilter, setTimeFilter] = useState<TimeFilter>(initialTimeFilter);
  const [notebookFilter, setNotebookFilter] = useState(initialNotebookFilter);

  // A deep link can name a notebook before the local store has loaded. Derive
  // the applied scope instead of correcting state in an effect: until the list
  // is known the requested scope stands; afterwards an unknown id degrades to
  // the unscoped timeline (the URL mirror below then drops it too).
  const notebookFilterKnown =
    notebookFilter === "all" ||
    !useLocalNotebookValues ||
    !localNotebooks.loaded ||
    notebookList.some((notebook) => notebook.id === notebookFilter);
  const appliedNotebookFilter = notebookFilterKnown ? notebookFilter : "all";

  // Mirror the view state into the URL (replace, no history spam) so a scoped
  // view stays deep-linkable, refresh-safe, and back-button-friendly. The
  // search phrase is only persisted for legacy accounts: a URL is sent to the
  // server on reload, and a ZK user's query is private metadata.
  useEffect(() => {
    const params = new URLSearchParams();
    if (appliedNotebookFilter !== "all") {
      params.set("notebook", appliedNotebookFilter);
    }
    if (moodFilter !== "all") params.set("mood", moodFilter);
    if (timeFilter !== "all") params.set("time", timeFilter);
    if (!accountEncrypted && debouncedSearch.trim()) {
      params.set("q", debouncedSearch.trim());
    }
    const qs = params.toString();
    router.replace(
      `${ROUTES.APP.ENTRIES}${qs ? `?${qs}` : ""}` as Parameters<
        typeof router.replace
      >[0],
      { scroll: false },
    );
  }, [
    appliedNotebookFilter,
    moodFilter,
    timeFilter,
    debouncedSearch,
    accountEncrypted,
    router,
  ]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
    }, 400);
    return () => {
      clearTimeout(handler);
    };
  }, [search]);

  const handleEntryDeleted = async () => {
    if (isLocal) {
      // The timeline already removed the entry from IndexedDB and its
      // in-memory cache; recompute the derived calendar/streak from it.
      await queryClient.invalidateQueries({ queryKey: ["local-journal"] });
      return;
    }

    // Re-fetch calendar dates and streak stats asynchronously
    const [resDates, resStats] = await Promise.all([
      getCalendarEntriesAction(),
      getStreakAndStatsAction(localToday),
    ]);

    if (resDates.success && resDates.data) {
      setServerCalendarEntries(resDates.data);
    }
    if (resStats.success && resStats.data) {
      setServerStreakData(resStats.data);
    }
  };

  const focusSearch = useCallback(() => {
    const field = document.getElementById(searchInputId);
    field?.focus();
    field?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [searchInputId]);

  // The header search icon and the mobile More "Search" row land on
  // /entries#entry-search. Focus the rail once layout exists, and again when
  // the hash changes while already on this page.
  useEffect(() => {
    const focusFromHash = () => {
      if (window.location.hash !== "#entry-search") return;
      window.setTimeout(focusSearch, 0);
    };
    focusFromHash();
    window.addEventListener("hashchange", focusFromHash);
    return () => window.removeEventListener("hashchange", focusFromHash);
  }, [focusSearch]);

  return (
    <div className="w-full space-y-8">
      <PageHeader
        runningHead="Entries"
        title="The"
        accent="timeline."
        description="Every day you wrote, kept in order and kept to yourself."
        today={localToday}
        action={
          <Button asChild className="h-11 w-full gap-2 sm:h-10 sm:w-auto">
            <Link
              href={
                `${ROUTES.APP.ENTRY(localToday)}?today=${localToday}${
                  notebookFilter !== "all" ? `&notebook=${notebookFilter}` : ""
                }` as unknown as ComponentPropsWithoutRef<typeof Link>["href"]
              }
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Today&apos;s page</span>
            </Link>
          </Button>
        }
      />

      {/* Phone-first: search rail → readout → month grid → timeline. CSS order
          keeps one DOM flow (good focus order) while at lg the instrument rail
          (month + record) returns to the left column and pins. */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] lg:gap-10">
        <div className="order-2 flex flex-col gap-6 lg:sticky lg:top-10 lg:z-10 lg:order-none">
          <EntriesFolio streakData={streakData} />
          <EntriesCalendar
            calendarEntries={calendarEntries}
            localToday={localToday}
            backfillDays={effectiveBackfillDays}
            onFind={focusSearch}
          />
        </div>

        <div className="order-1 min-w-0 lg:order-none">
          <div id="entry-search" className="scroll-mt-20">
            <EntriesControls
              search={search}
              onSearchChange={setSearch}
              timeFilter={timeFilter}
              onTimeFilterChange={setTimeFilter}
              moodFilter={moodFilter}
              onMoodFilterChange={setMoodFilter}
              notebookFilter={appliedNotebookFilter}
              onNotebookFilterChange={setNotebookFilter}
              notebooks={notebookList}
              searchInputId={searchInputId}
            />
          </div>
          <EntriesTimeline
            initialEntries={initialEntries}
            initialTotal={initialTotal}
            localToday={localToday}
            accountEncrypted={accountEncrypted}
            localWarming={local.isWarming}
            debouncedSearch={debouncedSearch}
            moodFilter={moodFilter}
            timeFilter={timeFilter}
            notebookFilter={appliedNotebookFilter}
            notebooks={notebookList}
            onEntryDeleted={handleEntryDeleted}
          />
        </div>
      </div>
    </div>
  );
}
