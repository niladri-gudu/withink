"use client";

interface ActivitySummariesProps {
  mostActiveDayOfWeek: { day: string; count: number } | null;
  mostActiveTimeOfDay: { period: string; count: number } | null;
}

const PERIOD_READINGS: Record<
  string,
  { title: string; description: string; range: string }
> = {
  morning: {
    title: "Morning",
    range: "5 am – noon",
    description:
      "You usually write as the day begins, while the mind is still fresh.",
  },
  afternoon: {
    title: "Afternoon",
    range: "noon – 6 pm",
    description:
      "Your reflections tend to land mid-day, in the pause between things.",
  },
  evening: {
    title: "Evening",
    range: "6 – 10 pm",
    description: "You close the day in words, letting twilight settle first.",
  },
  night: {
    title: "Night",
    range: "10 pm – 5 am",
    description:
      "Your thoughts come freely after dark, once the day has gone quiet.",
  },
};

/** Two reading columns on a hairline — the weekly and daily rhythm. */
export function ActivitySummaries({
  mostActiveDayOfWeek,
  mostActiveTimeOfDay,
}: ActivitySummariesProps) {
  const period = mostActiveTimeOfDay
    ? PERIOD_READINGS[mostActiveTimeOfDay.period]
    : null;

  return (
    <div className="grid sm:grid-cols-2">
      <div className="py-4 sm:border-t sm:pr-8">
        <h3 className="text-readout text-muted-foreground">Writing day</h3>
        {mostActiveDayOfWeek ? (
          <>
            <p className="text-foreground mt-2 font-mono text-xl leading-none font-medium tracking-[-0.01em]">
              {mostActiveDayOfWeek.day}
              <span className="text-muted-foreground ml-2 text-sm tabular-nums">
                × {mostActiveDayOfWeek.count}
              </span>
            </p>
            <p className="text-body-small text-muted-foreground mt-2">
              Most of your reflections land on{" "}
              {mostActiveDayOfWeek.day}s.
            </p>
          </>
        ) : (
          <p className="text-body-small text-muted-foreground mt-2">
            No reflections recorded yet. Your most common day will appear once
            you have written a few.
          </p>
        )}
      </div>

      <div className="border-border border-t py-4 sm:border-t-0 sm:border-l sm:py-4 sm:pl-8">
        <h3 className="text-readout text-muted-foreground">Writing hour</h3>
        {period && mostActiveTimeOfDay ? (
          <>
            <p className="text-foreground mt-2 font-mono text-xl leading-none font-medium tracking-[-0.01em]">
              {period.title}
              <span className="text-muted-foreground ml-2 text-sm tabular-nums">
                × {mostActiveTimeOfDay.count}
              </span>
            </p>
            <p className="text-readout text-tick mt-1.5">{period.range}</p>
            <p className="text-body-small text-muted-foreground mt-2">
              {period.description}
            </p>
          </>
        ) : (
          <p className="text-body-small text-muted-foreground mt-2">
            Not enough writing times yet to read your rhythm.
          </p>
        )}
      </div>
    </div>
  );
}
