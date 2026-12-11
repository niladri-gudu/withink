"use client";

import { useState } from "react";
import { Select } from "@withink/ui/select";

import { MOOD_LABELS } from "@/lib/moods";

interface MonthlyStat {
  month: string;
  totalWords: number;
  averageWords: number;
  averageMood: number | null;
  entryCount: number;
  moodDistribution: Record<number, number>;
}

interface MonthlyOverviewProps {
  monthlyOverview: Record<string, MonthlyStat>;
}

/** Highest rating first: rating 5 (Radiant) down to rating 1 (Low). */
const MOOD_LADDER = [...MOOD_LABELS]
  .reverse()
  .map((label, index) => ({ rating: 5 - index, label }));

function formatMonthTitle(monthStr: string): string {
  const [y, m] = monthStr.split("-").map(Number);
  return new Date(y!, m! - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}

/** The month in review: three readings, then the month's mood composition. */
export function MonthlyOverview({ monthlyOverview }: MonthlyOverviewProps) {
  // Latest month first; the selector starts there.
  const months = Object.keys(monthlyOverview).sort().reverse();
  const [selectedMonth, setSelectedMonth] = useState<string>(
    () => months[0] || "",
  );

  if (months.length === 0) {
    return (
      <p className="text-body-small text-muted-foreground">
        No months to review yet. Write for a day and this view fills in.
      </p>
    );
  }

  const stat =
    monthlyOverview[selectedMonth] ?? monthlyOverview[months[0]!]!;
  const totalMoodsInMonth = Object.values(stat.moodDistribution).reduce(
    (sum, val) => sum + val,
    0,
  );
  const percentage = (count: number) =>
    totalMoodsInMonth === 0 ? 0 : Math.round((count / totalMoodsInMonth) * 100);
  const monthTitle = formatMonthTitle(stat.month);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-h3 text-foreground">Month in review</h2>
          <p className="text-body-small text-muted-foreground">
            One month at a time, to see how a single stretch of days felt.
          </p>
        </div>
        <Select
          value={stat.month}
          onChange={(e) => setSelectedMonth(e.target.value)}
          aria-label="Select month"
          className="sm:w-[200px]"
        >
          {months.map((month) => (
            <option key={month} value={month}>
              {formatMonthTitle(month)}
            </option>
          ))}
        </Select>
      </div>

      <dl className="border-border grid grid-cols-3 border-y">
        <Reading
          label="Reflections"
          value={`${stat.entryCount}`}
          unit="days written"
        />
        <Reading
          label="Words"
          value={stat.totalWords.toLocaleString()}
          unit={`${stat.averageWords.toLocaleString()} avg / entry`}
          className="border-border/70 border-l"
        />
        <Reading
          label="Avg mood"
          value={stat.averageMood !== null ? `${stat.averageMood}` : "—"}
          unit={totalMoodsInMonth > 0 ? `${totalMoodsInMonth} logged` : "none logged"}
          className="border-border/70 border-l"
        />
      </dl>

      <div className="space-y-3">
        <h3 className="text-readout text-muted-foreground">
          Mood in {monthTitle}
        </h3>
        {totalMoodsInMonth > 0 ? (
          <ul className="space-y-2">
            {MOOD_LADDER.map(({ rating, label }) => {
              const count = stat.moodDistribution[rating] || 0;
              const pct = percentage(count);
              return (
                <li
                  key={rating}
                  className="grid grid-cols-[5.5rem_1fr_3.5rem] items-center gap-3"
                >
                  <span className="text-body-small text-foreground">{label}</span>
                  <span
                    className="bg-secondary relative h-2 overflow-hidden rounded-full"
                    role="img"
                    aria-label={`${label}: ${pct} percent, ${count} days`}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 rounded-full"
                      style={{ width: `${pct}%`, backgroundColor: moodColor(rating) }}
                    />
                  </span>
                  <span className="text-readout text-muted-foreground text-right tabular-nums">
                    {pct}%{" "}
                    <span className="text-muted-foreground/70">({count})</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-body-small text-muted-foreground">
            No moods were logged this month.
          </p>
        )}
      </div>
    </div>
  );
}

function Reading({
  label,
  value,
  unit,
  className = "",
}: {
  label: string;
  value: string;
  unit: string;
  className?: string;
}) {
  return (
    <div className={`py-4 pl-4 sm:py-5 sm:pl-5 ${className}`}>
      <dt className="text-readout text-muted-foreground">{label}</dt>
      <dd className="mt-2">
        <span className="text-foreground block font-mono text-xl leading-none font-medium tabular-nums sm:text-2xl">
          {value}
        </span>
        <span className="text-caption mt-1.5 block">{unit}</span>
      </dd>
    </div>
  );
}

function moodColor(rating: number): string {
  return `var(--mood-${rating})`;
}
