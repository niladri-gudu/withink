import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ROUTES } from "@/constants/routes";
import { LOCAL_FIRST_ENABLED } from "@/config/local-first";
import {
  getRequestCalendarEntries,
  getRequestEncryptionSettings,
  getRequestEntitlements,
  getRequestEntryStats,
  getRequestNotebooks,
  getRequestSession,
} from "@/lib/request-cache";
import { computeCurrentStreak } from "@/lib/utils/date";
import { getViewerToday } from "@/lib/viewer-today";
import { EntriesPageShell } from "@/features/journal/components/entries-page-shell";
import { JournalService } from "@/features/journal/services/journal-service";

export const metadata: Metadata = {
  title: "Reflections Timeline",
  description: "Browse and search through your past journal entries.",
};

interface EntriesPageProps {
  searchParams: Promise<{
    /** Deep-linkable notebook scope (from /notebooks card clicks). */
    notebook?: string;
    /** Legacy-account search phrase (ZK queries stay client-only). */
    q?: string;
    /** Mood 1–5. */
    mood?: string;
    /** all | week | month */
    time?: string;
  }>;
}

export default async function EntriesPage({ searchParams }: EntriesPageProps) {
  const session = await getRequestSession();
  if (!session) {
    redirect(ROUTES.AUTH.LOGIN);
  }

  const {
    notebook: notebookParam,
    q: searchParam,
    mood: moodParam,
    time: timeParam,
  } = await searchParams;

  const today = await getViewerToday();

  // 2. Resolve the encryption flag first (request-memoized — the app layout
  //    already read the same settings). ZK accounts read the archive from
  //    IndexedDB, so the unbounded calendar/stats/entries Mongo reads are
  //    skipped entirely; non-ZK accounts keep the server path.
  // The on-device `withink-zk` hint (set by ProfileSeeder) lets a known ZK
  // browser skip the encryption-settings Redis read entirely, so navigation
  // never waits on it. Without the hint we read the settings.
  const zkHint = !!(await cookies()).get("withink-zk")?.value;
  const accountEncrypted = zkHint
    ? true
    : !!(await getRequestEncryptionSettings(session.user.id))
        ?.isClientEncrypted;
  // The rollout switch only affects the navigation reads; encrypted content
  // is still rendered/decrypted on the client either way.
  const useLocalFirst = accountEncrypted && LOCAL_FIRST_ENABLED;

  const [entriesData, stats, calendarEntries, entitlements, notebooks] =
    await Promise.all([
      accountEncrypted
        ? Promise.resolve(null)
        : JournalService.getEntriesPage(session.user.id, 1, 5, { today }),
      accountEncrypted
        ? Promise.resolve(null)
        : getRequestEntryStats(session.user.id),
      accountEncrypted
        ? Promise.resolve(null)
        : getRequestCalendarEntries(session.user.id),
      // Encrypted accounts read the plan and notebooks from the on-device
      // cache, so navigation never waits on these two server reads.
      useLocalFirst
        ? Promise.resolve(null)
        : getRequestEntitlements(session.user.id),
      useLocalFirst
        ? Promise.resolve(null)
        : getRequestNotebooks(session.user.id),
    ]);

  const calendar = calendarEntries ?? [];

  // 3. Compute current streak from the calendar's date list (sorted desc).
  //    For ZK accounts the shell derives this from the local timeline.
  const dates = calendar.map((entry) => entry.date);
  const currentStreak = computeCurrentStreak(dates, today);

  const streakData = {
    currentStreak,
    totalEntries: dates.length,
    totalWords: stats?.totalWords ?? 0,
    averageWords: stats?.averageWords ?? 0,
  };

  // The notebook param is honored only when it is a plausible id. Encrypted
  // accounts validate it against the local store once it loads; legacy
  // accounts validate it against the server list here.
  const initialNotebookFilter =
    notebookParam &&
    /^[a-f\d]{24}$/i.test(notebookParam) &&
    (!notebooks || notebooks.some((notebook) => notebook.id === notebookParam))
      ? notebookParam
      : "all";

  const initialSearch =
    typeof searchParam === "string" ? searchParam.trim().slice(0, 200) : "";
  const initialMoodFilter =
    moodParam && /^[1-5]$/.test(moodParam) ? moodParam : "all";
  const initialTimeFilter: "all" | "week" | "month" =
    timeParam === "week" || timeParam === "month" ? timeParam : "all";

  return (
    <EntriesPageShell
      // ZK accounts read the archive from IndexedDB (the shell derives the
      // calendar/streak locally), so no server rows are shipped or awaited.
      initialEntries={entriesData?.entries ?? []}
      initialTotal={entriesData?.total ?? 0}
      initialCalendarEntries={calendar}
      initialStreakData={streakData}
      localToday={today}
      accountEncrypted={accountEncrypted}
      backfillDays={entitlements?.backfillDays}
      notebooks={notebooks?.map((notebook) => ({
        id: notebook.id,
        name: notebook.name,
      }))}
      initialNotebookFilter={initialNotebookFilter}
      initialSearch={initialSearch}
      initialMoodFilter={initialMoodFilter}
      initialTimeFilter={initialTimeFilter}
    />
  );
}
