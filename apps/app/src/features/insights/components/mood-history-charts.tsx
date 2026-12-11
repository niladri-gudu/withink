"use client";

import { Popover, PopoverContent, PopoverTrigger } from "@withink/ui/popover";
import { cn } from "@withink/utils";

import { MOOD_LABELS } from "@/lib/moods";

interface MoodHistoryChartsProps {
  distribution: Record<number, number>;
  average: number | null;
  monthlyAverages: {
    month: string;
    averageMood: number | null;
    count: number;
  }[];
}

/** Highest rating first: rating 5 (Radiant) down to rating 1 (Low). */
const MOOD_LADDER = [...MOOD_LABELS]
  .reverse()
  .map((label, index) => ({ rating: 5 - index, label }));

/** Horizontal mood bars — one hue ladder, measured against the total logged. */
function MoodDistribution({
  distribution,
  average,
}: Pick<MoodHistoryChartsProps, "distribution" | "average">) {
  const totalMoodsLogged = Object.values(distribution).reduce(
    (sum, val) => sum + val,
    0,
  );
  const share = (count: number) =>
    totalMoodsLogged === 0 ? 0 : Math.round((count / totalMoodsLogged) * 100);

  if (totalMoodsLogged === 0) {
    return (
      <p className="text-body-small text-muted-foreground">
        No moods logged yet. Pick a mood while writing and the distribution
        will take shape here.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {MOOD_LADDER.map(({ rating, label }) => {
        const count = distribution[rating] || 0;
        const pct = share(count);
        return (
          <div
            key={rating}
            className="grid grid-cols-[5.5rem_1fr_3.5rem] items-center gap-3"
          >
            <span className="text-body-small text-foreground">{label}</span>
            <span className="bg-secondary relative h-2 overflow-hidden rounded-full">
              <span
                aria-hidden="true"
                className="bg-mood-3 absolute inset-y-0 left-0 rounded-full"
                style={{ width: `${pct}%`, backgroundColor: moodColor(rating) }}
              />
            </span>
            <span className="text-readout text-muted-foreground text-right tabular-nums">
              {pct}%{" "}
              <span className="text-muted-foreground/70">({count})</span>
            </span>
          </div>
        );
      })}
      <p className="text-caption border-border border-t pt-2.5">
        Average{" "}
        <span className="text-foreground font-mono text-sm tabular-nums">
          {average ?? "—"}
        </span>{" "}
        across {totalMoodsLogged} {totalMoodsLogged === 1 ? "reading" : "readings"}
      </p>
    </div>
  );
}

/** Six-month baseline: one plotted trace on axis rules, no fill gradients. */
function MoodTrace({ monthlyAverages }: Pick<MoodHistoryChartsProps, "monthlyAverages">) {
  const svgWidth = 520;
  const svgHeight = 176;
  const paddingX = 36;
  const paddingY = 18;
  const plotWidth = svgWidth - 2 * paddingX;
  const plotHeight = svgHeight - 2 * paddingY;
  const span = Math.max(monthlyAverages.length - 1, 1);

  const points = monthlyAverages.map((m, index) => {
    const x = paddingX + (index * plotWidth) / span;
    const moodVal = m.averageMood ?? 3;
    const y = svgHeight - paddingY - ((moodVal - 1) * plotHeight) / 4;
    return { ...m, x, y, hasData: m.averageMood !== null };
  });

  const activePoints = points.filter((point) => point.hasData);
  const linePath = activePoints
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");

  const yFor = (level: number) =>
    svgHeight - paddingY - ((level - 1) * plotHeight) / 4;

  const summary = activePoints.length
    ? activePoints
        .map((point) => `${monthLabel(point.month)} ${point.averageMood}`)
        .join(", ")
    : "No months with moods yet";

  if (activePoints.length === 0) {
    return (
      <p className="text-body-small text-muted-foreground">
        Not enough mood data to plot a baseline. A few more logged moods will
        draw the trace.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-readout text-muted-foreground">
        Avg mood by month: {summary}
      </p>
      <p className="sr-only">
        Scale from 1, {MOOD_LABELS[0]}, at the bottom to 5, {MOOD_LABELS[4]},
        at the top.
      </p>
      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        role="img"
        aria-label={`Average mood for the last six months: ${summary}`}
        className="h-auto w-full select-none overflow-visible"
      >
        {/* Axis rules for each mood level */}
        {[1, 2, 3, 4, 5].map((level) => {
          const y = yFor(level);
          return (
            <g key={level}>
              <line
                x1={paddingX}
                y1={y}
                x2={svgWidth - paddingX}
                y2={y}
                className={level === 3 ? "stroke-meridian" : "stroke-grid"}
                strokeWidth={1}
              />
              <text
                x={paddingX - 10}
                y={y + 3}
                textAnchor="end"
                className="fill-tick font-mono text-[9px] tabular-nums"
              >
                {level}
              </text>
            </g>
          );
        })}

        {linePath && (
          <path
            d={linePath}
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-accent"
          />
        )}

        {points.map((point) => (
          <g key={point.month}>
            {point.hasData ? (
              <Popover>
                <PopoverTrigger asChild>
                  <g
                    role="button"
                    tabIndex={0}
                    aria-label={`${monthLabel(point.month)}: average mood ${point.averageMood} across ${point.count} entries`}
                    className="cursor-pointer rounded-sm focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <circle cx={point.x} cy={point.y} r={13} className="fill-transparent" />
                    <circle
                      cx={point.x}
                      cy={point.y}
                      r={5}
                      strokeWidth={2}
                      className="fill-background stroke-accent"
                    />
                    <circle cx={point.x} cy={point.y} r={1.75} className="fill-accent" />
                  </g>
                </PopoverTrigger>
                <PopoverContent side="top" className="w-48">
                  <p className="text-readout text-muted-foreground">
                    {monthTitle(point.month)}
                  </p>
                  <p className="text-foreground mt-1.5 text-body-small">
                    Average mood{" "}
                    <span className="font-mono font-medium tabular-nums">
                      {point.averageMood}
                    </span>
                  </p>
                  <p className="text-caption">
                    {point.count} {point.count === 1 ? "entry" : "entries"}
                  </p>
                </PopoverContent>
              </Popover>
            ) : (
              <circle
                cx={point.x}
                cy={yFor(3)}
                r={1.5}
                className="fill-tick opacity-40"
              />
            )}
            <text
              x={point.x}
              y={svgHeight - 2}
              textAnchor="middle"
              className={cn(
                "font-mono text-[9px] uppercase",
                point.hasData ? "fill-muted-foreground" : "fill-tick opacity-60",
              )}
            >
              {monthLabel(point.month)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function MoodHistoryCharts({
  distribution,
  average,
  monthlyAverages,
}: MoodHistoryChartsProps) {
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-10">
      <div className="space-y-4">
        <h3 className="text-title text-foreground">Distribution</h3>
        <MoodDistribution distribution={distribution} average={average} />
      </div>
      <div className="border-border space-y-4 border-t pt-8 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10">
        <h3 className="text-title text-foreground">Six-month baseline</h3>
        <MoodTrace monthlyAverages={monthlyAverages} />
      </div>
    </div>
  );
}

/** The ladder's hue token, resolved per rating (1 ember → 5 star gold). */
function moodColor(rating: number): string {
  return `var(--mood-${rating})`;
}

function monthLabel(monthStr: string): string {
  const [y, m] = monthStr.split("-").map(Number);
  return new Date(y!, m! - 1, 1).toLocaleDateString("en-US", { month: "short" });
}

function monthTitle(monthStr: string): string {
  const [y, m] = monthStr.split("-").map(Number);
  return new Date(y!, m! - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}
