import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MoodSelector } from "./mood-selector";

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

describe("MoodSelector", () => {
  beforeEach(() => stubMatchMedia());
  afterEach(cleanup);

  it("shows the five options with the current one checked", () => {
    render(<MoodSelector selected={3} onSelect={vi.fn()} />);

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(5);
    expect(screen.getByRole("radio", { name: "Even" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("offers a clear control only when a mood is set", () => {
    const { rerender } = render(
      <MoodSelector selected={null} onSelect={vi.fn()} />,
    );
    expect(screen.queryByRole("button", { name: "Clear mood" })).toBeNull();

    rerender(<MoodSelector selected={2} onSelect={vi.fn()} />);
    expect(
      screen.getByRole("button", { name: "Clear mood" }),
    ).toBeInTheDocument();
  });

  it("clears the mood with null", () => {
    const onSelect = vi.fn();
    render(<MoodSelector selected={2} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole("button", { name: "Clear mood" }));

    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it("cannot be changed while reading mode disables it", () => {
    const onSelect = vi.fn();
    render(<MoodSelector selected={2} onSelect={onSelect} disabled />);

    const good = screen.getByRole("radio", { name: "Good" });
    expect(good).toBeDisabled();
    fireEvent.click(good);
    expect(onSelect).not.toHaveBeenCalled();

    const clear = screen.getByRole("button", { name: "Clear mood" });
    expect(clear).toBeDisabled();
    fireEvent.click(clear);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
