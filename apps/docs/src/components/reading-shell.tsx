import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { cn } from "@withink/utils";

interface ReadingPageProps {
  /** The page title. Every reading page leads with exactly one H1. */
  title: string;
  /** A short standfirst under the title, before the hairline. */
  intro?: React.ReactNode;
  /** Instrument readout shown after the rule (date, section, version). */
  meta: React.ReactNode;
  children: React.ReactNode;
  /** Extra container classes (e.g. a wider max-width for pricing). */
  className?: string;
  /** Show the "Back to withink." trail (default true). */
  backLink?: boolean;
}

/**
 * The observatory reading layout: a section marker, the title, an instrument
 * readout below a hairline, then a 66ch editorial column set in Literata.
 * Every reading page renders inside `<main id="content">` so the skip link and
 * the single H1 live here.
 */
export function ReadingPage({
  title,
  intro,
  meta,
  children,
  className,
  backLink = true,
}: ReadingPageProps) {
  return (
    <main
      id="content"
      tabIndex={-1}
      className={cn(
        "relative flex flex-1 flex-col px-4 pt-12 pb-20 focus:outline-none sm:px-6 md:pt-20",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="almanac-field pointer-events-none absolute inset-x-0 top-0 h-[28rem] opacity-70"
      />
      <article className="relative mx-auto w-full max-w-3xl">
        {backLink ? (
          <Link
            href="/"
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring mb-6 -ml-2 inline-flex min-h-11 items-center gap-1.5 px-2 text-body-small transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            Back to withink.
          </Link>
        ) : null}

        <header>
          <h1 className="text-h1 text-foreground max-w-[20ch]">{title}</h1>
          {intro ? (
            <div className="text-muted-foreground text-body-large mt-5 max-w-[62ch] text-pretty">
              {intro}
            </div>
          ) : null}
          <p className="text-readout text-muted-foreground border-border mt-8 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-4">
            <span aria-hidden="true" className="bg-accent h-px w-7" />
            {meta}
          </p>
        </header>

        <div
          className={cn(
            "mt-10",
            // Wide pages (pricing, contact) opt out of the 66ch measure.
            className ? undefined : "reading-column",
          )}
        >
          {children}
        </div>
      </article>
    </main>
  );
}
