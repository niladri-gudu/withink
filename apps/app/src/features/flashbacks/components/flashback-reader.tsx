"use client";

import type { ComponentPropsWithoutRef, ComponentType } from "react";
import Link from "next/link";
import { Button } from "@withink/ui/button";
import { Skeleton } from "@withink/ui/skeleton";
import { cn } from "@withink/utils";
import {
  Angry,
  ArrowLeft,
  Frown,
  MailOpen,
  Meh,
  RefreshCw,
  Reply,
  Smile,
  SmilePlus,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { moodLabel } from "@/lib/moods";
import { formatDisplayDate } from "@/lib/utils/date";
import { PageHeader } from "@/features/app-shell/components/page-header";

import { resolvePreviousFlashbackDay } from "../lib/previous-day";
import { yearsBetween } from "./flashback-card-content";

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

/** A decrypted (or local plaintext) entry, ready to render. */
export interface FlashbackDisplayEntry {
  date: string;
  title: string;
  contentText: string;
  contentHtml: string;
  mood: number | null;
  wordCount: number;
}

interface FlashbackReaderProps {
  entry: FlashbackDisplayEntry | null;
  label: string;
  localToday: string;
  /** Shown while the local timeline / document is still resolving. */
  loading?: boolean;
  /** Omitted when there is no "another memory" source (e.g. local, no data). */
  onRefresh?: () => void;
  isRefreshing?: boolean;
  /** Friendly copy for a failed load; renders a retry instead of the empty state. */
  error?: string | null;
  /** Retry the failed load (shown only with `error` and `onRetry`). */
  onRetry?: () => void;
  /**
   * Every date with a page, when known. The Previous-day control only points
   * at a day that actually has a page, so it never dead-ends into an empty or
   * sealed day.
   */
  knownDates?: string[];
}

function todayHref(localToday: string) {
  return `${ROUTES.APP.ENTRY(localToday)}?today=${localToday}` as unknown as ComponentPropsWithoutRef<
    typeof Link
  >["href"];
}

/**
 * Presentational flashback reader shared by the server-entry path
 * (`FlashbackView`) and the local-first path (`FlashbackViewLocal`). Owns the
 * header, empty and error states, the editorial entry plate, and the
 * "show another" affordance; the caller owns where the memory comes from.
 */
export function FlashbackReader({
  entry,
  label,
  localToday,
  loading = false,
  onRefresh,
  isRefreshing = false,
  error = null,
  onRetry,
  knownDates,
}: FlashbackReaderProps) {
  const header = (suffix?: string) => (
    <PageHeader
      runningHead="Flashbacks"
      title="The"
      accent="flashbacks."
      description={suffix}
      today={localToday}
      action={
        <div className="flex flex-wrap items-center gap-2">
          {onRefresh && (
            <Button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              variant="outline"
              className="h-11 gap-1.5 sm:h-10"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")}
                aria-hidden="true"
              />
              Show another
            </Button>
          )}
          <Button asChild variant="ghost" className="h-11 gap-1.5 sm:h-10">
            <Link href={ROUTES.APP.DASHBOARD}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Today
            </Link>
          </Button>
        </div>
      }
    />
  );

  if (loading) {
    return (
      <div className="w-full space-y-8" aria-busy="true">
        {header()}
        <div className="border-border flex flex-col gap-8 border-t pt-8 lg:grid lg:grid-cols-[9rem_minmax(0,1fr)] lg:gap-12">
          <div className="space-y-3">
            <Skeleton className="h-16 w-24" />
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-3 w-20" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-9 w-3/4" />
            <div className="space-y-3 pt-3">
              {[100, 96, 90, 100, 84, 92, 60].map((w, i) => (
                <Skeleton key={i} className="h-5" style={{ width: `${w}%` }} />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!entry) {
    return (
      <div className="w-full space-y-8">
        {header("Reconnect with a day you have already lived.")}

        <div
          role={error ? "alert" : undefined}
          className="border-border relative isolate overflow-hidden border-t px-2 py-20 text-center sm:px-6"
        >
          <div
            aria-hidden="true"
            className="observation-field absolute inset-0 -z-10 opacity-80"
          />
          <span className="border-border bg-card text-muted-foreground mx-auto flex h-11 w-11 items-center justify-center rounded-lg border">
            {error ? (
              <RefreshCw className="h-5 w-5" aria-hidden="true" />
            ) : (
              <MailOpen className="h-5 w-5" aria-hidden="true" />
            )}
          </span>
          <h2 className="text-h2 text-foreground mx-auto mt-4 max-w-[22ch]">
            {error ? "This memory slipped out of reach" : "No flashbacks yet"}
          </h2>
          <p className="text-body text-muted-foreground mx-auto mt-2 max-w-[48ch]">
            {error
              ? error
              : "Flashbacks return entries from days already written. Once today has settled into the archive, they will begin to surface here."}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            {error && onRetry ? (
              <Button
                onClick={onRetry}
                disabled={isRefreshing}
                className="h-11 gap-1.5 px-5"
              >
                <RefreshCw
                  className={cn("h-4 w-4", isRefreshing && "animate-spin")}
                  aria-hidden="true"
                />
                Try again
              </Button>
            ) : (
              <Button asChild className="h-11 gap-1.5 px-5">
                <Link href={todayHref(localToday)}>
                  <Reply className="h-4 w-4" aria-hidden="true" />
                  Write today
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" className="h-11">
              <Link href={ROUTES.APP.ENTRIES}>View the timeline</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const MoodIcon = entry.mood ? moodIcons[entry.mood] : null;
  const moodColorClass = entry.mood
    ? moodColors[entry.mood]
    : "text-muted-foreground border-border";
  const moodText = moodLabel(entry.mood) ?? "No mood";
  const [, , day] = entry.date.split("-").map(Number);
  const yearsAgo = yearsBetween(entry.date, localToday);
  const isAnniversary = label.startsWith("Exactly");
  // Month/year/leap-safe, and only offered when that day actually has a page
  // (callers that do not know the archive fall back to the calendar rule).
  const previous = resolvePreviousFlashbackDay(entry.date, knownDates);

  return (
    <div className="w-full space-y-8">
      {header(
        error
          ? error
          : "A day from your own archive, returning to the same sky.",
      )}

      <article
        aria-busy={isRefreshing}
        aria-live="polite"
        className={cn(
          "border-border border-t pt-8 transition-[opacity,filter] duration-300",
          isRefreshing && "opacity-50",
        )}
      >
        <div className="grid gap-8 lg:grid-cols-[9rem_minmax(0,1fr)] lg:gap-12">
          {/* The date, plotted in the margin: the memory's own anchor */}
          <aside className="flex flex-row items-end gap-5 lg:sticky lg:top-10 lg:flex-col lg:items-start lg:self-start">
            <div>
              <time
                dateTime={entry.date}
                className="text-foreground block font-serif text-6xl leading-none font-semibold tracking-[-0.04em] tabular-nums lg:text-7xl"
              >
                {String(day ?? 0).padStart(2, "0")}
              </time>
              <p className="text-readout text-muted-foreground mt-2 tabular-nums">
                {formatDisplayDate(entry.date, {
                  month: "long",
                  weekday: "long",
                })}
                <br />
                {entry.date.slice(0, 4)}
              </p>
            </div>

            <div className="space-y-2 lg:mt-4 lg:w-full">
              <p className="text-readout text-foreground border-accent border-l-2 pl-2.5">
                {yearsAgo > 0
                  ? isAnniversary
                    ? `Exactly ${yearsAgo} ${yearsAgo === 1 ? "year" : "years"} ago`
                    : `${yearsAgo} ${yearsAgo === 1 ? "year" : "years"} ago`
                  : "This year"}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-sans text-xs font-medium",
                    moodColorClass,
                  )}
                >
                  {MoodIcon && (
                    <MoodIcon className="h-3 w-3" aria-hidden="true" />
                  )}
                  {moodText}
                </span>
                <span className="text-readout text-muted-foreground tabular-nums">
                  {entry.wordCount} {entry.wordCount === 1 ? "word" : "words"}
                </span>
              </div>
            </div>
          </aside>

          {/* The reading column */}
          <div className="min-w-0">
            <h2 className="text-hero text-foreground max-w-[24ch]">
              {entry.title || "Untitled Memory"}
            </h2>

            <div className="border-border mt-5 border-t" />
            <p className="text-readout text-muted-foreground mt-3">
              {label || "From your archive"}
            </p>

            <div className="mt-7">
              {entry.contentHtml ? (
                <div
                  className="tiptap max-w-[var(--reading-width)]"
                  dangerouslySetInnerHTML={{ __html: entry.contentHtml }}
                />
              ) : entry.contentText ? (
                <div
                  className="tiptap max-w-[var(--reading-width)] whitespace-pre-wrap"
                  style={{ maxWidth: "var(--reading-width)" }}
                >
                  {entry.contentText}
                </div>
              ) : (
                <p className="text-muted-foreground max-w-[var(--reading-width)] font-serif text-lg italic">
                  This memory is quiet, but it is still yours to revisit.
                </p>
              )}
            </div>

            <footer className="border-border mt-10 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <span className="text-readout text-muted-foreground">
                Written {formatDisplayDate(entry.date)} · withdrawn from the
                archive
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {/* Navigation within the archive: the same entry, and the
                    previous day only when a page exists there. */}
                {previous.written ? (
                  <Button asChild variant="ghost" size="sm" className="gap-1.5">
                    <Link
                      href={
                        `${ROUTES.APP.FLASHBACKS}?date=${previous.date}` as unknown as ComponentPropsWithoutRef<
                          typeof Link
                        >["href"]
                      }
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      Previous day
                    </Link>
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="gap-1.5"
                    disabled
                    title="No page was written on that day."
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Previous day
                  </Button>
                )}
                <Button asChild variant="outline" size="sm" className="gap-1.5">
                  <Link
                    href={
                      `${ROUTES.APP.ENTRY(entry.date)}?today=${localToday}` as unknown as ComponentPropsWithoutRef<
                        typeof Link
                      >["href"]
                    }
                  >
                    Open entry
                  </Link>
                </Button>
              </div>
            </footer>
          </div>
        </div>
      </article>

      <p className="text-readout text-muted-foreground flex items-center gap-3 border-t pt-4">
        <span aria-hidden="true" className="bg-accent h-px w-7" />
        One memory at a time, so reflection stays gentle.
      </p>
    </div>
  );
}
