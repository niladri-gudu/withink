import { addDays } from "@/lib/utils/date";

/**
 * Which way the reader is moving through the journal.
 */
export type AdjacentDirection = "prev" | "next";

/**
 * Why the arrow is unavailable. Both reasons are explained in copy rather
 * than left as a dead control.
 */
export type AdjacentDisabledReason = "future" | "window";

export interface AdjacentDayContext {
  /** The page currently open. */
  date: string;
  /** The viewer's local today — the server's enforced upper bound. */
  today: string;
  /**
   * The oldest date a NEW page may be written (the plan's backfill window),
   * or null when the window is unlimited (Pro).
   */
  windowStart: string | null;
  /**
   * Whether a page already exists on a date. Existing pages stay readable and
   * editable at any age; the window only blocks creating a blank one.
   */
  hasEntry: (date: string) => boolean;
}

export interface AdjacentDay {
  date: string;
  disabled: boolean;
  disabledReason: AdjacentDisabledReason | null;
}

/**
 * Resolve the neighbouring day and whether the reader may move there.
 *
 * - `next` is disabled beyond today (the future is unwritten).
 * - `prev` is disabled only when the target is older than the writing window
 *   AND has no page — an old page that already exists is always readable.
 *
 * Date maths goes through `addDays`, so month, year and leap-day boundaries
 * roll over correctly.
 */
export function resolveAdjacentDay(
  direction: AdjacentDirection,
  context: AdjacentDayContext,
): AdjacentDay {
  const target = addDays(context.date, direction === "next" ? 1 : -1);

  if (direction === "next" && target > context.today) {
    return { date: target, disabled: true, disabledReason: "future" };
  }

  if (
    direction === "prev" &&
    context.windowStart !== null &&
    target < context.windowStart &&
    !context.hasEntry(target)
  ) {
    return { date: target, disabled: true, disabledReason: "window" };
  }

  return { date: target, disabled: false, disabledReason: null };
}

/** Plain-language explanation shown in the disabled arrow's title. */
export function describeAdjacentDayReason(
  reason: AdjacentDisabledReason,
): string {
  switch (reason) {
    case "future":
      return "The future is unwritten.";
    case "window":
      return "This day is outside your writing window. Pages you already wrote stay readable.";
  }
}
