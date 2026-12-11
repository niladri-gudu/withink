import { fireEvent, render, screen } from "@testing-library/react";
import { CreditCard } from "lucide-react";
import { describe, expect, it, vi } from "vitest";

import { SettingSection } from "./settings-ui";

describe("SettingSection", () => {
  it("exposes a stable anchor id and reports disclosure changes", () => {
    const onOpenChange = vi.fn();
    render(
      <SettingSection
        id="billing"
        icon={CreditCard}
        title="Plan & billing"
        description="Your plan and subscription."
        open={false}
        onOpenChange={onOpenChange}
      >
        <p>Billing body</p>
      </SettingSection>,
    );

    expect(document.getElementById("billing")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /plan & billing/i }));
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });
});
