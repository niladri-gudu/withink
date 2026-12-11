"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@withink/ui/button";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { ROUTES } from "@/constants/routes";
import type { StoredSyncConflict } from "@/lib/diary-cache-db";
import { getLocalDateString } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";

import {
  diaryCacheService,
  type ConflictPreview,
  type ConflictVersionPreview,
} from "../services/diary-cache-service";
import { journalSyncService } from "../services/journal-sync-service";

function formatLongDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatEdited(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  const sameDay = parsed.toDateString() === new Date().toDateString();
  const time = parsed.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (sameDay) return `edited ${time}`;
  const day = parsed.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  return `edited ${day}, ${time}`;
}

function wordsLabel(version: ConflictVersionPreview | null): string {
  if (!version) return "No preview available";
  const words = version.wordCount.toLocaleString();
  return `${words} word${version.wordCount === 1 ? "" : "s"}`;
}

/**
 * Reactively reports the conflict for one date, so the editor can surface the
 * conflict on the page it belongs to instead of only as a global card.
 */
export function useDateConflicts(date: string): {
  conflict: StoredSyncConflict | null;
  refresh: () => Promise<void>;
} {
  const [conflict, setConflict] = React.useState<StoredSyncConflict | null>(
    null,
  );

  const refresh = React.useCallback(async () => {
    const all = await diaryCacheService.getConflicts();
    setConflict(all.find((item) => item.date === date) ?? null);
  }, [date]);

  React.useEffect(() => {
    const timer = setTimeout(() => void refresh(), 0);
    const unsubscribe = journalSyncService.subscribe(() => void refresh());
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [refresh]);

  return { conflict, refresh };
}

function VersionRow({
  label,
  version,
  fallbackTitle,
  date,
}: {
  label: string;
  version: ConflictVersionPreview | null;
  fallbackTitle: string;
  date: string;
}) {
  const [reading, setReading] = React.useState(false);
  const edited = formatEdited(version?.editedAt ?? null);

  return (
    <div className="border-border/60 rounded-md border p-2.5">
      <p className="text-readout text-muted-foreground">{label}</p>
      <p className="text-foreground mt-0.5 truncate font-serif text-sm font-semibold">
        {version?.title ?? fallbackTitle}
      </p>
      <p className="text-caption text-muted-foreground">
        {wordsLabel(version)}
        {edited ? ` · ${edited}` : ""}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        {version?.excerpt ? (
          <button
            type="button"
            onClick={() => setReading((open) => !open)}
            aria-expanded={reading}
            className="text-caption text-accent-text cursor-pointer underline-offset-4 hover:underline"
          >
            {reading ? "Hide text" : "Read this version"}
          </button>
        ) : null}
        <Link
          href={ROUTES.APP.ENTRY(date) as never}
          className="text-caption text-accent-text underline-offset-4 hover:underline"
        >
          Open page
        </Link>
      </div>
      {reading && version?.excerpt ? (
        <p className="text-body-small text-muted-foreground mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap">
          {version.excerpt}
          {version.excerpt.length >= 320 ? "…" : ""}
        </p>
      ) : null}
    </div>
  );
}

/**
 * One conflict, with enough evidence — title, word count, last edit and a
 * client-side text preview for each side — to choose without leaving the
 * screen. Resolution is explicit; both encrypted versions survive until then.
 */
export function ConflictCard({
  conflict,
  onResolved,
}: {
  conflict: StoredSyncConflict;
  onResolved: () => void | Promise<void>;
}) {
  const { masterKey } = useEncryption();
  const [preview, setPreview] = React.useState<ConflictPreview | null>(null);
  const [busy, setBusy] = React.useState(false);

  const { date, kind, serverEntry, detectedAt } = conflict;
  React.useEffect(() => {
    if (!masterKey) return;
    let cancelled = false;
    void diaryCacheService
      .previewConflict(conflict, masterKey)
      .then((next) => {
        if (!cancelled) setPreview(next);
      })
      .catch(() => {
        if (!cancelled) setPreview({ local: null, remote: null });
      });
    return () => {
      cancelled = true;
    };
    // Preview only needs these stable facts; a refresh that recreates the
    // object must not force another decrypt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, kind, serverEntry, detectedAt, masterKey]);

  const resolve = async (choice: "local" | "remote") => {
    if (!masterKey) return;
    setBusy(true);
    try {
      const result = await diaryCacheService.resolveConflict(
        conflict.date,
        choice,
        masterKey,
        getLocalDateString(),
      );
      if (result.ok) {
        toast.success(
          choice === "local"
            ? "This device's version was saved to the cloud."
            : "The latest version was applied.",
        );
        await onResolved();
      } else {
        toast.error(result.error ?? "Could not resolve the conflict.");
      }
    } finally {
      setBusy(false);
    }
  };

  const remoteFallback =
    conflict.kind === "deleted"
      ? "Deleted on another device"
      : "Latest version unavailable until you reconnect";

  return (
    <article className="border-border bg-card rounded-lg border p-4 text-left shadow-sm">
      <div className="flex items-start gap-3">
        <AlertTriangle
          aria-hidden="true"
          className="text-accent mt-0.5 h-4 w-4 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="bg-accent h-px w-5" />
            <span className="text-readout text-muted-foreground">
              Sync conflict
            </span>
          </div>
          <p className="text-foreground mt-1 font-serif text-sm font-semibold">
            {conflict.kind === "deleted"
              ? "This page was deleted on another device"
              : "This page changed on another device"}
          </p>
          <p className="text-caption text-muted-foreground mt-0.5">
            {formatLongDate(conflict.date)}. Both versions are saved — choose
            which one to keep.
          </p>

          <div className="mt-3 grid gap-2">
            <VersionRow
              label="This device"
              version={preview?.local ?? null}
              fallbackTitle="Your version is safe on this device"
              date={conflict.date}
            />
            <VersionRow
              label="Latest from another device"
              version={preview?.remote ?? null}
              fallbackTitle={remoteFallback}
              date={conflict.date}
            />
          </div>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <Button
              size="sm"
              className="gap-2"
              disabled={busy || !masterKey}
              onClick={() => void resolve("local")}
            >
              {busy && (
                <Loader2
                  aria-hidden="true"
                  className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                />
              )}
              {conflict.kind === "deleted"
                ? "Restore this version"
                : "Keep this device's version"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !masterKey}
              onClick={() => void resolve("remote")}
            >
              {conflict.kind === "deleted" ? "Accept deletion" : "Use latest"}
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
