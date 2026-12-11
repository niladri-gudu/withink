import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  MemoryDecision,
  MemoryEvolutionPoint,
  MemoryResurfacingSection,
  MemoryThread,
} from "@withink/core/memory";

import { MemoryView } from "./memory-view";

/**
 * Behaviour under test: the new Memory Instrument surface (`memory-view.tsx`,
 * created this session; it had no prior test). Asserts that every row links to
 * its real source entry, that tab switching queries the right capability, that
 * a dismissal actually removes the item and persists device-locally, and that
 * locked/legacy states never pretend to have data.
 *
 * Mandate, verbatim: "Every result must lead to its actual source entry."
 * "Respect user dismissal and preferences." "Empty, loading, error, and locked
 * states work."
 */

const encryption = vi.hoisted(() => ({
  value: { masterKey: {} as CryptoKey | null },
}));

vi.mock("@/providers/encryption-provider", () => ({
  useEncryption: () => encryption.value,
}));

const local = vi.hoisted(() => ({
  value: {
    timeline: [{ date: "2021-03-15" }],
    calendarEntries: [],
    streakData: {
      currentStreak: 0,
      totalEntries: 1,
      totalWords: 10,
      averageWords: 10,
    },
    isLoading: false,
    isWarming: false,
    isLocal: true,
    error: false,
    retry: vi.fn(),
  },
}));

vi.mock("@/features/journal/hooks/use-local-journal", () => ({
  useLocalJournal: () => local.value,
}));

const THREADS: MemoryThread[] = [
  {
    term: "river",
    documentCount: 3,
    yearCount: 2,
    firstDate: "2021-03-15",
    lastDate: "2023-11-20",
    score: 7,
    evidence: [
      {
        date: "2021-03-15",
        excerpt: "I walked by the river and thought about patience.",
        kind: "body",
        anchor: 0,
      },
    ],
  },
];

const POINTS: MemoryEvolutionPoint[] = [
  {
    date: "2022-07-04",
    title: "Work",
    excerpt: "The river question came back at work.",
    anchor: 4,
    count: 2,
  },
];

const DECISIONS: MemoryDecision[] = [
  {
    date: "2022-01-02",
    title: "A turn",
    text: "I will stop taking the night shift.",
    anchor: 8,
    daysAgo: 400,
  },
];

const SECTIONS: MemoryResurfacingSection[] = [
  {
    kind: "on-this-day",
    title: "On this day",
    hits: [
      {
        id: "on-this-day:2021-03-15",
        kind: "resurface",
        date: "2021-03-15",
        title: "River walk",
        score: 0,
        evidence: [
          {
            date: "2021-03-15",
            excerpt: "I walked by the river and thought about patience.",
            kind: "body",
            anchor: 0,
          },
        ],
      },
    ],
  },
];

const instrument = vi.hoisted(() => ({
  value: {
    threads: vi.fn(),
    evolution: vi.fn(),
    decisions: vi.fn(),
    resurface: vi.fn(),
  },
}));

vi.mock("@/features/search/services/memory-search", () => ({
  memoryInstrumentFor: () => instrument.value,
}));

function renderView(
  props: Partial<React.ComponentProps<typeof MemoryView>> = {},
): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryView
        localToday="2026-12-11"
        userId="user_ada"
        accountEncrypted
        {...props}
      />
    </QueryClientProvider>,
  );
}

describe("MemoryView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    encryption.value = { masterKey: {} as CryptoKey };
    instrument.value.threads.mockResolvedValue(THREADS);
    instrument.value.evolution.mockResolvedValue(POINTS);
    instrument.value.decisions.mockResolvedValue(DECISIONS);
    instrument.value.resurface.mockResolvedValue(SECTIONS);
  });

  afterEach(() => {
    cleanup();
  });

  it("shows threads with verbatim evidence linking to the source entry", async () => {
    renderView();

    expect(await screen.findByRole("heading", { name: "river" })).toBeVisible();
    expect(screen.getByText("3 entries · 2 years")).toBeVisible();
    const evidenceLink = screen.getByRole("link", { name: /March 15, 2021/ });
    expect(evidenceLink).toHaveAttribute("href", "/entries/2021-03-15");
    expect(
      screen.getByText("I walked by the river and thought about patience."),
    ).toBeVisible();
  });

  it("traces a thread into the evolution surface", async () => {
    renderView();
    fireEvent.click(
      await screen.findByRole("button", { name: "Trace its evolution" }),
    );

    expect(await screen.findByText(/dated appearances of/)).toBeVisible();
    expect(
      screen.getByText("The river question came back at work."),
    ).toBeVisible();
    expect(instrument.value.evolution).toHaveBeenCalledWith("river", {
      limit: 200,
    });
  });

  it("lists only the decisions the user marked", async () => {
    renderView();
    fireEvent.click(screen.getByRole("tab", { name: "Decisions" }));

    expect(
      await screen.findByText("I will stop taking the night shift."),
    ).toBeVisible();
    expect(screen.getByText("about 1 year ago")).toBeVisible();
  });

  it("removes a dismissed memory and remembers it per account", async () => {
    renderView();
    fireEvent.click(screen.getByRole("tab", { name: "Resurface" }));

    expect(await screen.findByText("River walk")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Dismiss the memory/ }));

    // The dismissal store notifies synchronously, so the row is already gone.
    expect(screen.queryByText("River walk")).toBeNull();
    const stored = JSON.parse(
      window.localStorage.getItem("withink:memory:dismissed:user_ada") ?? "{}",
    ) as Record<string, number>;
    expect(Object.keys(stored)).toEqual(["on-this-day:2021-03-15"]);
  });

  it("uses arrow keys to move between surfaces", async () => {
    renderView();
    const firstTab = await screen.findByRole("tab", { name: "Threads" });
    fireEvent.keyDown(firstTab, { key: "End" });

    expect(screen.getByRole("tab", { name: "Resurface" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      await screen.findByRole("region", { name: "On this day" }),
    ).toBeVisible();
  });

  it("never loads the engine for an unencrypted account", async () => {
    renderView({ accountEncrypted: false });

    expect(
      screen.getByText("The Memory Instrument runs on your encrypted diary."),
    ).toBeVisible();
    expect(instrument.value.threads).not.toHaveBeenCalled();
  });

  it("shows the locked state without a master key", async () => {
    encryption.value = { masterKey: null };
    renderView();

    expect(screen.getByText("Your diary is locked.")).toBeVisible();
    expect(instrument.value.threads).not.toHaveBeenCalled();
  });
});
