import type { ReactNode } from "react";

import { cn } from "@withink/utils";

interface InsightBandProps {
  id: string;
  title: string;
  /** A quiet line under the title, before the hairline. */
  description?: string;
  /** What the band shows on its right shoulder (a selector, a count, …). */
  aside?: ReactNode;
  /** The instrument readout after the hairline (e.g. "12 reflections / 4,210 words"). */
  readout?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * One observation band: the heading leads, a hairline closes the header, and
 * the plotted instrument sits on the page itself (no plate, no nested card).
 * Bands replace the card walls the insights page used to stack.
 */
export function InsightBand({
  id,
  title,
  description,
  aside,
  readout,
  children,
  className,
}: InsightBandProps) {
  const headingId = `${id}-heading`;

  return (
    <section id={id} aria-labelledby={headingId} className={cn("space-y-5", className)}>
      <header className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 space-y-1">
            <h2 id={headingId} className="text-h3 text-foreground">
              {title}
            </h2>
            {description && (
              <p className="text-body-small text-muted-foreground max-w-[62ch]">
                {description}
              </p>
            )}
          </div>
          {aside && <div className="shrink-0">{aside}</div>}
        </div>
        <div className="border-border border-t" />
        {readout && (
          <p className="text-readout text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
            {readout}
          </p>
        )}
      </header>
      {children}
    </section>
  );
}
