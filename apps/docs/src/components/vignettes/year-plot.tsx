"use client";

import * as React from "react";
import type { PlotDay } from "./sample-year";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const MOOD_LABEL: Record<number, string> = {
  1: "Low",
  2: "Quiet",
  3: "Even",
  4: "Good",
  5: "Radiant",
};

interface YearPlotProps {
  /** One year of sample entries, oldest first. */
  year: PlotDay[];
}

/**
 * A year of entries plotted like a sky survey: one column per week, one row
 * per weekday, gold nodes sized and shaded by mood. Hover or keyboard to read
 * a day in the margin; months run along the top with tick marks.
 */
export function YearPlot({ year }: YearPlotProps) {
  const now = year[year.length - 1]!;
  const [active, setActive] = React.useState<string | null>(null);

  const entries = year.filter((day) => day.count > 0);
  const averageMood =
    entries.length > 0
      ? entries.reduce((sum, day) => sum + (day.mood ?? 0), 0) / entries.length
      : null;

  // Group into weeks (columns of 7, Sunday first).
  const weeks: PlotDay[][] = [];
  for (let i = 0; i < year.length; i += 7) {
    weeks.push(year.slice(i, i + 7));
  }

  // Month labels sit above the first column of each new month.
  const monthTicks: { index: number; label: string }[] = [];
  weeks.forEach((week, index) => {
    const first = week[0]!;
    const month = Number(first.date.slice(5, 7));
    const prev = index > 0 ? weeks[index - 1]![0]!.date.slice(5, 7) : null;
    if (String(month).padStart(2, "0") !== prev) {
      monthTicks.push({ index, label: MONTHS[month - 1]! });
    }
  });

  const onGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const currentIndex = active
      ? year.findIndex((day) => day.date === active)
      : -1;
    const lastWritten = (() => {
      for (let i = year.length - 1; i >= 0; i--) if (year[i]!.count > 0) return i;
      return 0;
    })();
    let next = currentIndex < 0 ? lastWritten : currentIndex;
    if (event.key === "ArrowRight") next = Math.min(year.length - 1, next + 7);
    if (event.key === "ArrowLeft") next = Math.max(0, next - 7);
    if (event.key === "ArrowUp") next = Math.max(0, next - 1);
    if (event.key === "ArrowDown") next = Math.min(year.length - 1, next + 1);
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = year.length - 1;
    setActive(year[next]!.date);
  };

  const activeDay = active ? year.find((day) => day.date === active) : null;
  const readout = activeDay ?? now;

  return (
    <div className="border-border bg-card text-foreground relative w-full rounded-lg border p-4 sm:p-5">
      <style>{YEAR_PLOT_STYLE}</style>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-readout text-muted-foreground m-0">
            A year of entries{" "}
            <span className="max-sm:hidden">· sample data</span>
          </p>
          <p className="text-foreground mt-1 text-title tabular-nums">
            {entries.length.toLocaleString("en-US")}{" "}
            <span className="text-muted-foreground text-body-small font-normal">
              days kept
            </span>
          </p>
        </div>
        <div className="text-right">
          <p className="text-readout text-muted-foreground m-0">Mean reading</p>
          <p className="text-accent mt-1 font-serif text-xl font-semibold tabular-nums">
            {averageMood ? averageMood.toFixed(1) : "—"}
            <span className="text-muted-foreground text-readout ml-1">/5</span>
          </p>
        </div>
      </div>

      {/* Margin readout: the highlighted day, announced politely. */}
      <p
        aria-live="polite"
        className="text-readout border-border mt-4 flex flex-wrap items-center gap-x-2 border-t pt-3 text-muted-foreground"
      >
        <span className="text-foreground">{readout.date}</span>
        <span aria-hidden="true">/</span>
        <span>{WEEKDAYS[new Date(`${readout.date}T00:00:00Z`).getUTCDay()]}</span>
        <span aria-hidden="true">/</span>
        <span className={readout.mood ? "text-foreground" : undefined}>
          {readout.mood ? MOOD_LABEL[readout.mood] : "not written"}
        </span>
        {readout.count > 0 ? (
          <>
            <span aria-hidden="true">/</span>
            <span className="tabular-nums">
              {readout.wordCount.toLocaleString("en-US")} words
            </span>
          </>
        ) : null}
      </p>

      <div className="mt-3 overflow-hidden">
        {/* Month ticks */}
        <div aria-hidden="true" className="relative ml-7 hidden h-4 sm:block">
          <div className="flex h-full gap-[3px]">
            {weeks.map((_, index) => {
              const tick = monthTicks.find((m) => m.index === index);
              return (
                <div
                  key={index}
                  className="relative min-w-0 flex-1 basis-0"
                >
                  {tick ? (
                    <span className="text-readout text-muted-foreground absolute top-0 left-0 text-[0.5625rem]">
                      {tick.label}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex items-start gap-2">
          <div
            aria-hidden="true"
            className="flex flex-col justify-between pt-[1px] pb-[1px]"
          >
            {WEEKDAYS.map((day, index) => (
              <span
                key={day}
                className="text-readout text-muted-foreground grid h-3.5 items-center text-[0.5625rem]"
              >
                {index % 2 === 1 ? day.slice(0, 1) : " "}
              </span>
            ))}
          </div>

          <div
            role="group"
            tabIndex={0}
            aria-label="Plotted year. Use the arrow keys to read a day; Home and End jump to the first and last day."
            onKeyDown={onGridKeyDown}
            onFocus={() => setActive((prev) => prev ?? now.date)}
            onBlur={() => setActive(null)}
            className="focus-visible:ring-ring flex min-w-0 flex-1 gap-[3px] rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-offset-4"
          >
            {weeks.map((week, weekIndex) => (
              <div key={weekIndex} className="flex min-w-0 flex-1 basis-0 flex-col gap-[3px]">
                {Array.from({ length: 7 }).map((_, dayIndex) => {
                  const day = week[dayIndex];
                  if (!day) {
                    return (
                      <span
                        key={dayIndex}
                        aria-hidden="true"
                        className="aspect-square w-full"
                      />
                    );
                  }
                  const level = day.mood ?? 0;
                  const isActive = active === day.date;
                  return (
                    <span
                      key={day.date}
                      data-level={level}
                      data-active={isActive ? "true" : undefined}
                      style={
                        level
                          ? { animationDelay: `${weekIndex * 9}ms` }
                          : undefined
                      }
                      title={`${day.date} — ${
                        level ? MOOD_LABEL[level] : "not written"
                      }`}
                      onMouseEnter={() => setActive(day.date)}
                      onMouseLeave={() => setActive(null)}
                      className={cnNode(level, isActive)}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div
        aria-hidden="true"
        className="border-border mt-4 flex items-center justify-between gap-3 border-t pt-3"
      >
        <span className="flex items-center gap-1.5">
          {[1, 2, 3, 4, 5].map((level) => (
            <span
              key={level}
              className="bg-accent h-1.5 w-1.5 rounded-full"
              style={{ opacity: 0.28 + level * 0.18 }}
            />
          ))}
        </span>
        <p className="text-readout text-muted-foreground m-0">
          Brighter = higher mood
        </p>
      </div>

    </div>
  );
}

/** Node classes: unwritten days are hairline ticks; written days are gold. */
function cnNode(level: number, active: boolean): string {
  const base =
    "year-node relative block aspect-square w-full min-w-[3px] rounded-[2px] transition-[transform,opacity] duration-150";
  if (level === 0) {
    return `${base} border border-grid bg-transparent`;
  }
  return `${base} ${
    active ? "outline outline-2 outline-offset-1 outline-accent" : ""
  }`;
}

const YEAR_PLOT_STYLE = `
  .year-node[data-level="1"] { background-color: color-mix(in oklch, var(--accent), transparent 82%); }
  .year-node[data-level="2"] { background-color: color-mix(in oklch, var(--accent), transparent 66%); }
  .year-node[data-level="3"] { background-color: color-mix(in oklch, var(--accent), transparent 48%); }
  .year-node[data-level="4"] { background-color: color-mix(in oklch, var(--accent), transparent 28%); }
  .year-node[data-level="5"] { background-color: var(--accent); }
  @media (prefers-reduced-motion: no-preference) {
    .year-node[data-level]:not([data-level="0"]) {
      animation: year-node-in 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .year-node[data-level]:not([data-level="0"]):hover,
    .year-node[data-active="true"] {
      transform: scale(1.5);
    }
  }
  @keyframes year-node-in {
    from { opacity: 0; transform: scale(0.4); }
    to { opacity: 1; transform: scale(1); }
  }
`;
