"use client";

import * as React from "react";
import type { Route } from "next";
import Link from "next/link";
import { Skeleton } from "@withink/ui/skeleton";
import { cn } from "@withink/utils";
import { ArrowRight, Sparkles } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { safeDecryptText } from "@/lib/crypto-client";
import { formatDisplayDate } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";

import type { DecryptedEntry } from "../../journal/services/journal-service";

interface DashboardFlashbackCardProps {
  entry: DecryptedEntry | null;
  label: string;
  today: string;
  /** Entry fields are already plaintext (local-first path); skip decrypting. */
  plaintext?: boolean;
}

const SNIPPET_LENGTH = 260;

const moodText: Record<number, string> = {
  1: "text-mood-1",
  2: "text-mood-2",
  3: "text-mood-3",
  4: "text-mood-4",
  5: "text-mood-5",
};

/** Whole years between the entry's date and today, for the "ago" readout. */
export function yearsBetween(from: string, to: string): number {
  const fromYear = Number(from.split("-")[0]);
  const toYear = Number(to.split("-")[0]);
  if (!Number.isFinite(fromYear) || !Number.isFinite(toYear)) return 0;
  return Math.max(0, toYear - fromYear);
}

/**
 * The flashback feature panel: one real past entry, set as an editorial
 * excerpt with its year readout and mood. The page-level reader lives in
 * `FlashbackReader`; this is its dashboard preview. The whole plate opens the
 * flashbacks page, and the readout link goes straight to the entry itself.
 */
export function DashboardFlashbackCard({
  entry,
  label,
  today,
  plaintext = false,
}: DashboardFlashbackCardProps) {
  const { isClientEncrypted, masterKey } = useEncryption();
  const [decryptedTitle, setDecryptedTitle] = React.useState<string | null>(
    null,
  );
  const [decryptedText, setDecryptedText] = React.useState<string | null>(null);

  React.useEffect(() => {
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

  if (!entry) {
    return (
      <section
        aria-labelledby="flashback-panel-title"
        className="border-border bg-card flex flex-col rounded-lg border px-[var(--surface-pad)] pt-[var(--surface-pad)] pb-4"
      >
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="flashback-panel-title" className="text-title text-foreground">
            Flashback
          </h2>
          <Sparkles className="text-muted-foreground h-3.5 w-3.5" aria-hidden="true" />
        </div>
        <div className="py-6">
          <p className="text-body-small text-muted-foreground max-w-[46ch]">
            Memories return once there are entries to look back on. Write a
            few pages and they will surface here.
          </p>
        </div>
      </section>
    );
  }

  const isDecrypting = decryptedTitle === null || decryptedText === null;
  const text = (decryptedText ?? "").replace(/\s+/g, " ").trim();
  const snippet =
    text.length > SNIPPET_LENGTH
      ? `${text.slice(0, SNIPPET_LENGTH).trimEnd()}…`
      : text;
  const yearsAgo = yearsBetween(entry.date, today);

  return (
    <section
      aria-labelledby="flashback-panel-title"
      className="border-border bg-card flex flex-col rounded-lg border px-[var(--surface-pad)] pt-[var(--surface-pad)] pb-4"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="flashback-panel-title" className="text-title text-foreground">
          Flashback
        </h2>
        <Link
          href={ROUTES.APP.FLASHBACKS}
          className="text-readout text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          All flashbacks
        </Link>
      </div>

      <div className="border-border mt-3 border-t" />

      <div className="text-readout mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="text-foreground font-serif text-lg leading-none font-semibold normal-case tracking-tight tabular-nums">
          {entry.date.slice(5).replace("-", ".")}
          <span className="text-muted-foreground ml-1.5 text-base font-normal">
            {entry.date.slice(0, 4)}
          </span>
        </span>
        <span aria-hidden="true" className="bg-border h-3 w-px" />
        <span className="text-muted-foreground">
          {yearsAgo > 0 ? `${yearsAgo} ${yearsAgo === 1 ? "yr" : "yrs"} ago` : "Recent"}
        </span>
        {entry.mood && (
          <>
            <span aria-hidden="true" className="bg-border h-3 w-px" />
            <span className={cn(moodText[entry.mood])}>Mood {entry.mood}/5</span>
          </>
        )}
      </div>

      <div className="mt-3 flex-1">
        <h3 className="text-h3 text-foreground max-w-[30ch]">
          {isDecrypting ? (
            <Skeleton className="h-6 w-2/3" />
          ) : (
            decryptedTitle || "Untitled Entry"
          )}
        </h3>

        <div className="mt-3">
          {isDecrypting ? (
            <div className="space-y-2.5" aria-hidden="true">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
          ) : snippet ? (
            <p className="text-journal text-foreground/85 max-w-[58ch] line-clamp-4">
              {snippet}
            </p>
          ) : (
            <p className="text-muted-foreground font-serif text-base italic">
              This entry is quiet, but it is still yours to revisit.
            </p>
          )}
        </div>
      </div>

      <div className="border-border mt-4 flex items-center justify-between gap-3 border-t pt-3">
        <span className="text-readout text-muted-foreground truncate">
          {label || formatDisplayDate(entry.date, { month: "short", day: "numeric" })}
        </span>
        <Link
          href={`${ROUTES.APP.ENTRY(entry.date)}?today=${today}` as Route}
          className="text-accent-text hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1 rounded-md font-sans text-[0.8125rem] font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          Read entry
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
