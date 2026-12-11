import { cn } from "@withink/utils";

interface EntriesFolioProps {
  streakData: {
    currentStreak: number;
    totalEntries: number;
    totalWords: number;
    averageWords: number;
  };
  className?: string;
}

/**
 * The record readout: streak, entries, and average words as instrument stat
 * rows — a `text-readout` label above a tabular numeral, divided by
 * hairlines. One row on phones, a stacked column in the desktop rail.
 */
export function EntriesFolio({ streakData, className }: EntriesFolioProps) {
  const stats = [
    {
      label: "Streak",
      value: streakData.currentStreak.toString(),
      unit: streakData.currentStreak === 1 ? "day" : "days",
    },
    {
      label: "Entries",
      value: streakData.totalEntries.toLocaleString("en-US"),
    },
    {
      label: "Avg words",
      value: streakData.averageWords.toLocaleString("en-US"),
    },
  ];

  return (
    <dl
      className={cn(
        "border-border divide-border grid grid-cols-3 divide-x border-y",
        className,
      )}
    >
      {stats.map((stat) => (
        <div key={stat.label} className="px-4 py-3 lg:px-[var(--surface-pad)]">
          <dt className="text-readout text-muted-foreground">{stat.label}</dt>
          <dd className="text-foreground mt-1.5 font-serif text-2xl leading-none font-semibold tracking-[-0.02em] tabular-nums lg:text-[1.75rem]">
            {stat.value}
            {stat.unit && (
              <span className="text-muted-foreground ml-1 font-sans text-xs font-normal tracking-normal">
                {stat.unit}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
