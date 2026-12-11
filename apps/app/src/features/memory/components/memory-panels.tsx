"use client";

import * as React from "react";
import type { Route } from "next";
import Link from "next/link";
import { Button } from "@withink/ui/button";
import { cn } from "@withink/utils";
import type {
  MemoryDecision,
  MemoryEvidence,
  MemoryEvolutionPoint,
  MemoryResurfacingSection,
  MemoryThread,
} from "@withink/core/memory";

import { ROUTES } from "@/constants/routes";
import { formatDisplayDate } from "@/lib/utils/date";

/**
 * Presentation for the four Memory Instrument surfaces. Each panel renders
 * only what the engine returned: dated, verbatim evidence and links to the
 * source entry. Nothing here composes prose about the user, so the UI cannot
 * invent a memory the journal does not contain.
 *
 * Callers: `memory-view.tsx`, which owns data loading. No prior implementation
 * existed (`features/memory` is new this session). Consumes the public
 * `@withink/core/memory` result types and a dismissal set from
 * `lib/memory-dismissals.ts`.
 *
 * Mandate, verbatim: "Every result must lead to its actual source entry."
 * "Distinguish source material from derived interpretation." "Show actual
 * decisions recorded by the user."
 */

export interface MemoryQueryState<T> {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  refetch: () => void;
}

function EntryDateLink({
  date,
  className,
}: {
  date: string;
  className?: string;
}): React.ReactElement {
  return (
    <Link
      href={ROUTES.APP.ENTRY(date) as Route}
      className={cn(
        "text-readout text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:outline-none",
        className,
      )}
    >
      {formatDisplayDate(date, {
        weekday: undefined,
        month: "long",
        day: "numeric",
        year: "numeric",
      })}
    </Link>
  );
}

/** Dated, verbatim excerpts. The only text this surface ever quotes. */
export function EvidenceList({
  evidence,
}: {
  evidence: readonly MemoryEvidence[];
}): React.ReactElement {
  return (
    <ul className="border-border/70 mt-3 space-y-3 border-l pl-4">
      {evidence.map((item, index) => (
        <li key={`${item.date}:${item.anchor}:${index}`}>
          <EntryDateLink date={item.date} />
          <p className="text-hand text-foreground/90 mt-0.5 whitespace-pre-line">
            {item.excerpt}
          </p>
        </li>
      ))}
    </ul>
  );
}

function PanelLoading({ label }: { label: string }): React.ReactElement {
  return (
    <div role="status" aria-live="polite" className="space-y-3 py-6">
      <span className="sr-only">{label}</span>
      <div className="bg-secondary/70 h-3 w-2/5 animate-pulse rounded" />
      <div className="bg-secondary/50 h-3 w-full animate-pulse rounded" />
      <div className="bg-secondary/50 h-3 w-3/4 animate-pulse rounded" />
    </div>
  );
}

function PanelError({
  onRetry,
}: {
  onRetry: () => void;
}): React.ReactElement {
  return (
    <div
      role="alert"
      className="border-border/70 mt-4 flex flex-wrap items-center gap-3 border-y py-4"
    >
      <p className="text-body text-muted-foreground flex-1">
        The instrument could not read your history. Your journal is untouched.
      </p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

function EmptyNote({
  title,
  body,
}: {
  title: string;
  body: string;
}): React.ReactElement {
  return (
    <div className="border-border/70 mt-4 max-w-[62ch] border-t pt-5">
      <p className="text-body text-foreground">{title}</p>
      <p className="text-body text-muted-foreground mt-1">{body}</p>
    </div>
  );
}

function describeDaysAgo(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  if (days < 365) {
    const months = Math.max(1, Math.round(days / 30));
    return `${months} ${months === 1 ? "month" : "months"} ago`;
  }
  const years = Math.round(days / 365);
  return `about ${years} ${years === 1 ? "year" : "years"} ago`;
}

export function ThreadsPanel({
  query,
  onTrace,
}: {
  query: MemoryQueryState<MemoryThread[]>;
  onTrace: (term: string) => void;
}): React.ReactElement {
  if (query.isPending) return <PanelLoading label="Reading across your years" />;
  if (query.isError) return <PanelError onRetry={query.refetch} />;

  const threads = query.data ?? [];
  if (threads.length === 0) {
    return (
      <EmptyNote
        title="No recurring subjects yet."
        body="A thread appears when the same word keeps returning across at least two different years. Write a little longer and this surface will fill itself."
      />
    );
  }

  return (
    <ol className="divide-border/70 mt-2 divide-y">
      {threads.map((thread) => (
        <li key={thread.term} className="py-6 first:pt-3 last:pb-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-h2 text-foreground font-serif">
              {thread.term}
            </h2>
            <p className="text-readout text-muted-foreground">
              {thread.documentCount} entries · {thread.yearCount} years
            </p>
          </div>
          <p className="text-readout text-muted-foreground mt-0.5">
            {formatDisplayDate(thread.firstDate, {
              month: "short",
              year: "numeric",
            })}{" "}
            —{" "}
            {formatDisplayDate(thread.lastDate, {
              month: "short",
              year: "numeric",
            })}
          </p>
          <EvidenceList evidence={thread.evidence} />
          <Button
            variant="ghost"
            size="sm"
            className="mt-3 -ml-3"
            onClick={() => onTrace(thread.term)}
          >
            Trace its evolution
          </Button>
        </li>
      ))}
    </ol>
  );
}

export function EvolutionPanel({
  term,
  onTerm,
  query,
  suggestions,
}: {
  term: string;
  onTerm: (term: string) => void;
  query: MemoryQueryState<MemoryEvolutionPoint[]>;
  suggestions: readonly MemoryThread[];
}): React.ReactElement {
  return (
    <div>
      <form
        className="border-border/70 flex flex-wrap items-end gap-3 border-b pb-4"
        onSubmit={(event) => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get("term");
          onTerm(typeof value === "string" ? value.trim() : "");
        }}
      >
        <label className="flex-1">
          <span className="text-readout text-muted-foreground block">
            A word or phrase to follow
          </span>
          <input
            key={term}
            name="term"
            type="search"
            defaultValue={term}
            placeholder="river, work, patience…"
            className="border-border bg-transparent text-body focus-visible:border-foreground mt-1 w-full border-0 border-b py-1 outline-none"
          />
        </label>
        <Button type="submit" variant="outline" size="sm">
          Trace it
        </Button>
      </form>

      {!term && (
        <div className="mt-5">
          {suggestions.length > 0 ? (
            <>
              <p className="text-readout text-muted-foreground">
                Or follow a thread the journal already keeps:
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {suggestions.slice(0, 8).map((thread) => (
                  <button
                    key={thread.term}
                    type="button"
                    onClick={() => onTerm(thread.term)}
                    className="border-border hover:border-foreground/40 focus-visible:ring-ring rounded-full border px-3 py-1 text-[0.8125rem] transition-colors focus-visible:ring-2 focus-visible:outline-none"
                  >
                    {thread.term}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <EmptyNote
              title="Choose a word from your own writing."
              body="Every appearance is listed in date order with the sentence around it. Nothing is summarised or interpreted."
            />
          )}
        </div>
      )}

      {term && query.isPending && (
        <PanelLoading label={`Finding every mention of ${term}`} />
      )}
      {term && query.isError && <PanelError onRetry={query.refetch} />}

      {term && !query.isPending && !query.isError && (
        <div className="mt-5">
          <p className="text-readout text-muted-foreground" aria-live="polite">
            {(query.data ?? []).length} dated appearances of{" "}
            <span className="text-foreground font-medium">{term}</span>
          </p>
          {(query.data ?? []).length === 0 ? (
            <EmptyNote
              title="No appearances in your journal."
              body="That word is not in any entry on this device. Try a word you remember writing."
            />
          ) : (
            <ol className="divide-border/70 mt-2 divide-y">
              {(query.data ?? []).map((point) => (
                <li key={`${point.date}:${point.anchor}`} className="py-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <EntryDateLink date={point.date} />
                    <span className="text-readout text-muted-foreground">
                      {point.count}×
                    </span>
                  </div>
                  <p className="text-hand text-foreground/90 mt-1 whitespace-pre-line">
                    {point.excerpt}
                  </p>
                  {point.title && (
                    <p className="text-readout text-muted-foreground mt-1">
                      from “{point.title}”
                    </p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

export function DecisionsPanel({
  query,
}: {
  query: MemoryQueryState<MemoryDecision[]>;
}): React.ReactElement {
  if (query.isPending) return <PanelLoading label="Reading your decisions" />;
  if (query.isError) return <PanelError onRetry={query.refetch} />;

  const decisions = query.data ?? [];
  if (decisions.length === 0) {
    return (
      <EmptyNote
        title="No decisions recorded yet."
        body="Only lines you mark yourself appear here. Write a line that begins with ^decision and it will be kept, unjudged, for you to revisit later."
      />
    );
  }

  return (
    <ol className="divide-border/70 mt-2 divide-y">
      {decisions.map((decision) => (
        <li key={`${decision.date}:${decision.anchor}`} className="py-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <EntryDateLink date={decision.date} />
            <span className="text-readout text-muted-foreground">
              {describeDaysAgo(decision.daysAgo)}
            </span>
          </div>
          <p className="text-body text-foreground mt-1 whitespace-pre-line">
            {decision.text}
          </p>
          {decision.title && (
            <p className="text-readout text-muted-foreground mt-1">
              from “{decision.title}”
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

const SECTION_NOTE: Record<MemoryResurfacingSection["kind"], string> = {
  "on-this-day": "Written on this date in an earlier year.",
  decision: "A decision you recorded. The instrument does not judge outcomes.",
  thread: "A subject the journal keeps returning to.",
};

export function ResurfacePanel({
  query,
  dismissed,
  onDismiss,
}: {
  query: MemoryQueryState<MemoryResurfacingSection[]>;
  dismissed: ReadonlySet<string>;
  onDismiss: (hitIds: string[]) => void;
}): React.ReactElement {
  if (query.isPending) return <PanelLoading label="Looking back" />;
  if (query.isError) return <PanelError onRetry={query.refetch} />;

  const sections = (query.data ?? [])
    .map((section) => ({
      ...section,
      hits: section.hits.filter((hit) => !dismissed.has(hit.id)),
    }))
    .filter((section) => section.hits.length > 0);

  if (sections.length === 0) {
    return (
      <EmptyNote
        title="Nothing to resurface today."
        body="When an entry shares today's date, or a decision is old enough to be worth reading again, it will appear here. You can dismiss anything you would rather not see."
      />
    );
  }

  return (
    <div className="space-y-8">
      {sections.map((section) => (
        <section key={section.kind} aria-label={section.title}>
          <h2 className="text-h2 text-foreground font-serif">
            {section.title}
          </h2>
          <p className="text-readout text-muted-foreground mt-0.5">
            {SECTION_NOTE[section.kind]}
          </p>
          <ul className="divide-border/70 mt-2 divide-y">
            {section.hits.map((hit) => (
              <li key={hit.id} className="py-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <EntryDateLink date={hit.date} />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onDismiss([hit.id])}
                    aria-label={`Dismiss the memory from ${formatDisplayDate(
                      hit.date,
                      { month: "long", day: "numeric", year: "numeric" },
                    )}`}
                  >
                    Not now
                  </Button>
                </div>
                {hit.title && (
                  <p className="text-body text-foreground mt-1">{hit.title}</p>
                )}
                <EvidenceList evidence={hit.evidence} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
