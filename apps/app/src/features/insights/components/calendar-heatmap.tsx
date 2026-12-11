"use client";

import { useMemo, useState, type ComponentPropsWithoutRef } from "react";
import Link from "next/link";
import { IconButton } from "@withink/ui/icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "@withink/ui/popover";
import { cn } from "@withink/utils";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { moodLabel } from "@/lib/moods";

interface HeatmapDay {
  date: string;
  count: number;
  wordCount: number;
  mood: number | null;
}

interface CalendarHeatmapProps {
  heatmap: HeatmapDay[];
  /** Viewer-local today, used to build entry links. */
  localToday: string;
}

/** Weekday heads, Sunday first (the grid's column order). */
const WEEKDAY_HEADS = [
  { text: "S", label: "Sunday" },
  { text: "M", label: "Monday" },
  { text: "T", label: "Tuesday" },
  { text: "W", label: "Wednesday" },
  { text: "T", label: "Thursday" },
  { text: "F", label: "Friday" },
  { text: "S", label: "Saturday" },
] as const;

/** Word-count thresholds for each plotted intensity step. */
const INTENSITY_STEPS = [100, 300, 600] as const;
const INTENSITY_LABELS = ["under 100", "100–300", "300–600", "600+"] as const;

/**
 * The night sky: one month of the year's writing as a field of plotted stars
 * on a hairline week grid. Every written night is tappable into a detail card
 * with its words, mood and an entry link — no hover-only tooltips, no
 * horizontal scroll, no min-width.
 */
export function CalendarHeatmap({ heatmap, localToday }: CalendarHeatmapProps) {
  const byDate = useMemo(() => {
    const map = new Map<string, HeatmapDay>();
    heatmap.forEach((day) => map.set(day.date, day));
    return map;
  }, [heatmap]);

  // Months covered by the data window (oldest → newest), used to bound paging.
  const months = useMemo(() => {
    if (!heatmap || heatmap.length === 0) return [];
    const keys = new Set(heatmap.map((day) => day.date.slice(0, 7)));
    return [...keys].sort();
  }, [heatmap]);

  const [monthIndex, setMonthIndex] = useState(() =>
    Math.max(0, months.length - 1),
  );

  // Data windows can shrink after a refetch; clamp back into range.
  const safeIndex = Math.min(monthIndex, Math.max(0, months.length - 1));
  const activeMonth = months[safeIndex];

  const daysInActiveMonth = useMemo(() => {
    if (!activeMonth) return [];
    const [year, month] = activeMonth.split("-").map(Number);
    const total = new Date(year!, month!, 0).getDate();
    const leading = new Date(year!, month! - 1, 1).getDay();
    const cells: (HeatmapDay | null)[] = Array(leading).fill(null);
    for (let day = 1; day <= total; day++) {
      const dateStr = `${activeMonth}-${String(day).padStart(2, "0")}`;
      cells.push(byDate.get(dateStr) ?? null);
    }
    return cells;
  }, [activeMonth, byDate]);

  if (!activeMonth || heatmap.length === 0) {
    return (
      <p className="text-body-small text-muted-foreground border-border border-t py-6">
        The sky is empty for now. Write a reflection and its night will appear
        here.
      </p>
    );
  }

  const monthName = monthNameFor(activeMonth);
  const monthDays = daysInActiveMonth.filter(Boolean) as HeatmapDay[];
  const writtenDays = monthDays.filter((day) => day.count > 0);
  const monthWords = writtenDays.reduce((sum, day) => sum + day.wordCount, 0);
  const readout = `${writtenDays.length} ${
    writtenDays.length === 1 ? "night written" : "nights written"
  } / ${monthWords.toLocaleString()} words`;

  return (
    <div className="space-y-5">
      {/* Month pager: the reading leads, the controls sit on its shoulders. */}
      <div className="flex items-center justify-between gap-3">
        <IconButton
          variant="outline"
          onClick={() => setMonthIndex((idx) => Math.max(0, idx - 1))}
          disabled={safeIndex === 0}
          aria-label={`Previous month (${safeIndex > 0 ? monthNameFor(months[safeIndex - 1]!) : "none"})`}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </IconButton>

        <div className="min-w-0 text-center">
          <p aria-live="polite" className="text-title text-foreground">
            {monthName}
          </p>
          <p className="text-readout text-muted-foreground mt-1">{readout}</p>
        </div>

        <IconButton
          variant="outline"
          onClick={() =>
            setMonthIndex((idx) => Math.min(months.length - 1, idx + 1))
          }
          disabled={safeIndex >= months.length - 1}
          aria-label={`Next month (${safeIndex < months.length - 1 ? monthNameFor(months[safeIndex + 1]!) : "none"})`}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </IconButton>
      </div>

      <div className="mx-auto w-full max-w-[26rem]">
        {/* Weekday heads */}
        <div
          aria-hidden="true"
          className="text-readout text-tick grid grid-cols-7 text-center"
        >
          {WEEKDAY_HEADS.map((day) => (
            <span key={day.label}>
              <span aria-hidden="true">{day.text}</span>
              <span className="sr-only">{day.label}</span>
            </span>
          ))}
        </div>
        <div aria-hidden="true" className="border-border mt-1.5 border-t" />

        {/* The sky grid: hairline cells, one plotted star per written night */}
        <div className="grid grid-cols-7 gap-px pt-px">
          {daysInActiveMonth.map((day, idx) => {
            if (!day) {
              return (
                <div
                  key={`empty-${idx}`}
                  aria-hidden="true"
                  className="aspect-square"
                />
              );
            }

            if (day.count === 0) {
              return (
                <div
                  key={day.date}
                  aria-hidden="true"
                  className="aspect-square bg-[linear-gradient(to_right,var(--grid)_1px,transparent_1px),linear-gradient(to_bottom,var(--grid)_1px,transparent_1px)] bg-[size:50%_50%]"
                >
                  <span className="text-tick block p-1 text-[0.5625rem] leading-none tabular-nums opacity-60 sm:p-1.5">
                    {Number(day.date.slice(8, 10))}
                  </span>
                </div>
              );
            }

            return (
              <Popover key={day.date}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label={`${formatFull(day.date)}: ${day.wordCount.toLocaleString()} words${
                      day.mood ? `, mood ${moodLabel(day.mood)}` : ""
                    }. View details.`}
                    className="group focus-visible:ring-ring focus-visible:ring-offset-background relative aspect-square cursor-pointer focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none"
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-1.5 grid place-items-center rounded-full transition-transform duration-200 group-hover:scale-90"
                      style={starStyle(day)}
                    />
                    <span
                      aria-hidden="true"
                      className="text-foreground absolute top-0 right-0 p-1 text-[0.5625rem] leading-none font-semibold tabular-nums sm:p-1.5"
                    >
                      {Number(day.date.slice(8, 10))}
                    </span>
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" className="w-60">
                  <DayDetail day={day} localToday={localToday} />
                </PopoverContent>
              </Popover>
            );
          })}
        </div>
      </div>

      {/* Legend: measured steps, in words per night */}
      <div className="text-readout text-muted-foreground flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
        <span aria-hidden="true">Words per night</span>
        <span className="sr-only">
          Intensity is measured in words written per night.
        </span>
        <span className="flex items-center gap-1.5">
          {INTENSITY_STEPS.map((threshold) => (
            <span
              key={threshold}
              aria-hidden="true"
              className="size-2.5 rounded-full"
              style={starStyle({ wordCount: threshold + 1, count: 1 })}
            />
          ))}
          <span className="sr-only">{INTENSITY_LABELS.join(", then ")}</span>
        </span>
        <span aria-hidden="true">Fewer → more</span>
      </div>
    </div>
  );
}

function DayDetail({
  day,
  localToday,
}: {
  day: HeatmapDay;
  localToday: string;
}) {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-readout text-muted-foreground">
          {formatShort(day.date)}
        </p>
        <p className="text-title text-foreground mt-1">
          {formatFull(day.date)}
        </p>
      </div>
      <dl className="border-border space-y-1.5 border-t pt-2.5">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-caption">Words</dt>
          <dd className="text-foreground font-mono text-sm tabular-nums">
            {day.wordCount.toLocaleString()}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-caption">Mood</dt>
          <dd
            className={cn(
              "text-sm",
              day.mood ? moodText(day.mood) : "text-muted-foreground",
            )}
          >
            {moodLabel(day.mood) ?? "Not logged"}
          </dd>
        </div>
      </dl>
      <Link
        href={
          `${ROUTES.APP.ENTRY(day.date)}?today=${localToday}` as unknown as ComponentPropsWithoutRef<
            typeof Link
          >["href"]
        }
        className="text-foreground text-body-small hover:text-accent-text inline-flex items-center gap-1.5 font-medium underline underline-offset-4"
      >
        Open this reflection
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </div>
  );
}

/**
 * Each night's star: an accent disc whose size, fill and halo scale with the
 * words written. Non-text contrast held by the hairline inset ring at the
 * faintest step.
 */
function starStyle(day: Pick<HeatmapDay, "wordCount" | "count">) {
  if (day.count === 0 || day.wordCount <= 0) {
    return undefined;
  }
  const wc = day.wordCount;
  const step =
    wc < INTENSITY_STEPS[0]
      ? 0
      : wc < INTENSITY_STEPS[1]
        ? 1
        : wc < INTENSITY_STEPS[2]
          ? 2
          : 3;
  const scale = 0.5 + step * 0.16;
  const glow =
    step >= 2 ? `, 0 0 0 ${step === 3 ? 3 : 2}px var(--accent-soft)` : "";
  const ring = step === 0 ? ", inset 0 0 0 1px var(--accent)" : "";
  return {
    transform: `scale(${scale})`,
    backgroundColor: "var(--accent)",
    opacity: 0.55 + step * 0.15,
    boxShadow: `0 0 0 1px var(--accent-soft)${glow}${ring}`,
  } as const;
}

function moodText(mood: number): string {
  return `text-mood-${mood}`;
}

function monthNameFor(monthKey: string): string {
  return new Date(
    Number(monthKey.slice(0, 4)),
    Number(monthKey.slice(5, 7)) - 1,
    1,
  ).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function formatShort(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function formatFull(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}
