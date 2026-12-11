import { addDays } from "@/lib/utils/date";

/**
 * The wall-clock origin a live clock renders from.
 *
 * Returning 0 during server render, hydration and the first painted frame
 * keeps every clock-derived readout mounting through one `null` → time path
 * instead of flashing a placeholder the moment the browser clock ticks.
 */
export function getClockOrigin(): number {
  return performance.timeOrigin;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** 24-hour `HH:mm`, the instrument readout format for a save time. */
export function formatClockTime(timestamp: number): string {
  const date = new Date(timestamp);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * `Today`, `Yesterday`, `Wed · 28 November`, or `September 2025` for a
 * long-ago page. The first two carry the full weekday/date underneath so the
 * instrument readout never loses the actual day.
 */
export function formatObservationDate(
  date: string,
  today: string | null,
): { primary: string; secondary: string } {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) {
    return { primary: date, secondary: "" };
  }
  const value = new Date(year, month - 1, day);
  if (today && (date === today || date === addDays(today, -1))) {
    return {
      primary: date === today ? "Today" : "Yesterday",
      secondary: value.toLocaleDateString("en-US", {
        weekday: "short",
        month: "long",
        day: "numeric",
      }),
    };
  }
  if (today && date.slice(0, 7) === today.slice(0, 7)) {
    return {
      primary: value.toLocaleDateString("en-US", { weekday: "short" }),
      secondary: value.toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
      }),
    };
  }
  return {
    primary: value.toLocaleDateString("en-US", { year: "numeric" }),
    secondary: value.toLocaleDateString("en-US", {
      weekday: "short",
      month: "long",
      day: "numeric",
    }),
  };
}
