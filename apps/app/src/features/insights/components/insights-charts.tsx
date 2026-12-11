"use client";

import type { InsightsPayload } from "../services/insights-compute";
import { ActivitySummaries } from "./activity-summaries";
import { CalendarHeatmap } from "./calendar-heatmap";
import { InsightBand } from "./insight-band";
import { MonthlyOverview } from "./monthly-overview";
import { MoodHistoryCharts } from "./mood-history-charts";
import { WordCountCharts } from "./word-count-charts";

/**
 * Bundles the below-fold, SVG-heavy insights visualizations so the dashboard
 * can lazy-load them as one async chunk. The header and stat readout above the
 * fold render immediately; these bands stream in afterward. All data is
 * already fetched by the dashboard (server-rendered with a client timezone
 * correction), so the wrapper is purely presentational — no fetching here.
 *
 * Each reading owns one band: heading, hairline, readout, then the plotted
 * instrument on the page itself. No plates, no nested cards.
 */
export function InsightsCharts({
  data,
  localToday,
}: {
  data: InsightsPayload;
  localToday: string;
}) {
  const {
    heatmap,
    moodStats,
    wordCountStats,
    activitySummaries,
    monthlyOverview,
  } = data;

  const moodTotal = Object.values(moodStats.distribution).reduce(
    (sum, count) => sum + count,
    0,
  );

  return (
    <div className="space-y-12">
      <InsightBand
        id="insight-sky"
        title="Reflection frequency"
        description="A month at a time. Each night you wrote is a star; open any one for its words and mood."
        readout={
          <>
            <span>365-day window</span>
            <span aria-hidden="true">/</span>
            <span>words per night</span>
          </>
        }
      >
        <CalendarHeatmap heatmap={heatmap} localToday={localToday} />
      </InsightBand>

      <InsightBand
        id="insight-mood"
        title="Emotional patterns"
        description="How your moods are distributed, and where your baseline has drifted over six months."
        readout={
          <>
            <span>
              {moodStats.average !== null
                ? `Average ${moodStats.average}`
                : "No average yet"}
            </span>
            <span aria-hidden="true">/</span>
            <span>
              {moodTotal} {moodTotal === 1 ? "reading" : "readings"}
            </span>
          </>
        }
      >
        <MoodHistoryCharts
          distribution={moodStats.distribution}
          average={moodStats.average}
          monthlyAverages={moodStats.monthlyAverages}
        />
      </InsightBand>

      <InsightBand
        id="insight-volume"
        title="Writing volume"
        description="Average words per entry, month by month, and the rhythm beneath it."
        readout={
          <>
            <span>{wordCountStats.total.toLocaleString()} words total</span>
            <span aria-hidden="true">/</span>
            <span>{wordCountStats.average.toLocaleString()} avg per entry</span>
          </>
        }
      >
        <div>
          <WordCountCharts
            total={wordCountStats.total}
            average={wordCountStats.average}
            monthlyTotals={wordCountStats.monthlyTotals}
          />
          <div className="border-border border-t pt-2">
            <ActivitySummaries
              mostActiveDayOfWeek={activitySummaries.mostActiveDayOfWeek}
              mostActiveTimeOfDay={activitySummaries.mostActiveTimeOfDay}
            />
          </div>
        </div>
      </InsightBand>

      <MonthlyOverview monthlyOverview={monthlyOverview} />
    </div>
  );
}

/**
 * Placeholder shown while the charts chunk streams in. Mirrors the bands'
 * footprint (heading, hairline, plot area) so nothing jumps on arrival.
 */
export function InsightsChartsSkeleton() {
  return (
    <div className="space-y-12" aria-hidden="true">
      {[280, 220, 200].map((height, index) => (
        <div key={index} className="space-y-5">
          <div className="space-y-3">
            <div className="bg-muted h-5 w-52 rounded-sm" />
            <div className="bg-muted/60 h-3.5 w-80 max-w-full rounded-sm" />
            <div className="bg-border h-px w-full" />
            <div className="bg-muted/60 h-2.5 w-48 rounded-sm" />
          </div>
          <div
            className="bg-muted/30 rounded-sm"
            style={{ height: `${height}px` }}
          />
        </div>
      ))}
    </div>
  );
}
