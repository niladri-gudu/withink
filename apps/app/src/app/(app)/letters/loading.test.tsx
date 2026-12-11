import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import LettersLoading from "./loading";

describe("Letters loading skeleton", () => {
  it("uses the ruled letter list and reserves the header action", () => {
    const { container } = render(<LettersLoading />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
      "Letters to",
    );
    expect(screen.getByRole("button", { name: /new letter/i })).toBeDisabled();
    expect(container.querySelector("[aria-busy='true']")).toBeTruthy();
    expect(container.querySelector(".rounded-2xl")).toBeNull();
    expect(container.innerHTML).toContain("divide-y");
  });
});
