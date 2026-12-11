"use client";

import * as React from "react";
import {
  Bold,
  Image as ImageIcon,
  Italic,
  List,
  Quote,
  Search,
  Undo2,
} from "lucide-react";

import { StarGlyph } from "@/components/brand-mark";

/* ── Shared plate chrome ─────────────────────────────────────────────────── */

function Plate({
  label,
  action,
  children,
  className,
}: {
  label: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`border-border bg-card overflow-hidden rounded-lg border ${className ?? ""}`}
    >
      <div className="border-border flex items-center justify-between gap-3 border-b px-4 py-2.5">
        <p className="text-readout text-muted-foreground m-0 flex items-center gap-2">
          <StarGlyph className="text-accent h-3 w-3" />
          {label}
        </p>
        {action}
      </div>
      {children}
    </div>
  );
}

function SampleBadge() {
  return (
    <span className="text-readout text-muted-foreground">Sample</span>
  );
}

/* ── Entry: the one-page-a-day desk ──────────────────────────────────────── */

const MOODS = [
  { level: 1, label: "Low" },
  { level: 2, label: "Quiet" },
  { level: 3, label: "Even" },
  { level: 4, label: "Good" },
  { level: 5, label: "Radiant" },
] as const;

const MOOD_DOT: Record<number, string> = {
  1: "bg-mood-1",
  2: "bg-mood-2",
  3: "bg-mood-3",
  4: "bg-mood-4",
  5: "bg-mood-5",
};

/**
 * The editor desk: one page, its date and reading, and a toolbar of the
 * controls the real editor offers. Illustrative only — nothing is persisted.
 */
export function EntryVignette() {
  return (
    <Plate label="Today's page" action={<SampleBadge />}>
      <div aria-hidden="true" className="select-none">
        <div className="flex flex-wrap items-center justify-between gap-2 border-border border-b px-4 py-2.5">
          <span className="text-readout text-foreground">
            Fri 28 Nov{" "}
            <span className="text-muted-foreground">· 1 of 1 page</span>
          </span>
          <span className="text-readout inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="bg-success inline-block h-1.5 w-1.5 rounded-full" />
            Encrypted
          </span>
        </div>

        <div className="flex items-center gap-1 border-border border-b px-3 py-1.5">
          {[Bold, Italic, List, Quote].map((Icon, index) => (
            <span
              key={index}
              className="text-muted-foreground grid h-7 w-7 place-items-center rounded-sm"
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
          ))}
          <span className="bg-border mx-1 h-4 w-px" />
          <span className="text-muted-foreground grid h-7 w-7 place-items-center rounded-sm">
            <ImageIcon className="h-3.5 w-3.5" />
          </span>
          <span className="text-muted-foreground ml-auto inline-flex items-center gap-1 text-caption">
            <Undo2 className="h-3 w-3" /> autosaves as you write
          </span>
        </div>

        <div className="px-5 py-5">
          <p className="text-h3 text-foreground m-0 font-serif">
            The long walk home
          </p>
          <p className="text-journal text-foreground mt-2 m-0 [--journal-size:1rem] [--journal-leading:1.7]">
            Took the longer way back along the river. The water was flat and
            bright and I stopped counting the minutes. Nothing was solved
            today, but something settled.
            <span className="bg-accent ml-0.5 inline-block h-[1.1em] w-0.5 translate-y-[0.2em]" />
          </p>
        </div>

        <div className="border-border bg-muted/40 border-t px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-readout text-muted-foreground">
              Reading
            </span>
            <span className="text-readout flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${MOOD_DOT[4]}`} />
              Good · 4/5
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-5 gap-1.5">
            {MOODS.map((mood) => (
              <span
                key={mood.level}
                className={`flex min-h-9 items-center justify-center gap-1 rounded-md border text-caption ${
                  mood.level === 4
                    ? "border-foreground bg-secondary text-foreground font-medium"
                    : "border-border text-muted-foreground"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${MOOD_DOT[mood.level]}`}
                />
                {mood.label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <p className="sr-only">
        Illustration of the editor: today&apos;s page with a title, body text,
        formatting toolbar, and a five-level mood reading set to Good.
      </p>
    </Plate>
  );
}

/* ── Flashback: this date, one year past ─────────────────────────────────── */

/** Centre pieces of a small notched meridian (viewBox 200 × 72). */
const MERIDIAN_NODES: { x: number; y: number; on: boolean }[] = [
  { x: 8, y: 36, on: true },
  { x: 38, y: 22, on: true },
  { x: 68, y: 44, on: false },
  { x: 98, y: 18, on: true },
  { x: 128, y: 38, on: true },
  { x: 158, y: 28, on: true },
  { x: 192, y: 36, on: true },
];

export function FlashbackVignette() {
  return (
    <Plate label="This date, one year past" action={<SampleBadge />}>
      <div className="relative">
        <div className="px-5 py-4">
          <p className="text-readout text-muted-foreground m-0 flex items-center gap-2">
            <span className="text-foreground">28 Nov 2025</span>
            <span aria-hidden="true">·</span>
            <span className="text-mood-4 inline-flex items-center gap-1.5">
              <span className="bg-mood-4 h-1.5 w-1.5 rounded-full" />
              Good
            </span>
          </p>
          <p className="text-h3 text-foreground mt-3 m-0 font-serif">
            Watching the sunrise from the ridge
          </p>
          <blockquote className="text-muted-foreground border-border mt-2 mb-0 border-l pl-3 font-serif text-body italic">
            We watched the sunrise from the peak. The air was crisp, and the
            entire city below was silent. I want to remember this feeling of
            infinite possibility.
          </blockquote>
        </div>

        <div className="border-border relative border-t px-5 py-3">
          <svg
            aria-hidden="true"
            viewBox="0 0 200 72"
            preserveAspectRatio="none"
            className="h-16 w-full"
            fill="none"
          >
            {/* Hairline meridian */}
            <line
              x1="0"
              y1="36"
              x2="200"
              y2="36"
              stroke="var(--meridian)"
              vectorEffect="non-scaling-stroke"
            />
            {/* Tick marks every 10px */}
            {Array.from({ length: 21 }).map((_, i) => (
              <line
                key={i}
                x1={i * 10}
                y1={i % 5 === 0 ? 32 : 34}
                x2={i * 10}
                y2={i % 5 === 0 ? 40 : 38}
                stroke="var(--tick)"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <path
              d={`M${MERIDIAN_NODES.map((n) => `${n.x} ${n.y}`).join(" L")}`}
              stroke="var(--accent)"
              strokeWidth="1"
              strokeDasharray="2 3"
              opacity="0.5"
            />
            <circle cx="158" cy="28" r="7" stroke="var(--accent)" opacity="0.35" />
            <circle cx="158" cy="28" r="4" fill="var(--accent)" />
            {MERIDIAN_NODES.map((node) => (
              <circle
                key={`${node.x}`}
                cx={node.x}
                cy={node.y}
                r={node.on ? 2 : 1.2}
                fill={node.on ? "var(--foreground)" : "var(--tick)"}
              />
            ))}
          </svg>
          <p className="text-readout text-muted-foreground absolute bottom-3 left-5 m-0">
            365 days between
          </p>
        </div>
      </div>
    </Plate>
  );
}

/* ── Insights: a reading of the last week ────────────────────────────────── */

const WEEK = [
  { day: "Mon", value: 3, words: 180 },
  { day: "Tue", value: 4, words: 260 },
  { day: "Wed", value: 0, words: 0 },
  { day: "Thu", value: 4, words: 310 },
  { day: "Fri", value: 5, words: 420 },
  { day: "Sat", value: 3, words: 140 },
  { day: "Sun", value: 4, words: 290 },
];

/** A step plot for the week: a flat gold trace with circled nodes. */
export function InsightsVignette() {
  const width = 320;
  const height = 120;
  const padX = 14;
  const padY = 18;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const step = innerW / (WEEK.length - 1);
  const yFor = (value: number) =>
    padY + innerH - ((value - 0.5) / 5) * innerH;

  let d = "";
  WEEK.forEach((day, i) => {
    const x = padX + i * step;
    const y = yFor(day.value === 0 ? 1 : day.value);
    d += i === 0 ? `M${x} ${y}` : ` L${x} ${y}`;
    if (i < WEEK.length - 1) {
      const nextY = yFor(WEEK[i + 1]!.value === 0 ? 1 : WEEK[i + 1]!.value);
      d += ` V${(y + nextY) / 2}`;
    }
  });

  return (
    <Plate label="Last seven days" action={<SampleBadge />}>
      <div className="px-5 py-4">
        <div className="grid grid-cols-3 gap-3">
          <div>
            <p className="text-readout text-muted-foreground m-0">Pages</p>
            <p className="text-foreground mt-1 m-0 font-serif text-2xl font-semibold tabular-nums">
              6<span className="text-muted-foreground text-body-small font-normal"> / 7</span>
            </p>
          </div>
          <div>
            <p className="text-readout text-muted-foreground m-0">Words</p>
            <p className="text-foreground mt-1 m-0 font-serif text-2xl font-semibold tabular-nums">
              1,600
            </p>
          </div>
          <div>
            <p className="text-readout text-muted-foreground m-0">Mean</p>
            <p className="text-accent mt-1 m-0 font-serif text-2xl font-semibold tabular-nums">
              3.8<span className="text-muted-foreground text-body-small font-normal">/5</span>
            </p>
          </div>
        </div>

        <svg
          aria-hidden="true"
          viewBox={`0 0 ${width} ${height}`}
          className="mt-3 h-auto w-full text-muted-foreground"
          fill="none"
        >
          {[1, 2, 3, 4, 5].map((value) => (
            <line
              key={value}
              x1={padX}
              x2={width - padX}
              y1={yFor(value)}
              y2={yFor(value)}
              stroke="var(--grid)"
              strokeDasharray={value === 3 ? undefined : "1 3"}
            />
          ))}
          <path
            d={d}
            stroke="var(--accent)"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          {WEEK.map((day, i) => {
            const x = padX + i * step;
            const value = day.value === 0 ? 1 : day.value;
            const y = yFor(value);
            return day.value === 0 ? (
              <circle
                key={day.day}
                cx={x}
                cy={y}
                r="2"
                fill="var(--card)"
                stroke="var(--tick)"
              />
            ) : (
              <g key={day.day}>
                <circle cx={x} cy={y} r="5" fill="var(--accent-soft)" />
                <circle cx={x} cy={y} r="2.5" fill="var(--accent)" />
              </g>
            );
          })}
        </svg>
        <div
          aria-hidden="true"
          className="text-readout text-muted-foreground flex justify-between px-1"
        >
          {WEEK.map((day) => (
            <span key={day.day}>{day.day.slice(0, 1)}</span>
          ))}
        </div>
        <p className="text-muted-foreground border-border mt-3 m-0 flex items-center gap-2 border-t pt-3 text-body-small">
          <StarGlyph className="text-accent h-3 w-3" />
          Most active time: evening · longest streak 4 days
        </p>
      </div>
    </Plate>
  );
}

/* ── Search: local index over decrypted pages ────────────────────────────── */

const SEARCH_RESULTS = [
  {
    date: "14 Nov 2026",
    title: "The long walk home",
    snippet: "…took the longer way back along the river…",
    mood: 4,
  },
  {
    date: "02 Nov 2025",
    title: "River, flat and bright",
    snippet: "…the water was flat and bright and nothing was urgent…",
    mood: 5,
  },
  {
    date: "19 Mar 2025",
    title: "A slow morning by the river",
    snippet: "…coffee on the steps, watching the river decide…",
    mood: 3,
  },
];

export function SearchVignette() {
  return (
    <Plate label="Search" action={<SampleBadge />}>
      <div className="px-4 pt-4">
        <div
          aria-hidden="true"
          className="border-input bg-background flex items-center gap-2 rounded-md border px-3 py-2"
        >
          <Search className="text-muted-foreground h-4 w-4" />
          <span className="text-foreground text-body">
            river<span className="bg-accent ml-px inline-block h-4 w-px align-middle" />
          </span>
          <span className="text-readout text-muted-foreground ml-auto">
            3 results
          </span>
        </div>
      </div>
      <ul className="mt-2 divide-y divide-border px-1 pb-3">
        {SEARCH_RESULTS.map((result) => (
          <li key={result.title} className="px-3 py-3">
            <div className="flex items-center gap-2">
              <span className="text-readout text-muted-foreground">
                {result.date}
              </span>
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${MOOD_DOT[result.mood]}`}
              />
            </div>
            <p className="text-foreground mt-1 m-0 font-serif text-body [&_mark]:bg-accent-soft [&_mark]:text-foreground [&_mark]:rounded-sm [&_mark]:px-0.5">
              {result.title.includes("river") ? (
                renderMarked(result.title, "river")
              ) : (
                result.title
              )}
            </p>
            <p className="text-muted-foreground m-0 font-serif text-body-small">
              {renderMarked(result.snippet, "river")}
            </p>
          </li>
        ))}
      </ul>
      <p className="border-border text-muted-foreground m-0 border-t px-4 py-2.5 text-caption">
        Searched locally — matching happens on your decrypted pages, never on a
        server.
      </p>
    </Plate>
  );
}

function renderMarked(text: string, query: string) {
  const index = text.toLowerCase().indexOf(query);
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + query.length)}</mark>
      {text.slice(index + query.length)}
    </>
  );
}
