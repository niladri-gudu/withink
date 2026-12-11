import { cookies } from "next/headers";

import { getRequestEncryptionSettings } from "@/lib/request-cache";
import { addDays, computeCurrentStreak } from "@/lib/utils/date";
import { JournalService } from "@/features/journal/services/journal-service";

import { DashboardHeroLocal } from "./dashboard-hero-local";
import { DashboardHeroSkeleton } from "./dashboard-hero-skeleton";
import { DashboardReadouts, type DashboardWeekDay } from "./dashboard-readouts";
import { TodayObservation } from "./today-observation";
import { YesterdayBanner } from "./yesterday-banner";

export { DashboardHeroSkeleton };

interface DashboardHeroProps {
  userId: string;
  today: string;
  yesterday: string;
}

/** The seven days ending on today, oldest first — the week strip. */
function buildWeek(today: string, dates: Set<string>): DashboardWeekDay[] {
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, index - 6);
    return { date, written: dates.has(date), isToday: date === today };
  });
}

/**
 * Above-the-fold dashboard content (yesterday note + today's observation
 * plate + the stat readout row).
 *
 * ZK accounts read today/yesterday, the week, and the streak from IndexedDB;
 * non-ZK accounts keep the server reads. Either way the page header streams
 * first and the hero paints as soon as its data resolves.
 */
export async function DashboardHero({
  userId,
  today,
  yesterday,
}: DashboardHeroProps) {
  // The on-device `withink-zk` hint skips the Redis settings read entirely for
  // a known ZK browser, so the hero streams without waiting on it.
  const zkHint = !!(await cookies()).get("withink-zk")?.value;
  const accountEncrypted = zkHint
    ? true
    : !!(await getRequestEncryptionSettings(userId))?.isClientEncrypted;
  if (accountEncrypted) {
    return <DashboardHeroLocal today={today} yesterday={yesterday} />;
  }

  const [todayEntry, yesterdayEntry, dates] = await Promise.all([
    JournalService.getEntryForDate(userId, today, today),
    JournalService.getEntryForDate(userId, yesterday, today),
    JournalService.getEntryDates(userId),
  ]);

  const dateSet = new Set(dates);
  const currentStreak = computeCurrentStreak(dates, today);
  const yesterdayWritten = !!yesterdayEntry;
  // The server path has no per-entry word read; the local path passes the
  // all-time total (the copy uses it only as a magnitude).
  const totalWords = 0;

  return (
    <>
      {/* Yesterday's missed reflection — calm, dismissible, client-owned */}
      {!yesterdayWritten && (
        <YesterdayBanner
          yesterday={yesterday}
          today={today}
          hasAnyEntries={dates.length > 0}
        />
      )}

      {/* Today's observation plate (decrypts its own fields post-mount) */}
      <TodayObservation entry={todayEntry} today={today} />

      <DashboardReadouts
        week={buildWeek(today, dateSet)}
        currentStreak={currentStreak}
        totalEntries={dates.length}
        todayEntry={todayEntry}
        totalWords={totalWords}
      />
    </>
  );
}
