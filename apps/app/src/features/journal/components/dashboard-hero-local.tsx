"use client";

import * as React from "react";
import type { CachedEntryMetadata } from "@withink/core/timeline";

import { addDays } from "@/lib/utils/date";

import { useLocalJournal } from "../hooks/use-local-journal";
import type { DecryptedEntry } from "../services/journal-service";
import { DashboardHeroSkeleton } from "./dashboard-hero-skeleton";
import { DashboardReadouts, type DashboardWeekDay } from "./dashboard-readouts";
import { TodayObservation } from "./today-observation";
import { YesterdayBanner } from "./yesterday-banner";

interface DashboardHeroLocalProps {
  today: string;
  yesterday: string;
}

/** Adapts a decrypted local metadata record to the plate's entry shape. */
function toPlainEntry(
  meta: CachedEntryMetadata | null,
  date: string,
): DecryptedEntry | null {
  if (!meta) return null;
  return {
    id: date,
    userId: "",
    date,
    title: meta.title,
    contentHtml: "",
    contentText: meta.contentText,
    contentJson: {},
    wordCount: meta.wordCount,
    mood: meta.mood,
    notebookId: meta.notebookId ?? null,
    createdAt: new Date(meta.createdAt ?? meta.updatedAt),
    updatedAt: new Date(meta.updatedAt),
  };
}

/**
 * Local-first hero: the same composition as the server hero, but today's
 * entry, the week strip, and the streak come from the decrypted IndexedDB
 * timeline. A warm cache renders immediately; a cold cache shows the hero
 * skeleton while the background pull fills IndexedDB.
 */
export function DashboardHeroLocal({
  today,
  yesterday,
}: DashboardHeroLocalProps) {
  const local = useLocalJournal(today);

  const todayMeta =
    local.timeline.find((entry) => entry.date === today) ?? null;
  const yesterdayMeta =
    local.timeline.find((entry) => entry.date === yesterday) ?? null;

  const todayEntry = React.useMemo(
    () => toPlainEntry(todayMeta, today),
    [todayMeta, today],
  );

  const week = React.useMemo<DashboardWeekDay[]>(() => {
    const written = new Set(local.timeline.map((entry) => entry.date));
    return Array.from({ length: 7 }, (_, index) => {
      const date = addDays(today, index - 6);
      return { date, written: written.has(date), isToday: date === today };
    });
  }, [local.timeline, today]);

  // isLoading = first local read; isWarming = first pull filling an empty
  // cache. Both should show the skeleton, never the "write today" empty state.
  if (local.isLoading || local.isWarming) {
    return <DashboardHeroSkeleton />;
  }

  return (
    <>
      {!yesterdayMeta && (
        <YesterdayBanner
          yesterday={yesterday}
          today={today}
          hasAnyEntries={local.streakData.totalEntries > 0}
        />
      )}

      <TodayObservation entry={todayEntry} today={today} plaintext />

      <DashboardReadouts
        week={week}
        currentStreak={local.streakData.currentStreak}
        totalEntries={local.streakData.totalEntries}
        todayEntry={todayEntry}
        totalWords={local.streakData.totalWords}
      />
    </>
  );
}
