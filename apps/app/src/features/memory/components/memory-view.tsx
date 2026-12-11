"use client";

import * as React from "react";
import type { Route } from "next";
import Link from "next/link";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Button } from "@withink/ui/button";
import { cn } from "@withink/utils";
import type {
  MemoryDecision,
  MemoryEvolutionPoint,
  MemoryResurfacingSection,
  MemoryThread,
} from "@withink/core/memory";

import { ROUTES } from "@/constants/routes";
import { PageHeader } from "@/features/app-shell/components/page-header";
import { useLocalJournal } from "@/features/journal/hooks/use-local-journal";
import { requestGlobalSearch } from "@/features/search/lib/search-events";
import { memoryInstrumentFor } from "@/features/search/services/memory-search";
import { useEncryption } from "@/providers/encryption-provider";

import {
  dismissMemories,
  parseDismissals,
  readDismissalsRaw,
  subscribeToDismissals,
} from "../lib/memory-dismissals";
import {
  DecisionsPanel,
  EvolutionPanel,
  ResurfacePanel,
  ThreadsPanel,
  type MemoryQueryState,
} from "./memory-panels";

/**
 * The Memory Instrument workspace.
 *
 * One coherent surface over the local index: Threads, Evolution, Decisions and
 * Resurfacing share the same evidence-only rows and the same source-entry
 * links. It is read-only by design — the journal editor remains the only writer
 * — and it never leaves the device.
 *
 * Callers: `app/(app)/memory/page.tsx`. No prior implementation existed.
 * Reads: the unlocked master key, the decrypted local timeline, the encrypted
 * memory index via `memoryInstrumentFor`, and per-account dismissals.
 * Writes: only device-local dismissal timestamps (`withink:memory:dismissed:*`).
 */

const VIEWS = [
  {
    id: "threads",
    label: "Threads",
    note: "Words that keep returning across different years.",
  },
  {
    id: "evolution",
    label: "Evolution",
    note: "Every dated appearance of one word, in order.",
  },
  {
    id: "decisions",
    label: "Decisions",
    note: "Only the lines you marked yourself with ^decision.",
  },
  {
    id: "resurface",
    label: "Resurface",
    note: "Older history, offered without interruption.",
  },
] as const;

type ViewId = (typeof VIEWS)[number]["id"];

function asQueryState<T>(
  query: UseQueryResult<T, Error>,
): MemoryQueryState<T> {
  return {
    data: query.data,
    isPending: query.isPending,
    isError: query.isError,
    refetch: () => {
      void query.refetch();
    },
  };
}

function MemoryFrame({
  localToday,
  children,
  action,
}: {
  localToday: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}): React.ReactElement {
  // The app shell already owns the page's max-width and padding; this is the
  // reading column inside it, not another page frame.
  return (
    <>
      <PageHeader
        runningHead="Memory"
        title="Memory"
        accent="instrument"
        description="A private index of your own history. Every result is a dated, verbatim excerpt from an entry you wrote."
        note="Computed on this device from your decrypted journal. Nothing is sent anywhere."
        today={localToday}
        action={action}
      />
      <div className="mt-8 w-full max-w-3xl">{children}</div>
    </>
  );
}

export function MemoryView({
  localToday,
  userId,
  accountEncrypted,
}: {
  localToday: string;
  userId: string;
  accountEncrypted: boolean;
}): React.ReactElement {
  const { masterKey } = useEncryption();
  const local = useLocalJournal(localToday);
  const [view, setView] = React.useState<ViewId>("threads");
  const [term, setTerm] = React.useState("");

  const instrument = React.useMemo(
    () => (masterKey ? memoryInstrumentFor(masterKey) : null),
    [masterKey],
  );

  // Never index a cache that is still being filled by the first sync. A save
  // after this point arrives on the write-path bus and updates the index
  // incrementally, so waiting for the initial pull loses nothing.
  const settled = !local.isLoading && !local.isWarming;
  // Gate on the account, not just the key: a legacy account must never build
  // or read the instrument, even if a key were somehow present.
  const ready = accountEncrypted && Boolean(instrument) && settled;

  const tabsRef = React.useRef<HTMLDivElement>(null);

  const focusTab = React.useCallback((index: number) => {
    const buttons = tabsRef.current?.querySelectorAll<HTMLButtonElement>(
      '[role="tab"]',
    );
    const button = buttons?.[index];
    button?.focus();
    button?.click();
  }, []);

  const onTabKeyDown = useCallbackKeyDown(focusTab);

  const threadsQuery = useQuery<MemoryThread[]>({
    queryKey: ["memory", "threads", userId, local.timeline.length],
    queryFn: () => instrument!.threads({ minDocuments: 2, limit: 24 }),
    enabled: ready && (view === "threads" || view === "evolution"),
    staleTime: 60_000,
  });

  const evolutionQuery = useQuery<MemoryEvolutionPoint[]>({
    queryKey: ["memory", "evolution", userId, term, local.timeline.length],
    queryFn: () => instrument!.evolution(term, { limit: 200 }),
    enabled: ready && view === "evolution" && term.length > 0,
    staleTime: 60_000,
  });

  const decisionsQuery = useQuery<MemoryDecision[]>({
    queryKey: ["memory", "decisions", userId, localToday, local.timeline.length],
    queryFn: () => instrument!.decisions({ today: localToday, limit: 200 }),
    enabled: ready && view === "decisions",
    staleTime: 60_000,
  });

  const resurfaceQuery = useQuery<MemoryResurfacingSection[]>({
    queryKey: ["memory", "resurface", userId, localToday, local.timeline.length],
    queryFn: () => instrument!.resurface({ today: localToday }),
    enabled: ready && view === "resurface",
    staleTime: 60_000,
  });

  const dismissalsRaw = React.useSyncExternalStore(
    subscribeToDismissals,
    () => readDismissalsRaw(userId),
    () => "",
  );
  const dismissed = React.useMemo(
    () => parseDismissals(dismissalsRaw),
    [dismissalsRaw],
  );
  const handleDismiss = React.useCallback(
    (ids: string[]) => {
      dismissMemories(userId, ids);
    },
    [userId],
  );

  const searchAction = (
    <Button variant="outline" size="sm" onClick={requestGlobalSearch}>
      Search entries
    </Button>
  );

  if (!accountEncrypted) {
    return (
      <MemoryFrame localToday={localToday} action={searchAction}>
        <div className="border-border/70 max-w-[62ch] border-t pt-5">
          <p className="text-body text-foreground">
            The Memory Instrument runs on your encrypted diary.
          </p>
          <p className="text-body text-muted-foreground mt-1">
            It reads the entries on this device and keeps its index encrypted.
            Turn on client-side encryption in Settings to use it.
          </p>
          <Button asChild variant="outline" size="sm" className="mt-4">
            <Link href={ROUTES.APP.SETTINGS as Route}>Open settings</Link>
          </Button>
        </div>
      </MemoryFrame>
    );
  }

  if (!masterKey) {
    return (
      <MemoryFrame localToday={localToday} action={searchAction}>
        <div className="border-border/70 max-w-[62ch] border-t pt-5">
          <p className="text-body text-foreground">Your diary is locked.</p>
          <p className="text-body text-muted-foreground mt-1">
            Unlock it and the instrument will read your history on this device.
          </p>
        </div>
      </MemoryFrame>
    );
  }

  return (
    <MemoryFrame localToday={localToday} action={searchAction}>
      <div
        ref={tabsRef}
        role="tablist"
        aria-label="Memory surfaces"
        className="border-border/70 flex flex-wrap gap-x-6 gap-y-2 border-b"
      >
        {VIEWS.map((item, index) => {
          const selected = view === item.id;
          return (
            <button
              key={item.id}
              id={`memory-tab-${item.id}`}
              role="tab"
              type="button"
              aria-selected={selected}
              aria-controls={`memory-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setView(item.id)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
              className={cn(
                "focus-visible:ring-ring relative pb-2.5 text-[0.9375rem] tracking-[-0.01em] transition-colors focus-visible:ring-2 focus-visible:outline-none",
                selected
                  ? "text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
              <span
                aria-hidden="true"
                className={cn(
                  "bg-accent absolute inset-x-0 -bottom-px h-px origin-left transition-transform duration-150",
                  selected ? "scale-x-100" : "scale-x-0",
                )}
              />
            </button>
          );
        })}
      </div>

      <p className="text-readout text-muted-foreground mt-3">
        {VIEWS.find((item) => item.id === view)?.note}
      </p>

      <div
        id={`memory-panel-${view}`}
        role="tabpanel"
        aria-labelledby={`memory-tab-${view}`}
        className="mt-4"
      >
        {!settled && (
          <div role="status" aria-live="polite" className="space-y-3 py-6">
            <span className="sr-only">Reading your local journal</span>
            <div className="bg-secondary/70 h-3 w-2/5 animate-pulse rounded" />
            <div className="bg-secondary/50 h-3 w-full animate-pulse rounded" />
            <div className="bg-secondary/50 h-3 w-3/4 animate-pulse rounded" />
          </div>
        )}

        {settled && local.error && (
          <div
            role="alert"
            className="border-border/70 flex flex-wrap items-center gap-3 border-y py-4"
          >
            <p className="text-body text-muted-foreground flex-1">
              Your local journal could not be read. This is not an empty diary.
            </p>
            <Button variant="outline" size="sm" onClick={local.retry}>
              Try again
            </Button>
          </div>
        )}

        {settled && !local.error && view === "threads" && (
          <ThreadsPanel
            query={asQueryState(threadsQuery)}
            onTrace={(nextTerm) => {
              setTerm(nextTerm);
              setView("evolution");
            }}
          />
        )}

        {settled && !local.error && view === "evolution" && (
          <EvolutionPanel
            term={term}
            onTerm={setTerm}
            query={asQueryState(evolutionQuery)}
            suggestions={threadsQuery.data ?? []}
          />
        )}

        {settled && !local.error && view === "decisions" && (
          <DecisionsPanel query={asQueryState(decisionsQuery)} />
        )}

        {settled && !local.error && view === "resurface" && (
          <ResurfacePanel
            query={asQueryState(resurfaceQuery)}
            dismissed={dismissed}
            onDismiss={handleDismiss}
          />
        )}
      </div>
    </MemoryFrame>
  );
}

/**
 * Roving tabindex: arrows move between tabs and activate them, Home/End jump
 * to the ends. Kept outside the component so the JSX stays readable.
 */
function useCallbackKeyDown(focusTab: (index: number) => void) {
  return React.useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      const last = VIEWS.length - 1;
      let next: number | null = null;
      if (event.key === "ArrowRight") next = index === last ? 0 : index + 1;
      else if (event.key === "ArrowLeft") next = index === 0 ? last : index - 1;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = last;
      if (next === null) return;
      event.preventDefault();
      focusTab(next);
    },
    [focusTab],
  );
}
