import { addDays } from "@/lib/utils/date";

export interface PreviousFlashbackDay {
  /** The calendar day before the memory (month/year/leap safe). */
  date: string;
  /**
   * Whether a page exists there. `true` when the caller does not know the
   * archive dates (legacy fallback); otherwise the exact local answer.
   */
  written: boolean;
}

/**
 * Resolve the Previous-day target for a flashback. Kept pure so the boundary
 * maths and the "empty day" guard are unit-tested without a router.
 */
export function resolvePreviousFlashbackDay(
  date: string,
  knownDates?: string[],
): PreviousFlashbackDay {
  const previous = addDays(date, -1);
  return {
    date: previous,
    written: knownDates ? knownDates.includes(previous) : true,
  };
}
