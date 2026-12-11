import Link from "next/link";
import { connection } from "next/server";

import { getLocalDateString } from "@/lib/utils/date";
import { SkyPlot } from "@/features/auth/components/sky-plot";
import { Wordmark } from "@/features/auth/components/wordmark";

interface AuthLayoutProps {
  children: React.ReactNode;
}

/**
 * The auth route group: a split editorial layout. The left panel carries the
 * wordmark, one reading line and the meridian plot; the right panel holds the
 * form on a single flat plate. On phones the left panel collapses to a
 * compact intro.
 *
 * No overflow-hidden anywhere here: the registration form can be taller than
 * a short phone viewport and must scroll, never clip.
 */
export default async function AuthLayout({ children }: AuthLayoutProps) {
  // Auth flows are session-specific; opt out of static prerendering before
  // reading the clock for the date readout.
  await connection();
  const today = getLocalDateString();
  const displayDate = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${today}T00:00:00Z`));

  return (
    <div className="bg-background flex min-h-dvh w-full flex-col lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* ── Left: the observation panel ─────────────────────────────── */}
      <aside className="border-border relative flex flex-col justify-between gap-10 px-6 pt-8 pb-8 sm:px-10 lg:h-dvh lg:border-r lg:px-14 lg:py-12 xl:px-20">
        {/* Compact intro (phones/tablets) */}
        <div className="flex items-center justify-between gap-4 lg:hidden">
          <Link
            href="/"
            aria-label="withink. home"
            className="focus-visible:ring-ring rounded-sm focus-visible:ring-2 focus-visible:outline-none"
          >
            <Wordmark className="text-2xl" />
          </Link>
          <span className="text-readout text-muted-foreground">
            Private observatory
          </span>
        </div>

        {/* Desktop wordmark and running readout */}
        <div className="hidden lg:block">
          <Link
            href="/"
            aria-label="withink. home"
            className="focus-visible:ring-ring inline-block rounded-sm focus-visible:ring-2 focus-visible:outline-none"
          >
            <Wordmark className="text-[1.75rem]" />
          </Link>
          <div className="text-readout text-muted-foreground mt-3 flex items-center gap-3">
            <span aria-hidden="true" className="bg-accent h-px w-7" />
            <span>Private observatory</span>
          </div>
        </div>

        {/* The reading line and the plot */}
        <div className="hidden max-w-xl space-y-12 lg:block">
          <p className="text-hero text-foreground">
            Every day leaves a trace.{" "}
            <span className="text-muted-foreground font-normal italic">
              Keep the ones that matter.
            </span>
          </p>
          <div className="flex items-start gap-10">
            <SkyPlot
              className="meridian-draw w-[min(18rem,38%)] shrink-0"
              values={[0.28, 0.46, 0.36, 0.58, 0.7]}
            />
            <dl className="min-w-0 flex-1 space-y-4 pt-2">
              <div className="border-border space-y-1.5 border-t pt-3">
                <dt className="text-readout text-muted-foreground">
                  Observation
                </dt>
                <dd className="text-body-small text-foreground">
                  A dated entry for each day, written at your own pace.
                </dd>
              </div>
              <div className="border-border space-y-1.5 border-t pt-3">
                <dt className="text-readout text-muted-foreground">
                  Encryption
                </dt>
                <dd className="text-body-small text-foreground">
                  Sealed on your device with a key only you hold.
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Date footer, desktop only */}
        <div className="text-readout text-muted-foreground hidden items-center gap-3 lg:flex">
          <time dateTime={today}>{displayDate}</time>
          <span aria-hidden="true">/</span>
          <span>withink.me</span>
        </div>
      </aside>

      {/* ── Right: the form plate ───────────────────────────────────── */}
      <main className="relative flex flex-1 items-start justify-center px-4 pt-2 pb-12 sm:px-8 lg:items-center lg:px-10 lg:py-16">
        <div className="w-full max-w-[27rem]">{children}</div>
      </main>
    </div>
  );
}
