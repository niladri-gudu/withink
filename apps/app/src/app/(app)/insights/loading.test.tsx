import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import InsightsLoading from "./loading";

describe("Insights loading skeleton", () => {
  it("matches the loaded instrument layout instead of a card wall", () => {
    const { container } = render(<InsightsLoading />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
      "Private",
    );
    expect(container.querySelector("[aria-busy='true']")).toBeTruthy();
    expect(container.querySelector(".rounded-2xl")).toBeNull();
    expect(container.innerHTML).toContain("md:grid-cols-4");
    expect(container.innerHTML).toContain("border-b");
  });
});
