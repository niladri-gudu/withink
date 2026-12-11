import type { ReactNode } from "react";

import { formatDisplayDate, getLocalDateString } from "@/lib/utils/date";

interface PageHeaderProps {
  /** The section name, carried as a quiet trailing token in the readout. */
  runningHead: string;
  /** The page title. */
  title: string;
  /** The accent word, set in Literata italic. */
  accent: string;
  /** A quiet line under the title. */
  description?: string;
  /** A secondary italic line under the description. */
  note?: string;
  /** Optional action, set right of the title block. */
  action?: ReactNode;
  /** The viewer's local today (ISO). */
  today?: string;
}

/**
 * The observation header. The title leads; the date and section sit below a
 * hairline as instrument readout, never as an eyebrow above the heading.
 */
export function PageHeader({
  runningHead,
  title,
  accent,
  description,
  note,
  action,
  today,
}: PageHeaderProps) {
  const displayDate = formatDisplayDate(today || getLocalDateString(), {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  return (
    <header className="space-y-5">
      <div className="border-border flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b pb-6">
        <div className="min-w-0 space-y-2">
          <h1 className="text-h1 text-foreground">
            {title}{" "}
            <span className="text-accent-text font-normal italic">
              {accent}
            </span>
          </h1>
          {description && (
            <p className="text-body text-muted-foreground max-w-[62ch]">
              {description}
            </p>
          )}
          {note && (
            <p className="text-hand text-muted-foreground max-w-[54ch]">
              {note}
            </p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>

      <div className="text-readout text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
        <span aria-hidden="true" className="bg-accent h-px w-7" />
        <time dateTime={today || getLocalDateString()}>{displayDate}</time>
        <span aria-hidden="true">/</span>
        <span>{runningHead}</span>
      </div>
    </header>
  );
}
