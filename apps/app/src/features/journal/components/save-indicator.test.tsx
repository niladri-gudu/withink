import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolveSaveState, SaveIndicator } from "./save-indicator";

/**
 * CORE-02 / CORE-14 / CORE-07: the save readout must never describe an idle,
 * offline, or terminally rejected save as actively syncing, and must stay
 * visible (as a quiet dot) in phone zen mode.
 */
function stubMatchMedia() {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("resolveSaveState", () => {
  beforeEach(() => stubMatchMedia());
  afterEach(cleanup);

  it("describes an offline pending save as waiting, never syncing", () => {
    const view = resolveSaveState("saved", "pending", false, Date.now());

    expect(view?.label).toMatch(/will sync when online/);
    expect(view?.label).not.toMatch(/Syncing/);
    expect(view?.pulsing).toBeFalsy();
  });

  it("says waiting to sync only when actually online", () => {
    const view = resolveSaveState("saved", "pending", true, Date.now());

    expect(view?.label).toMatch(/Waiting to sync/);
  });

  it("never claims a synced cloud copy while the device is offline", () => {
    // The sync store can briefly lag a local write; connectivity wins.
    const view = resolveSaveState("saved", "synced", false, Date.now());

    expect(view?.label).toMatch(/will sync when online/);
    expect(view?.label).not.toMatch(/Synced/);
  });

  it("reports a terminal rejection with the reason and a problem tone", () => {
    const view = resolveSaveState(
      "saved",
      "blocked",
      true,
      Date.now(),
      "This page is beyond your writing window.",
    );

    expect(view?.label).toBe("Not saved to cloud");
    expect(view?.tone).toBe("problem");
    expect(view?.announce).toContain(
      "This page is beyond your writing window.",
    );
  });

  it("keeps every phone state distinguishable, not just shorter", () => {
    const saved = Date.now();
    const cases = [
      resolveSaveState("saving", "pending", true, null),
      resolveSaveState("saved", "synced", true, saved),
      resolveSaveState("saved", "pending", true, saved),
      resolveSaveState("saved", "pending", false, saved),
      resolveSaveState("saved", "blocked", true, saved, "Plan limit."),
      resolveSaveState("saved", "blocked", false, saved, "Plan limit."),
      resolveSaveState("error", "pending", true, saved),
      resolveSaveState("locked", "pending", true, saved),
    ];
    for (const view of cases) {
      expect(view?.shortLabel).toBeTruthy();
    }
    const labels = cases.map((view) => view!.shortLabel);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("says nothing is being saved when the page could not be loaded", () => {
    const view = resolveSaveState("blocked", "synced", true, null);

    expect(view?.label).toBe("Not saving · page didn't load");
    expect(view?.tone).toBe("problem");
    expect(view?.announce).toMatch(/not being saved/);
  });

  it("does not promise a retry that cannot work while offline", () => {
    const view = resolveSaveState(
      "saved",
      "blocked",
      false,
      Date.now(),
      "Plan limit.",
    );

    expect(view?.key).toBe("blocked-offline");
    expect(view?.label).toMatch(/offline/);
    expect(view?.announce).toMatch(/Reconnect to retry/);
  });
});

describe("SaveIndicator", () => {
  beforeEach(() => {
    stubMatchMedia();
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: true,
    });
  });
  afterEach(cleanup);

  it("offers an explicit retry for a terminal cloud rejection", () => {
    const onRetry = vi.fn();
    render(
      <SaveIndicator
        status="saved"
        syncState="blocked"
        blockedReason="Beyond your plan."
        onRetry={onRetry}
      />,
    );

    const button = screen.getByRole("button", {
      name: /Not saved to cloud/,
    });
    fireEvent.click(button);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders an offline pending save as a quiet waiting label", () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });

    render(<SaveIndicator status="saved" syncState="pending" />);

    expect(screen.getByText(/will sync when online/)).toBeInTheDocument();
    expect(screen.queryByText(/Syncing/)).not.toBeInTheDocument();
  });

  it("keeps the save state visible in zen through the resting dot", () => {
    render(
      <SaveIndicator
        status="saved"
        syncState="pending"
        variant="resting"
        showAllStates
      />,
    );

    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("writes the non-synced phone state next to the dot, not colour alone", () => {
    render(
      <SaveIndicator
        status="saved"
        syncState="pending"
        variant="resting"
        showAllStates
      />,
    );

    expect(screen.getByText("Local · waiting")).toBeInTheDocument();
  });

  it("keeps the retry action for a blocked state but not while offline", () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <SaveIndicator
        status="saved"
        syncState="blocked"
        onRetry={onRetry}
        variant="resting"
        showAllStates
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Not saved · Retry/ }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    rerender(
      <SaveIndicator
        status="saved"
        syncState="blocked"
        onRetry={onRetry}
        variant="resting"
        showAllStates
      />,
    );
    expect(
      screen.queryByRole("button", { name: /Retry/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Not saved · offline")).toBeInTheDocument();
  });

  it("does not show a resting dot for a pending save outside zen", () => {
    render(
      <SaveIndicator status="saved" syncState="pending" variant="resting" />,
    );

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
