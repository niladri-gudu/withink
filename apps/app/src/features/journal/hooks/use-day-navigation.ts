"use client";

import { useCallback, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";

import { ROUTES } from "@/constants/routes";
import { hasOpenModal, isEditableTarget } from "@/lib/keyboard";
import { backfillWindowStart } from "@/lib/utils/date";

import { useKnownLocalDays } from "../components/local-days-context";
import { resolveAdjacentDay, type AdjacentDay } from "../lib/adjacent-day";

interface UseDayNavigationOptions {
  date: string;
  today: string;
  backfillDays?: number;
  origin?: "entries" | "notebooks";
}

/**
 * Day-to-day navigation: adjacent targets, their hrefs, idle prefetch, and
 * the Alt+← / Alt+→ shortcut. Owns no document state.
 */
export function useDayNavigation({
  date,
  today,
  backfillDays,
  origin,
}: UseDayNavigationOptions) {
  const router = useRouter();
  const knownLocalDays = useKnownLocalDays();

  // The plan gives the lower bound for a NEW page; the local timeline gives
  // existence (an existing old page stays readable beyond that bound). The
  // encrypted gate already computed both — read them from context rather than
  // mounting a second timeline query.
  const windowStart = useMemo(() => {
    if (knownLocalDays) return knownLocalDays.windowStart;
    // Legacy accounts pass the server-side entitlement precisely.
    return backfillWindowStart(today, backfillDays ?? Number.POSITIVE_INFINITY);
  }, [knownLocalDays, today, backfillDays]);

  const hasEntry = useCallback(
    (target: string) => {
      // Unknown (legacy or keyless): allow the move and let the server-rendered
      // sealed screen explain an out-of-window empty day. Existing pages stay
      // readable either way.
      if (!knownLocalDays || !knownLocalDays.known) return true;
      return knownLocalDays.dates.has(target);
    },
    [knownLocalDays],
  );

  const adjacentContext = useMemo(
    () => ({ date, today, windowStart, hasEntry }),
    [date, today, windowStart, hasEntry],
  );
  const previousDay = useMemo(
    () => resolveAdjacentDay("prev", adjacentContext),
    [adjacentContext],
  );
  const nextDay = useMemo(
    () => resolveAdjacentDay("next", adjacentContext),
    [adjacentContext],
  );

  const buildDayHref = useCallback(
    (target: string) => {
      const params = new URLSearchParams({ today });
      if (origin === "entries" || origin === "notebooks") {
        params.set("from", origin);
      }
      return `${ROUTES.APP.ENTRY(target)}?${params.toString()}`;
    },
    [today, origin],
  );

  const navigateToDay = useCallback(
    (day: AdjacentDay) => {
      if (day.disabled) return;
      router.push(buildDayHref(day.date) as Parameters<typeof router.push>[0]);
    },
    [router, buildDayHref],
  );

  // Warm the neighbours' route payloads on an idle tick. Local-first accounts
  // still read their document from IndexedDB on mount; this only removes the
  // navigation churn, it never fetches entry content.
  useEffect(() => {
    const timer = setTimeout(() => {
      for (const day of [previousDay, nextDay]) {
        if (day.disabled) continue;
        router.prefetch(
          buildDayHref(day.date) as Parameters<typeof router.prefetch>[0],
        );
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [previousDay, nextDay, router, buildDayHref]);

  // Alt+← / Alt+→. Never while typing, never under an open overlay, and never
  // on auto-repeat (one press, one day).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (isEditableTarget(event.target) || hasOpenModal()) return;
      // The arrow is ours on a non-typing surface, even when disabled: this
      // is what stops the browser's own Alt+← history navigation.
      event.preventDefault();
      navigateToDay(event.key === "ArrowLeft" ? previousDay : nextDay);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [navigateToDay, previousDay, nextDay]);

  return { previousDay, nextDay, navigateToDay, buildDayHref };
}
