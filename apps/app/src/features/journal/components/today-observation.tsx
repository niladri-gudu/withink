"use client";

import {
  useEffect,
  useState,
  type ComponentPropsWithoutRef,
  type ComponentType,
} from "react";
import Link from "next/link";
import { Button } from "@withink/ui/button";
import { Skeleton } from "@withink/ui/skeleton";
import { cn } from "@withink/utils";
import {
  Angry,
  ArrowRight,
  FileText,
  Frown,
  Meh,
  PenLine,
  ShieldCheck,
  Smile,
  SmilePlus,
  X,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { safeDecryptText } from "@/lib/crypto-client";
import { moodLabel } from "@/lib/moods";
import { safeStorage } from "@/lib/safe-storage";
import { formatDisplayDate } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";

import type { DecryptedEntry } from "../services/journal-service";

/** One warm first-entry nudge; dismissal is per-device and permanent. */
const PROMPT_DISMISS_KEY = "withink-first-entry-prompt-dismissed";

const moodIcons: Record<number, ComponentType<{ className?: string }>> = {
  1: Angry,
  2: Frown,
  3: Meh,
  4: Smile,
  5: SmilePlus,
};

const moodText: Record<number, string> = {
  1: "text-mood-1",
  2: "text-mood-2",
  3: "text-mood-3",
  4: "text-mood-4",
  5: "text-mood-5",
};

const EXCERPT_LENGTH = 220;

function excerpt(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  return cleaned.length > EXCERPT_LENGTH
    ? `${cleaned.slice(0, EXCERPT_LENGTH).trimEnd()}…`
    : cleaned;
}

interface TodayObservationProps {
  entry: DecryptedEntry | null;
  today: string;
  /** Entry fields are already plaintext (local-first path); skip decrypting. */
  plaintext?: boolean;
}

function entryHref(today: string) {
  return `${ROUTES.APP.ENTRY(today)}?today=${today}` as unknown as ComponentPropsWithoutRef<
    typeof Link
  >["href"];
}

/**
 * Today's observation plate. A flat hairline surface — never a card in a grid:
 * the day is the subject. With an entry it reads as a quiet observation
 * (date readout, title, excerpt, mood, word count) and opens the editor;
 * without one it is the invitation to write, with the day's date plotted on
 * the observation field so the blank page still feels anchored.
 */
export function TodayObservation({
  entry,
  today,
  plaintext = false,
}: TodayObservationProps) {
  const { isClientEncrypted, masterKey } = useEncryption();
  const [decryptedTitle, setDecryptedTitle] = useState<string | null>(null);
  const [decryptedText, setDecryptedText] = useState<string | null>(null);

  // Resolved post-mount so the server HTML and hydration agree (storage is a
  // client-only signal). While unresolved we show the prompt, matching SSR.
  const [promptDismissed, setPromptDismissed] = useState(false);
  useEffect(() => {
    if (safeStorage.getItem(PROMPT_DISMISS_KEY) === "true") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only storage signal, intentionally set after mount
      setPromptDismissed(true);
    }
  }, []);

  const dismissPrompt = () => {
    safeStorage.setItem(PROMPT_DISMISS_KEY, "true");
    setPromptDismissed(true);
  };

  useEffect(() => {
    const decrypt = async () => {
      if (!entry) return;
      // Local-first: fields already came from the decrypted IndexedDB cache.
      if (plaintext) {
        setDecryptedTitle(entry.title || "Untitled Entry");
        setDecryptedText(entry.contentText || "");
        return;
      }
      if (isClientEncrypted && masterKey) {
        const title = await safeDecryptText(entry.title || "", masterKey);
        const text = await safeDecryptText(entry.contentText || "", masterKey);
        setDecryptedTitle(title || "Untitled Entry");
        setDecryptedText(text || "");
      } else {
        setDecryptedTitle(entry.title || "Untitled Entry");
        setDecryptedText(entry.contentText || "");
      }
    };
    decrypt();
  }, [entry, plaintext, isClientEncrypted, masterKey]);

  const displayDate = formatDisplayDate(today, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  if (!entry) {
    const [, month, day] = today.split("-");
    return (
      <section
        aria-labelledby="today-observation-title"
        className="border-border bg-card relative isolate overflow-hidden rounded-lg border"
      >
        <div
          aria-hidden="true"
          className="observation-field absolute inset-0 -z-10"
        />

        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-6 px-[var(--surface-pad)] pt-[var(--surface-pad)]">
          <div className="min-w-0 space-y-3">
            <div className="text-readout text-muted-foreground flex items-center gap-2">
              <span aria-hidden="true" className="bg-accent h-1.5 w-1.5 rounded-full" />
              <time dateTime={today}>Today · {displayDate}</time>
            </div>
            <h2
              id="today-observation-title"
              className="text-foreground text-h2 max-w-[24ch]"
            >
              A page waiting to be written
            </h2>
          </div>

          {/* The day, plotted: a large tabular numeral as the plate's anchor */}
          <div aria-hidden="true" className="hidden flex-col items-end sm:flex">
            <span className="text-foreground font-serif text-[4rem] leading-none font-semibold tracking-[-0.04em] tabular-nums">
              {day ?? "--"}
            </span>
            <span className="text-readout text-muted-foreground mt-2">
              Day / Month {month ?? "--"}
            </span>
          </div>
        </div>

        <div className="border-border mx-[var(--surface-pad)] mt-6 border-t" />

        <div className="space-y-6 px-[var(--surface-pad)] pt-6 pb-[var(--surface-pad)]">
          {promptDismissed ? (
            <p className="text-subtitle max-w-[54ch]">
              Take a brief moment to sit back, breathe, and write about how your
              day is going.
            </p>
          ) : (
            <div className="flex items-start gap-3">
              <span aria-hidden="true" className="border-accent/40 mt-2 block h-px w-7 shrink-0 border-t" />
              <p className="text-foreground/85 font-serif max-w-[48ch] text-lg leading-snug italic">
                What made today feel like today?
              </p>
              <button
                type="button"
                onClick={dismissPrompt}
                aria-label="Dismiss writing prompt"
                className="text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-ring -my-2.5 ml-auto flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none md:h-8 md:w-8"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <p className="text-caption text-muted-foreground">
            One page per day — come back to today&apos;s page as often as you
            like.
          </p>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-caption flex items-center gap-1.5">
              <ShieldCheck
                className="text-accent/80 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              Saves as you write — private, and only yours.
            </p>
            <Button asChild className="h-11 w-full sm:w-auto">
              <Link href={entryHref(today)}>
                <PenLine className="h-4 w-4" aria-hidden="true" />
                Today&apos;s page
              </Link>
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const isDecrypting = decryptedTitle === null || decryptedText === null;
  const MoodIcon = entry.mood ? moodIcons[entry.mood] : null;
  const body = decryptedText ? excerpt(decryptedText) : "";

  return (
    <section
      aria-labelledby="today-observation-title"
      className="border-border bg-card rounded-lg border"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-[var(--surface-pad)] pt-[var(--surface-pad)]">
        <div className="text-readout flex items-center gap-2">
          <span aria-hidden="true" className="bg-accent h-1.5 w-1.5 rounded-full" />
          <time dateTime={today} className="text-foreground">
            Today
          </time>
          <span aria-hidden="true" className="bg-border h-3 w-px" />
          <span className="text-muted-foreground">{displayDate}</span>
        </div>
        <span className="text-readout text-success flex items-center gap-1.5">
          <span aria-hidden="true" className="bg-success h-1.5 w-1.5 rounded-full" />
          Written
        </span>
      </div>

      <div className="px-[var(--surface-pad)] pt-4">
        <h2
          id="today-observation-title"
          className="text-foreground text-h2 max-w-[30ch]"
        >
          {isDecrypting ? (
            <Skeleton className="h-8 w-2/3" />
          ) : (
            decryptedTitle || "Untitled Entry"
          )}
        </h2>

        <div className="mt-4">
          {isDecrypting ? (
            <div className="space-y-2.5" aria-hidden="true">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-[94%]" />
              <Skeleton className="h-4 w-[70%]" />
            </div>
          ) : body ? (
            <p className="text-foreground/85 max-w-[64ch] font-serif line-clamp-4 text-[1.0625rem] leading-[1.7]">
              {body}
            </p>
          ) : (
            <p className="text-muted-foreground font-serif text-base italic">
              This entry is empty. Open it to write.
            </p>
          )}
        </div>
      </div>

      <div className="border-border mx-[var(--surface-pad)] mt-6 border-t" />

      <div className="flex flex-wrap items-center justify-between gap-3 px-[var(--surface-pad)] py-4">
        <div className="text-readout text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1">
          {entry.mood && MoodIcon ? (
            <span className={cn("flex items-center gap-1.5", moodText[entry.mood])}>
              <MoodIcon className="h-3.5 w-3.5" />
              {moodLabel(entry.mood)}
            </span>
          ) : (
            <span>No mood set</span>
          )}
          <span aria-hidden="true" className="bg-border h-3 w-px" />
          <span className="tabular-nums">
            {entry.wordCount} {entry.wordCount === 1 ? "word" : "words"}
          </span>
        </div>

        <Button asChild variant="outline" className="h-11 w-full sm:h-9 sm:w-auto">
          <Link href={entryHref(today)}>
            <FileText className="h-4 w-4" aria-hidden="true" />
            Open today&apos;s page
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </section>
  );
}
