/* ───────────────────────────────────────────────────────────────────────────
   Demo data for the landing vignettes. Everything here is generated
   deterministically from a small hash of each date's ISO string, so the
   illustrations are identical on every render (server and client) and are
   never presented as real data. Today is fixed at 2026-11-28 so the readouts
   agree with each other.
   ───────────────────────────────────────────────────────────────────────── */

export const DEMO_TODAY = "2026-11-28";

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** One plotted day (the plateau of @withink/core/insights `HeatmapDay`). */
export interface PlotDay {
  date: string;
  count: number;
  wordCount: number;
  mood: number | null;
}

export function formatDemoDate(iso: string, withYear = true) {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    ...(withYear ? { year: "numeric" as const } : {}),
  });
}

const DAY_MS = 86_400_000;

export function isoToUtc(iso: string) {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

function utcToIso(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** A small hash so each day's "reading" is stable across renders. */
function seedFromDate(iso: string) {
  return iso
    .split("")
    .reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 9973, 7);
}

/**
 * Sample heatmap: one year ending at the demo today, aligned to Sunday so the
 * grid reads like a calendar. Weekends and occasional quiet gaps are left
 * unwritten so the field reads like a real year rather than a full grid.
 */
export function buildDemoYear(today = DEMO_TODAY): PlotDay[] {
  const end = isoToUtc(today);
  const start = end - 364 * DAY_MS;
  const startWeekday = new Date(start).getUTCDay();
  const aligned = start - startWeekday * DAY_MS;
  const days: PlotDay[] = [];

  for (let ms = aligned; ms <= end; ms += DAY_MS) {
    const iso = utcToIso(ms);
    const seed = seedFromDate(iso);
    const weekday = new Date(ms).getUTCDay();
    const quiet = seed % 9 === 0 || (weekday === 6 && seed % 3 === 0);
    if (ms < start || quiet) {
      days.push({ date: iso, count: 0, wordCount: 0, mood: null });
      continue;
    }
    days.push({
      date: iso,
      count: 1,
      wordCount: 120 + (seed % 380),
      mood: 2 + (seed % 4), // 2..5, weighted a little brighter
    });
  }
  return days;
}
