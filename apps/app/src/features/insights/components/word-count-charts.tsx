"use client";

import { Popover, PopoverContent, PopoverTrigger } from "@withink/ui/popover";

interface WordCountChartsProps {
  total: number;
  average: number;
  monthlyTotals: {
    month: string;
    totalWords: number;
    averageWords: number;
    count: number;
  }[];
}

/**
 * Writing volume as a plotted column field: average words per entry for each
 * of the last six months, on hairline axis rules. Every written column is a
 * real button (touch and keyboard), opening its month readout.
 */
export function WordCountCharts({
  total,
  average,
  monthlyTotals,
}: WordCountChartsProps) {
  const hasData = monthlyTotals.some((m) => m.count > 0);

  const chart = (() => {
    const svgWidth = 520;
    const svgHeight = 168;
    const paddingX = 40;
    const top = 12;
    const baseline = svgHeight - 22;
    const plotHeight = baseline - top;
    const plotWidth = svgWidth - 2 * paddingX;

    const maxAverage = Math.max(...monthlyTotals.map((m) => m.averageWords), 100);
    const yMax = Math.ceil(maxAverage / 100) * 100;
    const slot = plotWidth / Math.max(monthlyTotals.length, 1);
    const columnWidth = Math.min(28, slot * 0.42);

    const columns = monthlyTotals.map((m, index) => {
      const center = paddingX + slot * index + slot / 2;
      const height = m.averageWords > 0 ? (m.averageWords * plotHeight) / yMax : 0;
      return {
        ...m,
        center,
        top: baseline - height,
        height,
      };
    });

    const summary = monthlyTotals
      .filter((m) => m.count > 0)
      .map((m) => `${monthTitle(m.month)} ${m.averageWords}`)
      .join(", ");

    return {
      svgWidth,
      svgHeight,
      paddingX,
      top,
      baseline,
      plotHeight,
      yMax,
      columnWidth,
      columns,
      summary: summary || "No months with entries yet",
    };
  })();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <p className="text-readout text-muted-foreground">
          {total.toLocaleString()} words total / {average.toLocaleString()} avg per entry
        </p>
        <p className="text-caption">Average words per entry, last six months</p>
      </div>

      {!hasData ? (
        <p className="text-body-small text-muted-foreground border-border border-t py-6">
          No volume to plot yet. Once you write, each month&apos;s average will
          rise here.
        </p>
      ) : (
        <>
          <p className="sr-only">
            Average words per entry by month: {chart.summary}.
          </p>
          <svg
            viewBox={`0 0 ${chart.svgWidth} ${chart.svgHeight}`}
            role="img"
            aria-label={`Average words per entry by month: ${chart.summary}`}
            className="h-auto w-full select-none overflow-visible"
          >
            {/* Axis rules: baseline, mid, ceiling */}
            {[0, 0.5, 1].map((ratio) => {
              const y = chart.baseline - ratio * chart.plotHeight;
              return (
                <g key={ratio}>
                  <line
                    x1={chart.paddingX}
                    y1={y}
                    x2={chart.svgWidth - chart.paddingX}
                    y2={y}
                    strokeWidth={1}
                    className={ratio === 0 ? "stroke-meridian" : "stroke-grid"}
                  />
                  <text
                    x={chart.paddingX - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-tick font-mono text-[9px] tabular-nums"
                  >
                    {Math.round(chart.yMax * ratio)}
                  </text>
                </g>
              );
            })}

            {chart.columns.map((column) => (
              <g key={column.month}>
                {column.count > 0 ? (
                  <Popover>
                    <PopoverTrigger asChild>
                      <g
                        role="button"
                        tabIndex={0}
                        aria-label={`${monthTitle(column.month)}: ${column.averageWords} average words, ${column.totalWords.toLocaleString()} total across ${column.count} entries`}
                        className="cursor-pointer rounded-sm focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {/* Transparent full-height hit column for touch */}
                        <rect
                          x={column.center - chart.columnWidth / 2 - 8}
                          y={chart.top}
                          width={chart.columnWidth + 16}
                          height={chart.plotHeight}
                          className="fill-transparent"
                        />
                        {/* Measured column: a square gold head on a tinted body */}
                        <rect
                          x={column.center - chart.columnWidth / 2}
                          y={column.top}
                          width={chart.columnWidth}
                          height={Math.max(column.height, 2)}
                          className="fill-accent-soft stroke-accent"
                          strokeWidth={1}
                        />
                        <rect
                          x={column.center - chart.columnWidth / 2}
                          y={column.top}
                          width={chart.columnWidth}
                          height={2}
                          className="fill-accent"
                        />
                      </g>
                    </PopoverTrigger>
                    <PopoverContent side="top" className="w-48">
                      <p className="text-readout text-muted-foreground">
                        {monthTitle(column.month)}
                      </p>
                      <dl className="border-border mt-2 space-y-1 border-t pt-2">
                        <div className="flex justify-between gap-2">
                          <dt className="text-caption">Average</dt>
                          <dd className="text-foreground font-mono text-xs tabular-nums">
                            {column.averageWords.toLocaleString()}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-caption">Total</dt>
                          <dd className="text-foreground font-mono text-xs tabular-nums">
                            {column.totalWords.toLocaleString()}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-caption">Entries</dt>
                          <dd className="text-foreground font-mono text-xs tabular-nums">
                            {column.count}
                          </dd>
                        </div>
                      </dl>
                    </PopoverContent>
                  </Popover>
                ) : (
                  <rect
                    aria-hidden="true"
                    x={column.center - chart.columnWidth / 2}
                    y={chart.baseline - 1.5}
                    width={chart.columnWidth}
                    height={1.5}
                    className="fill-tick opacity-40"
                  />
                )}
                <text
                  x={column.center}
                  y={chart.svgHeight - 4}
                  textAnchor="middle"
                  className={
                    column.count > 0
                      ? "fill-muted-foreground font-mono text-[9px] uppercase"
                      : "fill-tick font-mono text-[9px] uppercase opacity-60"
                  }
                >
                  {monthLabel(column.month)}
                </text>
              </g>
            ))}
          </svg>
        </>
      )}
    </div>
  );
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
