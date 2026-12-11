"use client";

import * as React from "react";
import { StarGlyph } from "@/components/brand-mark";

import {
  DEMO_TODAY,
  formatDemoDate,
  type PlotDay,
  WEEKDAYS,
  isoToUtc,
} from "./sample-year";

export interface ObservationPlateProps {
  /** Pages, in artwork-like reading order. */
  flashbackHref: string;
  exportHref: string;
  /** The sample year, shared with the hero plot. */
  year: PlotDay[];
}

const MOOD_LABEL: Record<number, string> = {
  1: "Low",
  2: "Quiet",
  3: "Even",
  4: "Good",
  5: "Radiant",
};

/** Mood → token classes (aria-hidden swatches; never colour alone). */
const MOOD_DOT: Record<number, string> = {
  1: "bg-mood-1",
  2: "bg-mood-2",
  3: "bg-mood-3",
  4: "bg-mood-4",
  5: "bg-mood-5",
};

/** Static class maps (Tailwind cannot see interpolated class names). */
const MOOD_CELL: Record<number, string> = {
  1: "border-mood-1-border bg-mood-1-bg text-mood-1",
  2: "border-mood-2-border bg-mood-2-bg text-mood-2",
  3: "border-mood-3-border bg-mood-3-bg text-mood-3",
  4: "border-mood-4-border bg-mood-4-bg text-mood-4",
  5: "border-mood-5-border bg-mood-5-bg text-mood-5",
};

const MOOD_TEXT: Record<number, string> = {
  1: "text-mood-1",
  2: "text-mood-2",
  3: "text-mood-3",
  4: "text-mood-4",
  5: "text-mood-5",
};

function PanelLabel({
  children,
  as: As = "p",
}: {
  children: React.ReactNode;
  as?: "p" | "h3";
}) {
  return (
    <As className="text-readout text-muted-foreground m-0 flex items-center gap-2">
      <StarGlyph className="text-accent h-3 w-3" />
      {children}
    </As>
  );
}

/* ── The observation plate ────────────────────────────────────────────────── */

/**
 * A live sample entry inside a plate on a hairline. The mood menu is a real
 * radio group (arrow-key navigable) so visitors can feel how a reading changes
 * the excerpt; the swatch is the only colour, and the label is always spoken.
 */
export function ObservationPlate({
  flashbackHref,
  exportHref,
  year,
}: ObservationPlateProps) {
  const [mood, setMood] = React.useState(4);
  const radioRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const readings: Record<
    number,
    { label: string; excerpt: string; archived: string }
  > = {
    1: {
      label: "Low",
      excerpt:
        "The printer jammed on the last page and I sat with the frustration longer than the moment deserved. Wrote it out instead of saying it aloud.",
      archived:
        "A hard deadline, a late train home, and the feeling that nothing moved. I was tired enough to notice how much I usually push through.",
    },
    2: {
      label: "Quiet",
      excerpt:
        "Nothing went wrong today. A low, grey afternoon, coffee going cold. I let myself sit with it instead of chasing it away.",
      archived:
        "Rain most of the day. I read on the window ledge and let the list wait. Being slow felt less like failing and more like rest.",
    },
    3: {
      label: "Even",
      excerpt:
        "Coffee, meetings, a walk around the block at three. Nothing remarkable — and that is quietly fine.",
      archived:
        "An ordinary Thursday. Wrote for twenty minutes, cooked something simple, went to bed early. These pages count too.",
    },
    4: {
      label: "Good",
      excerpt:
        "Had a long conversation with an old friend. It is nice to reconnect and share laughs. Feeling peaceful tonight.",
      archived:
        "The rain stopped by lunch and the whole street seemed to exhale. Walked an extra mile for no reason at all.",
    },
    5: {
      label: "Radiant",
      excerpt:
        "We watched the sunrise from the ridge. The air was crisp and the city below was silent. I want to keep this feeling of possibility.",
      archived:
        "Everything clicked. A cold morning, a clear view, and the sense that the year has turned in the right direction.",
    },
  };

  const current = readings[mood]!;
  const oneYearAgo = `${Number(DEMO_TODAY.slice(0, 4)) - 1}${DEMO_TODAY.slice(4)}`;
  const recall = readings[mood]!.archived;

  const onRadioKeyDown = (event: React.KeyboardEvent, level: number) => {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    let next = level;
    if (event.key === "ArrowRight" || event.key === "ArrowDown")
      next = level === 5 ? 1 : level + 1;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp")
      next = level === 1 ? 5 : level - 1;
    if (event.key === "Home") next = 1;
    if (event.key === "End") next = 5;
    setMood(next);
    radioRefs.current[next - 1]?.focus();
  };

  return (
    <figure
      className="border-border bg-card relative m-0 overflow-hidden rounded-lg border"
      aria-label="Sample observation plate: a day's entry, its mood reading, and the same date one year earlier"
    >
      <div
        aria-hidden="true"
        className="almanac-field pointer-events-none absolute inset-0"
      />

      <div className="relative">
        {/* Instrument header: title first, then a hairline, then readout. */}
        <div className="px-5 pt-5 sm:px-6 sm:pt-6">
          <div className="flex items-start justify-between gap-4">
            <h3 className="text-h3 text-foreground m-0 font-serif">
              A day, kept.
            </h3>
            <span className="border-border text-muted-foreground mt-0.5 rounded-full border px-2 py-0.5 text-caption whitespace-nowrap">
              Sample entry
            </span>
          </div>
          <p className="text-readout text-muted-foreground border-border mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t pt-3">
            <span className="text-foreground">
              {formatDemoDate(DEMO_TODAY)}
            </span>
            <span aria-hidden="true" className="text-tick">
              /
            </span>
            <span>
              <span className="text-foreground tabular-nums">412</span> words
            </span>
            <span aria-hidden="true" className="text-tick">
              /
            </span>
            <span>entry</span>
            <span
              aria-hidden="true"
              className="bg-success ml-auto inline-flex h-1.5 w-1.5 rounded-full"
            />
            <span className="sr-only">Saved and encrypted on this device</span>
          </p>
        </div>

        <div className="space-y-5 px-5 pt-5 pb-5 sm:px-6 sm:pb-6">
          <div className="space-y-2">
            <PanelLabel as="h3">The entry</PanelLabel>
            <p className="text-journal text-foreground m-0 [--journal-size:1.0625rem] [--journal-leading:1.65]">
              {current.excerpt}
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <PanelLabel>Mood reading</PanelLabel>
              <p className="text-readout m-0 flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${MOOD_DOT[mood]}`}
                />
                <span className={MOOD_TEXT[mood]}>{current.label}</span>
                <span className="text-muted-foreground tabular-nums">
                  {mood}/5
                </span>
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Sample mood reading"
              className="grid grid-cols-5 gap-1.5"
            >
              {[1, 2, 3, 4, 5].map((level) => {
                const selected = level === mood;
                return (
                  <button
                    key={level}
                    ref={(node) => {
                      radioRefs.current[level - 1] = node;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`${MOOD_LABEL[level]}, ${level} of 5`}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setMood(level)}
                    onKeyDown={(event) => onRadioKeyDown(event, level)}
                    className={`focus-visible:ring-ring flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-md border text-caption transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none ${
                      selected
                        ? "border-foreground bg-secondary text-foreground font-medium"
                        : "border-border text-muted-foreground hover:bg-secondary hover:text-foreground"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${MOOD_DOT[level]} ${
                        selected ? "" : "opacity-60"
                      }`}
                    />
                    {MOOD_LABEL[level]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-border space-y-1.5 border-t pt-4">
            <PanelLabel>
              This date, one year past
              <span className="text-muted-foreground normal-case">
                · {formatDemoDate(oneYearAgo, false)}
              </span>
            </PanelLabel>
            <p className="text-muted-foreground m-0 font-serif text-body italic">
              &ldquo;{recall}&rdquo;
            </p>
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-4">
            <a
              href={flashbackHref}
              className="text-foreground focus-visible:ring-ring inline-flex min-h-11 items-center gap-1 text-body-small font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              Read the flashback
            </a>
            <a
              href={exportHref}
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex min-h-11 items-center gap-1 text-body-small underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              Take it as plain text
            </a>
          </div>
        </div>

        <WeekField year={year} />
      </div>
    </figure>
  );
}

/** The latest seven days with their readings — the plate's footing rule. */
function WeekField({ year }: { year: PlotDay[] }) {
  const week = year.slice(-7);
  return (
    <div className="border-border bg-muted/40 border-t px-5 py-4 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <PanelLabel>Last seven days</PanelLabel>
        <p className="text-readout text-muted-foreground m-0">
          <span className="text-foreground tabular-nums">
            {week.filter((d) => d.count > 0).length}
          </span>{" "}
          of 7 kept
        </p>
      </div>
      <ul className="mt-3 grid grid-cols-7 gap-1.5" aria-label="Sample week">
        {week.map((day) => {
          const mood = day.mood;
          return (
            <li key={day.date} className="flex flex-col items-center gap-1.5">
              <span className="text-readout text-muted-foreground text-[0.625rem]">
                {WEEKDAYS[new Date(isoToUtc(day.date)).getUTCDay()]}
              </span>
              <span
                className={`grid h-9 w-full place-items-center rounded-sm border text-readout tabular-nums ${
                  mood
                    ? MOOD_CELL[mood]
                    : "text-muted-foreground border-dashed border-border"
                }`}
              >
                <span aria-hidden="true">
                  {mood ? <StarGlyph className="h-2.5 w-2.5" star={false} /> : "·"}
                </span>
                <span className="sr-only">
                  {formatDemoDate(day.date, false)}:{" "}
                  {mood ? MOOD_LABEL[mood] : "not written"}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
