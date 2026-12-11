import { describe, expect, it } from "vitest";

import { resolveFirstRunSurface, welcomeSeenKeyForAccount } from "./first-run";

/**
 * Regression coverage for the first-run race: while the client-only
 * "welcome seen" flag is still unknown (`null`), the shell must NOT render the
 * Diary Password setup surface. Mounting it there caused the setup form to
 * flash, fire its migration preload, and then unmount mid-interaction when the
 * flag resolved (the intermittent "preparing your private diary…" stall).
 */
describe("resolveFirstRunSurface", () => {
  it("never chooses setup while the welcome flag is unknown", () => {
    expect(resolveFirstRunSurface(null)).toBe("loading");
    expect(resolveFirstRunSurface(null)).not.toBe("setup");
  });

  it("shows the welcome first for an account that has not seen it", () => {
    expect(resolveFirstRunSurface(false)).toBe("welcome");
  });

  it("goes straight to setup once the welcome has been seen", () => {
    expect(resolveFirstRunSurface(true)).toBe("setup");
  });
});

describe("welcomeSeenKeyForAccount", () => {
  it("is per account so a shared browser still explains a new diary", () => {
    expect(welcomeSeenKeyForAccount("Ada@Example.com")).toBe(
      "withink-welcome-seen:ada@example.com",
    );
    expect(welcomeSeenKeyForAccount("ada@example.com")).not.toBe(
      welcomeSeenKeyForAccount("grace@example.com"),
    );
  });
});
