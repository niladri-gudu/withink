"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Mail } from "lucide-react";

import { decryptText, isCiphertext } from "@/lib/crypto-client";
import { formatDisplayDate } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";
import type { LetterMetaRecord } from "@/features/letters/services/letter-service";

/**
 * The one quiet envelope on the Today page: a ruled row that reads "a letter
 * arrived for you." Titles decrypt locally under zero-knowledge; a skeleton
 * stroke holds the line until the master key lands.
 */
export function LetterArrivalCard({
  letters,
  accountEncrypted,
}: {
  letters: LetterMetaRecord[];
  accountEncrypted: boolean;
}) {
  const { isClientEncrypted, masterKey } = useEncryption();
  const encrypted = accountEncrypted && isClientEncrypted;

  const [titles, setTitles] = useState<Record<string, string>>({});
  const ready = !encrypted || Object.keys(titles).length >= letters.length;

  useEffect(() => {
    if (!encrypted || !masterKey) return;
    let cancelled = false;
    void (async () => {
      const next: Record<string, string> = {};
      for (const letter of letters) {
        next[letter.id] =
          letter.title && isCiphertext(letter.title)
            ? await decryptText(letter.title, masterKey).catch(() => "")
            : letter.title;
        if (cancelled) return;
      }
      setTitles(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [encrypted, masterKey, letters]);

  const [letter] = letters;
  if (!letter) return null;
  const extraCount = letters.length - 1;

  return (
    <Link
      href="/letters"
      aria-label={`A letter arrived: ${ready ? titles[letter.id] || "an untitled letter" : "loading"}. Open your letters.`}
      className="group border-border hover:border-accent/60 focus-visible:ring-ring flex items-center gap-4 border-y py-4 transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none"
    >
      <span
        aria-hidden="true"
        className="border-accent/40 bg-accent-soft text-accent flex size-10 shrink-0 items-center justify-center rounded-md border"
      >
        <Mail className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-readout text-accent-text block">
          A letter arrived for you
        </span>
        {!ready ? (
          <span className="bg-muted mt-1.5 block h-4 w-2/3 animate-pulse rounded-sm" />
        ) : (
          <span className="text-title text-foreground mt-1 block truncate">
            {titles[letter.id] || "An untitled letter"}
          </span>
        )}
        <span className="text-readout text-muted-foreground mt-1.5 block tabular-nums">
          written{" "}
          {formatDisplayDate(letter.createdAt.slice(0, 10), {
            year: undefined,
          })}{" "}
          / opened {formatDisplayDate(letter.unlockDate, { year: undefined })}
          {extraCount > 0
            ? ` / ${extraCount} more waiting`
            : ""}
        </span>
      </span>
      <ArrowRight
        aria-hidden="true"
        className="text-tick group-hover:text-accent h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5"
      />
    </Link>
  );
}
