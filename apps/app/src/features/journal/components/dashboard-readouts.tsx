import Link from "next/link";
import { cn } from "@withink/utils";
import { ArrowUpRight } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { formatDisplayDate } from "@/lib/utils/date";

import type { DecryptedEntry } from "../services/journal-service";

export interface DashboardWeekDay {
  date: string;
  written: boolean;
  isToday: boolean;
}

interface DashboardReadoutsProps {
  /** The seven days ending today, oldest first. */
  week: DashboardWeekDay[];
  currentStreak: number;
  totalEntries: number;
  /** Today's entry before decryption (its word count is plaintext). */
  todayEntry: DecryptedEntry | null;
  totalWords: number;
}

function formatWords(words: number): string {
  if (words >= 10_000) return `${(words / 1000).toFixed(1)}k`;
  return words.toLocaleString("en-US");
}

function weekdayName(date: string): string {
  return formatDisplayDate(date, { weekday: "short" });
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-[var(--surface-pad)] py-4">
      <dt className="text-readout text-muted-foreground">{label}</dt>
      <dd className="text-foreground mt-1.5 font-serif text-[1.75rem] leading-none font-semibold tracking-[-0.02em] tabular-nums">
        {value}
      </dd>
    </div>
  );
}

/**
 * The instrument readout under today's plate: a seven-day week strip plotted
 * on a meridian rule, then a compact stat row (streak / entries / words) in
 * tabular numerals. Numbers are evidence, never a score.
 */
export function DashboardReadouts({
  week,
  currentStreak,
  totalEntries,
  todayEntry,
  totalWords,
}: DashboardReadoutsProps) {
  const writtenThisWeek = week.filter((day) => day.written).length;
  const wordsToday = todayEntry?.wordCount ?? 0;

  return (
    <section
      aria-label="Your week and record"
      className="border-border bg-card rounded-lg border"
    >
      {/* Week strip: the meridian rule with one node per day */}
      <div className="px-[var(--surface-pad)] pt-[var(--surface-pad)]">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-title text-foreground">Last seven days</h2>
          <span className="text-readout text-muted-foreground tabular-nums">
            {writtenThisWeek}/7 written
          </span>
        </div>

        <ol
          className="mt-5 grid grid-cols-7"
          aria-label="Days written in the last seven days"
        >
          {week.map((day) => {
            const weekday = weekdayName(day.date);
            return (
              <li key={day.date} className="flex flex-col items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    "text-readout",
                    day.written ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {weekday.slice(0, 1)}
                </span>

                <span className="relative flex h-5 w-full items-center justify-center">
                  {/* The hairline runs behind every node: the week's meridian */}
                  <span
                    aria-hidden="true"
                    className="bg-meridian absolute inset-x-0 top-1/2 h-px"
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative block rounded-full",
                      day.written
                        ? "bg-accent ring-background h-2.5 w-2.5 ring-4"
                        : "border-tick bg-card h-2 w-2 border",
                      day.isToday && !day.written && "border-accent",
                    )}
                  />
                </span>

                <span
                  className={cn(
                    "text-readout tabular-nums",
                    day.isToday ? "text-accent-text" : "text-muted-foreground",
                  )}
                >
                  {day.date.split("-")[2]}
                </span>
                <span className="sr-only">
                  {weekday}
                  {day.isToday ? ", today" : ""}:{" "}
                  {day.written ? "entry written" : "no entry"}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="border-border mx-[var(--surface-pad)] mt-[var(--surface-pad)] border-t" />

      <div className="flex flex-wrap items-end justify-between gap-x-6">
        <dl className="border-border grid min-w-0 flex-1 grid-cols-3 divide-x">
          <Stat
            label="Streak"
            value={`${currentStreak} ${currentStreak === 1 ? "day" : "days"}`}
          />
          <Stat label="Entries" value={totalEntries.toLocaleString("en-US")} />
          <Stat label="Words today" value={formatWords(wordsToday)} />
        </dl>

        <Link
          href={ROUTES.APP.ENTRIES}
          className="text-readout text-muted-foreground hover:text-foreground focus-visible:ring-ring mr-[var(--surface-pad)] mb-4 inline-flex items-center gap-1 rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          Timeline
          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          <span className="sr-only"> — open all entries</span>
        </Link>
      </div>

      <p className="text-helper border-border mx-[var(--surface-pad)] border-t pt-3 pb-4">
        {currentStreak > 0
          ? "Streaks are a quiet record, never a demand."
          : "The streak begins with any page. There is no schedule to keep."}
        {totalWords > 0 && ` ${formatWords(totalWords)} words written in all.`}
      </p>
    </section>
  );
}
