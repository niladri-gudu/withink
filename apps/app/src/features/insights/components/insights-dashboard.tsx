"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { Button } from "@withink/ui/button";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/features/app-shell/components/page-header";
import { useLocalJournal } from "@/features/journal/hooks/use-local-journal";

import { getInsightsAction } from "../actions/insights-actions";
import {
  computeInsights,
  type InsightsPayload,
} from "../services/insights-compute";

interface InsightsDashboardProps {
  /** Server-aggregated payload; `null` for zero-knowledge local mode. */
  initialData: InsightsPayload | null;
  localToday: string;
  /** Timezone offset used for the server-rendered (cached) computation. */
  ssrTzOffset?: number;
  /**
   * Zero-knowledge accounts compute the identical payload from their
   * decrypted local timeline and never wait on the server.
   */
  localMode?: boolean;
}

const subscribeToNothing = () => () => {};

function getClientTimezoneOffset(): number {
  return new Date().getTimezoneOffset();
}

// The below-fold visualizations (heatmap, traces, monthly overview) are the
// SVG-heavy part of the page. Load them as one async chunk so the header and
// stat readout above the fold render first.
const InsightsCharts = dynamic(
  () =>
    import("./insights-charts").then((m) => ({ default: m.InsightsCharts })),
  {
    loading: () => <InsightsChartsSkeleton />,
    ssr: true,
  },
);
const InsightsChartsSkeleton = dynamic(
  () =>
    import("./insights-charts").then((m) => ({
      default: m.InsightsChartsSkeleton,
    })),
  { ssr: true },
);

const HEADER_COPY = {
  runningHead: "Insights",
  title: "Private",
  accent: "insights.",
  description:
    "A calm, private reading of your writing patterns and moods. These statistics remain entirely local to your account.",
} as const;

export function InsightsDashboard({
  initialData,
  localToday,
  ssrTzOffset = 0,
  localMode = false,
}: InsightsDashboardProps) {
  const [data, setData] = useState<InsightsPayload | null>(initialData);
  const [isLoading, setIsLoading] = useState(false);

  // Use the cookie offset for SSR, then the device offset on the client without
  // a setState-in-effect cascade. The local aggregation only renders once the
  // key is in memory, so this never causes a hydration mismatch.
  const tzOffset = useSyncExternalStore(
    subscribeToNothing,
    getClientTimezoneOffset,
    () => ssrTzOffset,
  );

  // Legacy (server) accounts: refresh only when the client timezone differs
  // from the one used at SSR (first visit before the tz cookie is set, or a
  // tz change mid-session). Local accounts recompute synchronously instead.
  useEffect(() => {
    if (localMode) return;
    const clientTz = new Date().getTimezoneOffset();
    if (clientTz !== ssrTzOffset) {
      async function adjustTimezone() {
        setIsLoading(true);
        try {
          const res = await getInsightsAction(localToday, clientTz);
          if (res.success && res.data) {
            setData(res.data);
          }
        } catch (e) {
          console.error("Failed to fetch timezone-adjusted insights", e);
          toast.error("Couldn't adjust insights for your timezone", {
            description: "Showing the times as they were written.",
          });
        } finally {
          setIsLoading(false);
        }
      }
      adjustTimezone();
    }
  }, [localMode, localToday, ssrTzOffset]);

  // Local-first path: the same pure aggregation over the decrypted timeline.
  const local = useLocalJournal(localToday);
  const localData = useMemo(() => {
    if (!localMode) return null;
    return computeInsights(
      local.timeline.map((entry) => ({
        date: entry.date,
        wordCount: entry.wordCount,
        mood: entry.mood,
        createdAt: entry.createdAt,
      })),
      localToday,
      tzOffset,
    );
  }, [localMode, local.timeline, localToday, tzOffset]);

  // A ZK account's local data is readable only once the key is in memory; the
  // page sits behind the lock overlay before that, so show a skeleton rather
  // than a truthful-but-empty set of zeroed stats.
  const localWaiting =
    localMode &&
    (!local.isLocal ||
      local.isLoading ||
      (local.isWarming && local.timeline.length === 0));

  const activeData = localMode ? localData : data;

  // An unreadable local archive is not "zero words this month". Show an
  // honest recovery state instead of fabricated zeroed statistics.
  if (localMode && local.error) {
    return (
      <div
        role="alert"
        className="border-border bg-card mx-auto mt-10 max-w-xl rounded-xl border p-8 text-center"
      >
        <h2 className="text-h2 text-foreground">
          Insights couldn&apos;t be opened
        </h2>
        <p className="text-body-small text-muted-foreground mt-3">
          Your on-device entries couldn&apos;t be read. Nothing has been
          deleted.
        </p>
        <Button type="button" className="mt-6 h-10" onClick={local.retry}>
          Try again
        </Button>
      </div>
    );
  }

  if (!activeData || localWaiting) {
    return <InsightsLoading localToday={localToday} localMode={localMode} />;
  }

  return (
    <div className="relative w-full space-y-10">
      {isLoading && (
        <div
          role="status"
          className="text-readout text-muted-foreground absolute top-0 right-0 flex items-center gap-2"
        >
          <Loader2
            className="text-accent h-3 w-3 animate-spin"
            aria-hidden="true"
          />
          <span>Adjusting timezone</span>
        </div>
      )}

      {/* One authored moment: the page settles in as a whole, not card by card. */}
      <div className="settle-in space-y-10">
        <PageHeader
          runningHead={HEADER_COPY.runningHead}
          title={HEADER_COPY.title}
          accent={HEADER_COPY.accent}
          description={HEADER_COPY.description}
          today={localToday}
        />

        <StatReadout data={activeData} />

        {/* Below-fold visualizations: heatmap, traces, monthly overview.
            Lazy-loaded as one async chunk so the header + readout render first. */}
        <InsightsCharts data={activeData} localToday={localToday} />
      </div>
    </div>
  );
}

const STAT_VALUE =
  "text-foreground font-mono text-[1.85rem] leading-none font-medium tracking-[-0.01em] tabular-nums sm:text-[2.125rem]";

function Stat({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <div className="py-4 pl-4 sm:py-5 sm:pl-5">
      <dt className="text-readout text-muted-foreground">{label}</dt>
      <dd className="mt-2.5 flex items-baseline gap-1.5">
        <span className={STAT_VALUE}>{value}</span>
        {unit && <span className="text-caption">{unit}</span>}
      </dd>
    </div>
  );
}

/** Four readings on a single ruled line — a readout row, not a card wall. */
function StatReadout({ data }: { data: InsightsPayload }) {
  const { streaks, heatmap, wordCountStats } = data;

  return (
    <section aria-label="At a glance">
      <dl className="border-border grid grid-cols-1 border-b md:grid-cols-4">
        <Stat
          label="Current streak"
          value={`${streaks.currentStreak}`}
          unit={streaks.currentStreak === 1 ? "day" : "days"}
        />
        <Stat
          label="Longest streak"
          value={`${streaks.longestStreak}`}
          unit={streaks.longestStreak === 1 ? "day" : "days"}
        />
        <Stat
          label="Words written"
          value={wordCountStats.total.toLocaleString()}
        />
        <Stat
          label="Reflections"
          value={`${heatmap.filter((d) => d.count > 0).length}`}
          unit="saved"
        />
      </dl>
    </section>
  );
}

/** Header + readout placeholders while server or local data resolves. */
function InsightsLoading({
  localToday,
  localMode,
}: {
  localToday: string;
  localMode: boolean;
}) {
  return (
    <div className="w-full space-y-10">
      <PageHeader
        runningHead={HEADER_COPY.runningHead}
        title={HEADER_COPY.title}
        accent={HEADER_COPY.accent}
        description={HEADER_COPY.description}
        today={localToday}
      />

      <div aria-live="polite" className="space-y-10">
        <div className="text-readout text-muted-foreground flex items-center gap-2">
          <Loader2
            className="text-accent h-3 w-3 animate-spin"
            aria-hidden="true"
          />
          <span>
            {localMode ? "Reading your local journal" : "Gathering insights"}
          </span>
        </div>

        <div aria-hidden="true">
          <div className="border-border grid grid-cols-1 border-b md:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="py-4 pl-4 sm:py-5 sm:pl-5">
                <div className="bg-muted h-2.5 w-24 rounded-sm" />
                <div className="bg-muted mt-3 h-7 w-16 rounded-sm" />
              </div>
            ))}
          </div>
        </div>

        <InsightsChartsSkeleton />
      </div>
    </div>
  );
}
