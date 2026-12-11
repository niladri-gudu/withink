import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Code2,
  CloudOff,
  Download,
  KeyRound,
  Lock,
  NotebookPen,
  Smartphone,
} from "lucide-react";

import { Button } from "@withink/ui/button";

import { StarGlyph } from "@/components/brand-mark";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import {
  EntryVignette,
  FlashbackVignette,
  InsightsVignette,
  SearchVignette,
} from "@/components/vignettes/capability-vignettes";
import { ObservationPlate } from "@/components/vignettes/observation-plate";
import { buildDemoYear } from "@/components/vignettes/sample-year";
import { YearPlot } from "@/components/vignettes/year-plot";

interface LandingPageContentProps {
  APP_URL: string;
  hasSession?: boolean;
}

const MOOD_ROWS = [
  { level: 5, label: "Radiant", swatch: "bg-mood-5", note: "Days that lift you" },
  { level: 4, label: "Good", swatch: "bg-mood-4", note: "Warm and steady" },
  { level: 3, label: "Even", swatch: "bg-mood-3", note: "Ordinary, on purpose" },
  { level: 2, label: "Quiet", swatch: "bg-mood-2", note: "Grey, but still yours" },
  { level: 1, label: "Low", swatch: "bg-mood-1", note: "Written, not carried" },
];

const PRIVACY_STEPS = [
  {
    key: "device",
    label: "Your device",
    detail:
      "You type. The entry is encrypted here, in the browser, before it is ever sent.",
  },
  {
    key: "key",
    label: "Your key",
    detail:
      "A key derived from your Diary Password seals the text. It stays on your device.",
  },
  {
    key: "ciphertext",
    label: "Ciphertext",
    detail:
      "Only scrambled bytes leave. The same word never encrypts the same way twice.",
  },
  {
    key: "server",
    label: "withink server",
    detail:
      "We store and sync the ciphertext. With no key, there is nothing here to read.",
  },
];

/** A hairline meridian with tick marks — the page's margin guide. */
function MarginMeridian() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-4 hidden sm:block md:left-6">
      <div className="meridian-rule h-full w-px" />
      <div className="absolute inset-y-0 -left-1 flex flex-col justify-between">
        {Array.from({ length: 9 }).map((_, index) => (
          <span key={index} className="bg-tick h-px w-2" />
        ))}
      </div>
    </div>
  );
}

export function LandingPageContent({
  APP_URL,
  hasSession = false,
}: LandingPageContentProps) {
  const ctaHref = hasSession ? APP_URL : `${APP_URL}/register`;
  const year = buildDemoYear();

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader ctaHref={ctaHref} />

      <main id="content" tabIndex={-1} className="flex-1 focus:outline-none">
        {/* ── Hero: the night sky, then the plate ─────────────────────────── */}
        <section
          aria-labelledby="hero-title"
          className="relative overflow-hidden"
        >
          <div
            aria-hidden="true"
            className="almanac-field pointer-events-none absolute inset-0"
          />
          <div
            aria-hidden="true"
            className="from-background pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t to-transparent"
          />
          <div className="relative mx-auto grid w-full max-w-6xl items-center gap-14 px-4 pt-16 pb-20 sm:px-6 md:pt-24 md:pb-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.92fr)] lg:gap-16">
            <div className="max-w-xl">
              <h1 id="hero-title" className="text-display text-foreground">
                Your days, kept like the{" "}
                <em className="text-accent font-normal italic">night sky.</em>
              </h1>
              <p className="text-muted-foreground text-body-large mt-6 max-w-[46ch] text-pretty">
                One entry a day — written on your device, encrypted before it
                leaves, and yours to export whenever you like.
              </p>

              <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Button
                  asChild
                  className="bg-accent [color:var(--accent-foreground)] hover:opacity-90 h-12 px-6 text-body"
                  size="lg"
                >
                  <a href={ctaHref}>
                    Open your journal
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </a>
                </Button>
                <Link
                  href="/privacy"
                  className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex min-h-12 items-center gap-1.5 rounded-md px-2 text-body font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                >
                  How privacy works
                  <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                </Link>
              </div>

              <ul className="border-border text-readout text-muted-foreground mt-10 grid gap-2 border-t pt-5">
                {[
                  "No card to start",
                  "No ads, no data selling",
                  "Export every page as plain text",
                ].map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="bg-accent h-1 w-1 rounded-full"
                    />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative">
              <div
                aria-hidden="true"
                className="bg-accent/40 absolute -inset-px rounded-lg"
              />
              <div className="relative">
                <YearPlot year={year} />
              </div>
            </div>
          </div>
        </section>

        {/* ── Observation plate ───────────────────────────────────────────── */}
        <section aria-labelledby="plate-title" className="relative">
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <div className="border-border grid gap-8 border-y py-14 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:items-start md:gap-16 md:py-20">
              <div className="md:sticky md:top-24">
                <h2 id="plate-title" className="text-h2 text-foreground">
                  One page. Four hundred words. That is enough.
                </h2>
                <p className="text-muted-foreground text-body mt-4">
                  withink. gives each day a single page and nothing else
                  competing for it. Set a reading, write for a few minutes, and
                  close it. Tomorrow the page turns on its own.
                </p>
                <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-4">
                  {[
                    { term: "Per day", def: "One entry" },
                    { term: "Saved", def: "As you type" },
                    { term: "Reading", def: "Five levels" },
                    { term: "Format", def: "Rich text" },
                  ].map((item) => (
                    <div key={item.term} className="border-border border-t pt-2">
                      <dt className="text-readout text-muted-foreground m-0">
                        {item.term}
                      </dt>
                      <dd className="text-foreground m-0 text-title">
                        {item.def}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <ObservationPlate
                flashbackHref="#flashbacks"
                exportHref="#export"
                year={year}
              />
            </div>
          </div>
        </section>

        {/* ── Entry + Flashbacks ─────────────────────────────────────────── */}
        <div className="relative">
          <MarginMeridian />
          <div className="mx-auto w-full max-w-6xl space-y-20 px-4 py-20 sm:px-6 md:space-y-28 md:py-28">
            <section
              id="entry"
              aria-labelledby="entry-title"
              className="grid scroll-mt-24 items-center gap-10 md:grid-cols-2 md:gap-16"
            >
              <div>
                <h2 id="entry-title" className="text-h2 text-foreground">
                  The entry: one desk, nothing else on it.
                </h2>
                <p className="text-muted-foreground text-body mt-4 max-w-[52ch]">
                  A title, a body, light formatting, photos and a mood reading —
                  inside a page that saves as you write, with recently opened pages available without a connection. No
                  feeds, no notifications, no streak counters begging for a tap.
                </p>
                <ul className="mt-6 space-y-3">
                  {[
                    {
                      icon: NotebookPen,
                      text: "Rich text with headings, lists, quotes and images.",
                    },
                    {
                      icon: CloudOff,
                      text: "Write with no connection; it syncs when you return.",
                    },
                  ].map((item) => (
                    <li key={item.text} className="flex items-start gap-3">
                      <item.icon
                        aria-hidden="true"
                        className="text-accent mt-0.5 h-4 w-4 shrink-0"
                      />
                      <span className="text-body text-foreground">
                        {item.text}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <EntryVignette />
            </section>

            <section
              id="flashbacks"
              aria-labelledby="flashbacks-title"
              className="grid scroll-mt-24 items-center gap-10 md:grid-cols-2 md:gap-16"
            >
              <div className="md:order-2">
                <h2 id="flashbacks-title" className="text-h2 text-foreground">
                  Flashbacks: the same date, a year ago.
                </h2>
                <p className="text-muted-foreground text-body mt-4 max-w-[52ch]">
                  Each day, withink. draws a page from as far back as your
                  journal reaches — the exact date where it can, a quiet choice
                  from the archive where it can&apos;t. Read it, and add a note
                  without leaving the page. Nothing is pushed at you; there are
                  no social loops, only memory.
                </p>
                <p className="text-muted-foreground text-body-small mt-4">
                  Keep writing and the archive deepens. Free plans reach back 14
                  days to fill missed pages; Plus 90, Pro without limit.{" "}
                  <Link
                    href="/pricing"
                    className="text-foreground underline-offset-4 hover:underline"
                  >
                    See plans
                  </Link>
                  .
                </p>
              </div>
              <div className="md:order-1">
                <FlashbackVignette />
              </div>
            </section>

            {/* ── Insights ─────────────────────────────────────────────────── */}
            <section
              id="insights"
              aria-labelledby="insights-title"
              className="grid scroll-mt-24 items-center gap-10 md:grid-cols-2 md:gap-16"
            >
              <div>
                <h2 id="insights-title" className="text-h2 text-foreground">
                  Insights: your year, measured quietly.
                </h2>
                <p className="text-muted-foreground text-body mt-4 max-w-[52ch]">
                  Pages kept, words written, moods over time, the day of the
                  week you write most. All of it computed on your device from
                  your decrypted pages — cyan is reserved for measurements, so
                  a reading never reads like a judgement.
                </p>
                <ul className="border-border text-body text-muted-foreground mt-6 grid gap-2 border-t pt-5 sm:grid-cols-2">
                  {[
                    "Streaks — gentle, never scolding",
                    "Mood history by month",
                    "Word counts per month",
                    "Most active time of day",
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="bg-data h-1.5 w-1.5 rounded-full"
                      />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <InsightsVignette />
            </section>

            {/* ── Search + mood readings ──────────────────────────────────── */}
            <section
              id="search"
              aria-labelledby="search-title"
              className="grid scroll-mt-24 items-center gap-10 md:grid-cols-2 md:gap-16"
            >
              <div className="md:order-2">
                <h2 id="search-title" className="text-h2 text-foreground">
                  Search and readings live on your device.
                </h2>
                <p className="text-muted-foreground text-body mt-4 max-w-[52ch]">
                  Find any page by word, date or title in an instant. Filter by
                  mood and time. Because your pages are decrypted only on your
                  device, the index that searches them never leaves it either.
                </p>
                <ul className="mt-7 divide-y divide-border border-y border-border">
                  {MOOD_ROWS.map((mood) => (
                    <li
                      key={mood.level}
                      className="flex items-center gap-3 py-2.5"
                    >
                      <span
                        aria-hidden="true"
                        className={`h-2.5 w-2.5 rounded-full ${mood.swatch}`}
                      />
                      <span className="text-foreground w-20 text-body font-medium">
                        {mood.label}
                      </span>
                      <span className="text-readout text-muted-foreground tabular-nums">
                        {mood.level}/5
                      </span>
                      <span className="text-muted-foreground ml-auto text-right text-body-small">
                        {mood.note}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="md:order-1">
                <SearchVignette />
              </div>
            </section>
          </div>
        </div>

        {/* ── Privacy: device → ciphertext → server ───────────────────────── */}
        <section
          id="privacy"
          aria-labelledby="privacy-title"
          className="border-border scroll-mt-16 border-y"
        >
          <div className="bg-secondary/40 relative">
            <div
              aria-hidden="true"
              className="almanac-field pointer-events-none absolute inset-0"
            />
            <div className="relative mx-auto w-full max-w-6xl px-4 py-20 sm:px-6 md:py-28">
              <div className="grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-16">
                <div>
                  <h2 id="privacy-title" className="text-h2 text-foreground">
                    We built it so we can&apos;t read your journal.
                  </h2>
                  <p className="text-muted-foreground text-body mt-4">
                    This is structural, not a policy promise. Your Diary
                    Password derives the key on your device; the key seals each
                    page; the server only ever holds the sealed result. We hold
                    no recovery key — you hold one — and we cannot independently
                    decrypt your journal. No &ldquo;trust us&rdquo;.
                  </p>
                  <p className="border-border text-muted-foreground text-body-small mt-6 flex gap-3 border-t pt-4">
                    <KeyRound
                      aria-hidden="true"
                      className="text-accent mt-0.5 h-4 w-4 shrink-0"
                    />
                    <span>
                      If you forget your Diary Password, your recovery key can
                      reset it. Keep both somewhere safe — if you lose both,
                      nobody, including us, can recover your entries.{" "}
                      <Link
                        href="/faq"
                        className="text-foreground underline-offset-4 hover:underline"
                      >
                        Read the FAQ
                      </Link>
                      .
                    </span>
                  </p>
                </div>

                <div className="border-border bg-card rounded-lg border p-5 sm:p-7">
                  <ol className="grid gap-0 sm:grid-cols-2">
                    {PRIVACY_STEPS.map((step, index) => (
                      <li
                        key={step.key}
                        className="border-border relative flex flex-col gap-2 border-b py-4 last:border-b-0 sm:border-b-0 sm:p-4 sm:even:border-l sm:odd:pr-6 sm:even:pl-6 sm:[&:nth-child(-n+2)]:border-b"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={`grid h-6 w-6 place-items-center rounded-full border ${
                              step.key === "server" || step.key === "ciphertext"
                                ? "border-data/40 text-data"
                                : "border-accent/40 text-accent"
                            }`}
                          >
                            {step.key === "device" ? (
                              <Smartphone className="h-3 w-3" />
                            ) : step.key === "key" ? (
                              <KeyRound className="h-3 w-3" />
                            ) : step.key === "ciphertext" ? (
                              <Code2 className="h-3 w-3" />
                            ) : (
                              <Lock className="h-3 w-3" />
                            )}
                          </span>
                          <span className="text-readout text-muted-foreground tabular-nums">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          {index < PRIVACY_STEPS.length - 1 ? (
                            <ArrowRight
                              aria-hidden="true"
                              className="text-tick ml-auto h-3.5 w-3.5"
                            />
                          ) : null}
                        </div>
                        <p className="text-foreground m-0 text-title">
                          {step.label}
                        </p>
                        <p className="text-muted-foreground m-0 text-body-small">
                          {step.detail}
                        </p>
                      </li>
                    ))}
                  </ol>

                  <div className="border-border mt-5 space-y-2 border-t pt-5">
                    <p className="text-readout text-muted-foreground m-0">
                      What we never run
                    </p>
                    <p className="text-foreground m-0 text-body">
                      Analytics scripts, ad trackers, ad networks. Only
                      functional cookies: your session, your theme, and a few
                      small preferences that keep the app working. Nothing for
                      advertising.{" "}
                      <Link
                        href="/privacy"
                        className="text-accent underline-offset-4 hover:underline"
                      >
                        Read the privacy policy
                      </Link>
                      .
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── Export ──────────────────────────────────────────────────────── */}
        <section id="export" aria-labelledby="export-title" className="scroll-mt-16">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-10 px-4 py-20 sm:px-6 md:grid-cols-2 md:gap-16 md:py-28">
            <div>
              <h2 id="export-title" className="text-h2 text-foreground">
                Your journal is yours to carry.
              </h2>
              <p className="text-muted-foreground text-body mt-4 max-w-[52ch]">
                Export the whole journal at any time as plain text — one file
                per day, filed by year and month, with your photos and letters
                alongside. Open it in anything. No lock-in, no export fee,
                nothing to ask us for.
              </p>
              <a
                href={`${APP_URL}/login`}
                className="text-foreground focus-visible:ring-ring mt-7 inline-flex min-h-11 items-center gap-1.5 rounded-sm text-body font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                <Download aria-hidden="true" className="h-4 w-4" />
                Export from your journal
              </a>
            </div>
            <div className="border-border bg-card overflow-hidden rounded-lg border">
              <div className="border-border flex items-center justify-between border-b px-4 py-2.5">
                <p className="text-readout text-muted-foreground m-0 flex items-center gap-2">
                  <StarGlyph className="text-accent h-3 w-3" />
                  withink-journal.zip
                </p>
                <span className="text-readout text-muted-foreground">
                  Sample
                </span>
              </div>
              <pre
                aria-label="Example export file tree"
                className="text-body-small overflow-x-auto px-5 py-4 font-mono leading-relaxed text-muted-foreground"
              >
                <code>
                  <span className="text-foreground">metadata.json</span>
                  {"\n"}
                  entries/{"\n"}
                  {"  "}2026/{"\n"}
                  {"    "}11/{"\n"}
                  {"      "}
                  <span className="text-foreground">2026-11-28.txt</span>
                  {"   "}
                  <span>412 words · Good</span>
                  {"\n"}
                  {"      "}
                  <span className="text-foreground">2026-11-27.txt</span>
                  {"   "}
                  <span>318 words · Even</span>
                  {"\n"}
                  {"  "}2025/{"\n"}
                  {"    "}11/{"\n"}
                  {"      "}
                  <span className="text-foreground">2025-11-28.txt</span>
                  {"   "}
                  <span>296 words · Good</span>
                  {"\n"}
                  media/{"\n"}
                  letters/
                </code>
              </pre>
              <p className="border-border text-muted-foreground m-0 border-t px-4 py-2.5 text-caption">
                Plain text, filed by year and month. Yours to keep.
              </p>
            </div>
          </div>
        </section>

        {/* ── Device field + plans ────────────────────────────────────────── */}
        <section
          aria-labelledby="plans-title"
          className="border-border border-t"
        >
          <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-20 sm:px-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] md:items-end md:gap-16 md:py-24">
            <div>
              <h2 id="plans-title" className="text-h2 text-foreground">
                Free to keep a diary. Pay only to widen it.
              </h2>
              <p className="text-muted-foreground text-body mt-4 max-w-[50ch]">
                Entries and words are unlimited on every plan, and reading or
                editing what you wrote never costs anything. Every plan includes
                automatic encrypted cloud backup. Paid plans add a longer
                backfill, more photo storage, encrypted sync across multiple
                devices, more notebooks, and letters to your future self.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Button asChild size="lg" className="h-11 px-5">
                  <a href={ctaHref}>Start free</a>
                </Button>
                <Button asChild variant="outline" size="lg" className="h-11 px-5">
                  <Link href="/pricing">Compare plans</Link>
                </Button>
              </div>
            </div>
            <dl className="border-border grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border">
              {[
                { term: "Plans", def: "Free · Plus · Pro" },
                { term: "Free backfill", def: "14 days" },
                { term: "Plus", def: "$4.99 / mo" },
                { term: "Pro", def: "$9.99 / mo" },
              ].map((item) => (
                <div key={item.term} className="bg-card p-4">
                  <dt className="text-readout text-muted-foreground m-0">
                    {item.term}
                  </dt>
                  <dd className="text-foreground mt-1 m-0 font-serif text-title tabular-nums">
                    {item.def}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>

      <SiteFooter
        ctaHref={ctaHref}
        finale={
          <div className="relative mx-auto w-full max-w-6xl px-4 pt-16 sm:px-6">
            <div className="relative overflow-hidden rounded-xl border border-border bg-card px-6 py-14 text-center md:px-12 md:py-20">
              <div
                aria-hidden="true"
                className="almanac-field pointer-events-none absolute inset-0"
              />
              <div className="relative mx-auto max-w-2xl">
                <StarGlyph className="text-accent mx-auto h-5 w-5" />
                <h2 className="text-hero text-foreground mt-5">
                  Begin with tonight.
                </h2>
                <p className="text-muted-foreground text-body-large mt-4">
                  One page for today, encrypted on your device. The rest of the
                  year takes care of itself.
                </p>
                <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                  <Button
                    asChild
                    className="bg-accent [color:var(--accent-foreground)] hover:opacity-90 h-12 px-6 text-body"
                    size="lg"
                  >
                    <a href={ctaHref}>
                      Open your journal
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </a>
                  </Button>
                  <Link
                    href="/faq"
                    className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex min-h-12 items-center rounded-md px-2 text-body font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                  >
                    Questions first?
                  </Link>
                </div>
              </div>
            </div>
          </div>
        }
      />
    </div>
  );
}
