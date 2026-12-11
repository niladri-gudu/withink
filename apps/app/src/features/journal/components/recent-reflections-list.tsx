"use client";

import { useEffect, useMemo, useState, type ComponentType } from "react";
import type { Route } from "next";
import Link from "next/link";
import { Button } from "@withink/ui/button";
import { Skeleton } from "@withink/ui/skeleton";
import { cn } from "@withink/utils";
import {
  Angry,
  ArrowRight,
  Frown,
  Meh,
  Smile,
  SmilePlus,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { safeDecryptText } from "@/lib/crypto-client";
import { moodLabel } from "@/lib/moods";
import { formatDisplayDate } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";

import { useLocalJournal } from "../hooks/use-local-journal";

const moodIcons: Record<number, ComponentType<{ className?: string }>> = {
  1: Angry,
  2: Frown,
  3: Meh,
  4: Smile,
  5: SmilePlus,
};

const moodColors: Record<number, string> = {
  1: "text-mood-1 bg-mood-1-bg border-mood-1-border",
  2: "text-mood-2 bg-mood-2-bg border-mood-2-border",
  3: "text-mood-3 bg-mood-3-bg border-mood-3-border",
  4: "text-mood-4 bg-mood-4-bg border-mood-4-border",
  5: "text-mood-5 bg-mood-5-bg border-mood-5-border",
};

/** Only the fields this list renders; `DecryptedEntry` is assignable. */
interface ReflectionItem {
  date: string;
  title: string;
  mood: number | null;
}

interface RecentReflectionsListProps {
  initialEntries: ReflectionItem[];
  today: string;
  /** Whether the account uses client-side encryption. Server-derived so the
   *  SSR HTML renders skeletons instead of ciphertext blobs for ZK users. */
  encrypted?: boolean;
  /** Read the latest entries from the local-first timeline (ZK only). */
  local?: boolean;
}

/**
 * The latest entries as an index: each row opens with the day's numeral in the
 * left column, then the title, mood mark, and date readout. Rows are divided
 * by hairlines, never boxed.
 */
export function RecentReflectionsList({
  initialEntries,
  today,
  encrypted = false,
  local = false,
}: RecentReflectionsListProps) {
  const { isClientEncrypted, masterKey } = useEncryption();
  const localJournal = useLocalJournal(today);
  const useLocal = local && localJournal.isLocal;

  const [decryptedEntries, setDecryptedEntries] =
    useState<ReflectionItem[]>(initialEntries);
  const [ready, setReady] = useState(!encrypted);

  useEffect(() => {
    if (useLocal) return;
    let cancelled = false;
    const decryptEntries = async () => {
      if (isClientEncrypted || encrypted) {
        if (!masterKey) {
          if (!cancelled) setReady(false);
          return;
        }
        const decrypted: ReflectionItem[] = [];
        for (const entry of initialEntries) {
          const title = await safeDecryptText(entry.title || "", masterKey);
          decrypted.push({
            ...entry,
            title: title || "Untitled Entry",
          });
        }
        if (cancelled) return;
        setDecryptedEntries(decrypted);
        setReady(true);
      } else {
        if (cancelled) return;
        setDecryptedEntries(initialEntries);
        setReady(true);
      }
    };
    decryptEntries();
    return () => {
      cancelled = true;
    };
  }, [initialEntries, isClientEncrypted, masterKey, encrypted, useLocal]);

  const entries = useMemo<ReflectionItem[]>(() => {
    if (!useLocal) return decryptedEntries;
    return localJournal.timeline.slice(0, 3).map((entry) => ({
      date: entry.date,
      title: entry.title,
      mood: entry.mood,
    }));
  }, [useLocal, decryptedEntries, localJournal.timeline]);

  const isReady = useLocal
    ? !localJournal.isLoading && !localJournal.isWarming
    : ready;

  if (!isReady) {
    return (
      <ul className="divide-border divide-y" aria-busy="true">
        {[1, 2, 3].map((i) => (
          <li key={i} className="flex items-center gap-3 py-3">
            <Skeleton className="h-7 w-7 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-2.5 w-2/5" />
            </div>
          </li>
        ))}
      </ul>
    );
  }

  if (entries.length === 0) {
    return (
      <div className="py-8">
        <p className="text-body-small text-muted-foreground">
          No entries yet. Today&apos;s page will be the first.
        </p>
        <Button asChild variant="outline" className="mt-4 h-9">
          <Link
            href={
              `${ROUTES.APP.ENTRY(today)}?today=${today}` as unknown as Route
            }
          >
            Write today&apos;s entry
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <ul className="divide-border divide-y">
        {entries.map((entry) => {
          const MoodIcon = entry.mood ? moodIcons[entry.mood] : null;
          const moodName = moodLabel(entry.mood);
          const day = entry.date.split("-")[2];

          return (
            <li key={entry.date}>
              <Link
                href={`${ROUTES.APP.ENTRY(entry.date)}?today=${today}` as Route}
                className="focus-visible:ring-ring group -mx-2 grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-md px-2 py-3 transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <span
                  aria-hidden="true"
                  className="text-foreground font-serif text-2xl leading-none font-semibold tracking-[-0.02em] tabular-nums"
                >
                  {day}
                </span>
                <span className="min-w-0">
                  <span className="text-foreground group-hover:text-accent-text block truncate font-serif text-[0.9375rem] font-semibold transition-colors">
                    {entry.title || "Untitled Entry"}
                  </span>
                  <span className="text-readout text-muted-foreground mt-0.5 block truncate">
                    {formatDisplayDate(entry.date, {
                      weekday: "short",
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                </span>
                {entry.mood ? (
                  <span
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-full border",
                      moodColors[entry.mood],
                    )}
                    title={moodName ? `Mood: ${moodName}` : undefined}
                  >
                    {MoodIcon && <MoodIcon className="h-3.5 w-3.5" />}
                    <span className="sr-only">
                      {moodName ? `Mood: ${moodName}` : "Mood"}
                    </span>
                  </span>
                ) : (
                  <span
                    aria-hidden="true"
                    className="border-tick h-2 w-2 rounded-full border"
                  />
                )}
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="border-border mt-1 border-t pt-3">
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="text-readout text-muted-foreground hover:text-foreground h-9 cursor-pointer gap-1.5 px-0 hover:bg-transparent"
        >
          <Link href={ROUTES.APP.ENTRIES}>
            View timeline
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </div>
  );
}
