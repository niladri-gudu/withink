"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@withink/ui/button";
import { IconButton } from "@withink/ui/icon-button";
import { cn } from "@withink/utils";
import { ArrowRight, ChevronLeft, ChevronRight, Lock } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { MOOD_LABELS, moodLabel } from "@/lib/moods";
import { backfillWindowStart, formatDisplayDate } from "@/lib/utils/date";
import { UpgradeDialog } from "@/features/billing/components/upgrade-dialog";

import type { CalendarEntry } from "../actions/entry-actions";

interface EntriesCalendarProps {
  calendarEntries: CalendarEntry[];
  localToday: string;
  /** Viewer's plan backfill window (days); Infinity = unlimited. */
  backfillDays: number;
  /** Scroll to the controls' search field (the empty-state recovery). */
  onFind?: () => void;
  className?: string;
}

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

const WEEKDAY_NAMES = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const moodNodeClasses: Record<number, string> = {
  1: "bg-mood-1",
  2: "bg-mood-2",
  3: "bg-mood-3",
  4: "bg-mood-4",
  5: "bg-mood-5",
};

function formatBackfillWindow(days: number): string {
  if (!Number.isFinite(days)) return "unlimited";
  if (days >= 365) {
    const years = Math.round(days / 365);
    return `${years} ${years === 1 ? "year" : "years"}`;
  }
  return `${days} days`;
}

/**
 * The month, plotted. A dense instrument grid rather than a card wall: one
 * hairline per cell, written days marked by a mood-coloured node under the
 * numeral, today on a gold hairline. The resettable phone strip and the
 * desktop rail share this single composition.
 */
export function EntriesCalendar({
  calendarEntries,
  localToday,
  backfillDays,
  onFind,
  className,
}: EntriesCalendarProps) {
  const router = useRouter();

  // Rebuild lookup maps only when the underlying data changes (month
  // navigation re-renders many cells; don't rebuild these per cell).
  const entryMap = useMemo(() => {
    const map = new Map<string, CalendarEntry>();
    calendarEntries.forEach((entry) => {
      map.set(entry.date, entry);
    });
    return map;
  }, [calendarEntries]);

  // Oldest creatable date for the viewer's plan (null = unlimited, Pro).
  const windowStartStr = useMemo(
    () => backfillWindowStart(localToday, backfillDays),
    [localToday, backfillDays],
  );

  const [todayYear, todayMonth] = localToday.split("-").map(Number);
  const [currentYear, setCurrentYear] = useState(
    todayYear || new Date().getFullYear(),
  );
  const [currentMonth, setCurrentMonth] = useState(
    todayMonth !== undefined ? todayMonth - 1 : new Date().getMonth(),
  );
  // Gate #1 paywall: a sealed (out-of-window) empty day opens the upgrade
  // dialog — the dead cell becomes the upsell moment.
  const [backfillPaywallOpen, setBackfillPaywallOpen] = useState(false);

  const atCurrentMonth =
    currentYear > (todayYear || 0) ||
    (currentYear === (todayYear || 0) &&
      currentMonth >= (todayMonth !== undefined ? todayMonth - 1 : 0));

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((prev) => prev - 1);
    } else {
      setCurrentMonth((prev) => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (atCurrentMonth) return;
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((prev) => prev + 1);
    } else {
      setCurrentMonth((prev) => prev + 1);
    }
  };

  const goToToday = () => {
    setCurrentYear(todayYear || new Date().getFullYear());
    setCurrentMonth(todayMonth !== undefined ? todayMonth - 1 : 0);
  };

  // Ensure the grid always covers whole weeks (5–6 rows) for a stable height.
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const firstDayIndex = new Date(currentYear, currentMonth, 1).getDay();
  const calendarDays: (number | null)[] = [];
  for (let i = 0; i < firstDayIndex; i++) calendarDays.push(null);
  for (let d = 1; d <= daysInMonth; d++) calendarDays.push(d);
  while (calendarDays.length % 7 !== 0) calendarDays.push(null);

  const monthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, "0")}`;
  const writtenInMonth = calendarEntries.filter((entry) =>
    entry.date.startsWith(monthPrefix),
  ).length;

  // The backfill affordance appears when the current month holds the window
  // edge: show how far back the plan allows, and the way back to today.
  const windowStartDate =
    windowStartStr && windowStartStr.startsWith(monthPrefix)
      ? windowStartStr
      : null;
  const canBackfill =
    windowStartStr !== null && windowStartStr < localToday;

  const handleDayClick = (day: number) => {
    const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const hasEntry = entryMap.has(dateStr);
    const isFuture = dateStr > localToday;
    const isExpired = windowStartStr !== null && dateStr < windowStartStr;

    if (isFuture) return; // Locked future day

    if (isExpired && !hasEntry) {
      // Sealed past day → paywall moment (Gate #1).
      setBackfillPaywallOpen(true);
      return;
    }

    router.push(
      (ROUTES.APP.ENTRY(dateStr) +
        "?today=" +
        localToday +
        "&from=entries") as unknown as Parameters<typeof router.push>[0],
    );
  };

  return (
    <div className={cn("space-y-4", className)}>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        Showing {MONTH_NAMES[currentMonth]} {currentYear}
      </span>

      <div>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-title text-foreground">
              {MONTH_NAMES[currentMonth]}{" "}
              <span className="text-muted-foreground font-normal tabular-nums">
                {currentYear}
              </span>
            </h2>
            <p className="text-readout text-muted-foreground mt-1.5 tabular-nums">
              {writtenInMonth} {writtenInMonth === 1 ? "entry" : "entries"}
              {!atCurrentMonth && (
                <>
                  {" · "}
                  <button
                    type="button"
                    onClick={goToToday}
                    className="text-accent-text hover:text-foreground focus-visible:ring-ring rounded-xs underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:outline-none"
                  >
                    Back to today
                  </button>
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center">
            <IconButton
              variant="ghost"
              size="sm"
              onClick={handlePrevMonth}
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </IconButton>
            <IconButton
              variant="ghost"
              size="sm"
              onClick={handleNextMonth}
              disabled={atCurrentMonth}
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          </div>
        </div>

        <div className="border-border mt-3 border-t" />

        {/* Plotted grid: one hairline lattice, no per-cell cards */}
        <div className="grid grid-cols-7">
          {WEEKDAY_NAMES.map((name) => (
            <span
              key={name}
              aria-hidden="true"
              className="text-readout text-muted-foreground border-border border-b py-2 text-center"
            >
              {name.slice(0, 1)}
            </span>
          ))}

          {calendarDays.map((day, idx) => {
            if (day === null) {
              return (
                <span
                  key={`empty-${idx}`}
                  aria-hidden="true"
                  className="border-border aspect-square border-b"
                />
              );
            }

            const dateStr = `${monthPrefix}-${String(day).padStart(2, "0")}`;
            const dayEntry = entryMap.get(dateStr);
            const hasEntry = !!dayEntry;
            const isToday = dateStr === localToday;
            const isFuture = dateStr > localToday;
            const isExpired =
              windowStartStr !== null && dateStr < windowStartStr;
            const isSealed = isExpired && !hasEntry;
            const isClickable = !isFuture;
            const mood = dayEntry?.mood ?? null;

            const dayLabel = isFuture
              ? `Not yet available: ${dateStr}`
              : isSealed
                ? `Writing window ended before ${dateStr} — upgrade to write earlier`
                : hasEntry
                  ? `Open entry written on ${dateStr}${mood ? ` • ${moodLabel(mood)}` : ""}`
                  : `Write entry for ${dateStr}`;

            return (
              <button
                key={`day-${day}`}
                type="button"
                onClick={() => handleDayClick(day)}
                disabled={!isClickable}
                aria-label={dayLabel}
                aria-current={isToday ? "date" : undefined}
                className={cn(
                  "focus-visible:ring-ring relative flex aspect-square flex-col items-center justify-center gap-1 rounded-none border-b border-transparent transition-colors duration-150 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none",
                  "border-border",
                  idx % 7 !== 0 && "border-l",
                  isClickable && "cursor-pointer",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "font-serif text-[0.8125rem] leading-none tabular-nums transition-colors",
                    isToday &&
                      "text-accent-text underline decoration-accent/60 decoration-2 underline-offset-4",
                    !isToday &&
                      (hasEntry
                        ? "text-foreground font-medium"
                        : isSealed
                          ? "text-muted-foreground/40"
                          : isFuture
                            ? "text-muted-foreground/30"
                            : "text-muted-foreground"),
                  )}
                >
                  {day}
                </span>

                {hasEntry ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-1 w-1 rounded-full",
                      mood ? moodNodeClasses[mood] : "bg-accent",
                    )}
                  />
                ) : isSealed ? (
                  <Lock
                    aria-hidden="true"
                    className="text-muted-foreground/40 h-2.5 w-2.5"
                  />
                ) : (
                  <span aria-hidden="true" className="h-1 w-1" />
                )}
              </button>
            );
          })}
        </div>

        {/* Legend: a node per mood reading, on the same hairline structure */}
        <div className="text-readout text-muted-foreground mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {[1, 2, 3, 4, 5].map((value) => (
            <span key={value} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={cn("h-1.5 w-1.5 rounded-full", moodNodeClasses[value])}
              />
              {MOOD_LABELS[value - 1]}
            </span>
          ))}
        </div>
      </div>

      {/* Backfill affordance: the written window's edge, and recovery */}
      {canBackfill && (
        <div className="border-border border-t pt-3">
          <div className="flex items-start gap-2">
            <Lock
              aria-hidden="true"
              className="text-muted-foreground mt-0.5 h-3.5 w-3.5 shrink-0"
            />
            <div className="min-w-0 space-y-1">
              <p className="text-body-small text-foreground">
                <span className="text-readout text-muted-foreground mr-1.5">
                  Window
                </span>
                {windowStartDate
                  ? `Opens ${formatDisplayDate(windowStartDate, { month: "short", day: "numeric" })}`
                  : `${formatBackfillWindow(backfillDays)} back`}
                {" · "}
                entries older than this are read-only.
              </p>
              <button
                type="button"
                onClick={() => setBackfillPaywallOpen(true)}
                className="text-accent-text hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1 rounded-xs text-[0.8125rem] font-semibold underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:outline-none"
              >
                Extend the window
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {onFind && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onFind}
          className="text-muted-foreground hover:text-foreground -ml-2 gap-1.5"
        >
          Find an old entry by text
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Button>
      )}

      <UpgradeDialog
        open={backfillPaywallOpen}
        onOpenChange={setBackfillPaywallOpen}
        reason="backfill"
      />

    </div>
  );
}
