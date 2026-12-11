import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { APPEARANCE_KEYS } from "./catalog";
import {
  clearAppearanceStorage,
  getAppearanceAccountId,
  scopedAppearanceKey,
  useAppearance,
} from "./use-appearance";

const ACCOUNT_A = "account-a";
const ACCOUNT_B = "account-b";
const ACTIVE_ACCOUNT_KEY = "withink-active-account";

function useAccount(accountId: string) {
  localStorage.setItem(ACTIVE_ACCOUNT_KEY, accountId);
}

async function renderHydrated() {
  const hook = renderHook(() => useAppearance());
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  return hook;
}

describe("account-scoped appearance", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-palette");
    document.documentElement.removeAttribute("data-accent");
  });

  it("resolves the active account from the shared local profile key", () => {
    useAccount(ACCOUNT_A);
    expect(getAppearanceAccountId()).toBe(ACCOUNT_A);
  });

  it("adopts pre-scoping keys into the active account exactly once", async () => {
    useAccount(ACCOUNT_A);
    localStorage.setItem(APPEARANCE_KEYS.palette, "aurora");
    localStorage.setItem(APPEARANCE_KEYS.scale, "1.1");

    const { result } = await renderHydrated();

    expect(result.current.palette).toBe("aurora");
    expect(result.current.scale).toBe(1.1);
    expect(
      localStorage.getItem(
        scopedAppearanceKey(APPEARANCE_KEYS.palette, ACCOUNT_A),
      ),
    ).toBe("aurora");
    // The browser-wide copy is retired so a second account cannot claim it.
    expect(localStorage.getItem(APPEARANCE_KEYS.palette)).toBeNull();
  });

  it("never leaks one account's choice into another", async () => {
    useAccount(ACCOUNT_A);
    const a = await renderHydrated();
    act(() => {
      a.result.current.setPrefs({
        palette: "aurora",
        accent: "azure",
        scale: 1.1,
      });
    });
    expect(
      localStorage.getItem(
        scopedAppearanceKey(APPEARANCE_KEYS.palette, ACCOUNT_A),
      ),
    ).toBe("aurora");
    expect(localStorage.getItem(APPEARANCE_KEYS.palette)).toBeNull();
    a.unmount();

    useAccount(ACCOUNT_B);
    const b = await renderHydrated();
    expect(b.result.current.palette).toBe("midnight");
    expect(b.result.current.accent).toBe("gold");
    expect(b.result.current.scale).toBe(1);
    b.unmount();

    // A returns to its own appearance after signing out and back in.
    useAccount(ACCOUNT_A);
    const a2 = await renderHydrated();
    expect(a2.result.current.palette).toBe("aurora");
    expect(a2.result.current.accent).toBe("azure");
    expect(a2.result.current.scale).toBe(1.1);
  });

  it("keeps reduce-motion device-level across accounts", async () => {
    useAccount(ACCOUNT_A);
    const a = await renderHydrated();
    act(() => {
      a.result.current.setPrefs({ reduceMotion: true });
    });
    expect(localStorage.getItem(APPEARANCE_KEYS.reduceMotion)).toBe("true");
    a.unmount();

    useAccount(ACCOUNT_B);
    const b = await renderHydrated();
    expect(b.result.current.reduceMotion).toBe(true);
  });

  it("sign-out preserves the account namespace and resets only the live DOM", async () => {
    useAccount(ACCOUNT_A);
    localStorage.setItem(APPEARANCE_KEYS.palette, "ember");

    clearAppearanceStorage();

    expect(
      localStorage.getItem(
        scopedAppearanceKey(APPEARANCE_KEYS.palette, ACCOUNT_A),
      ),
    ).toBe("ember");
    expect(localStorage.getItem(APPEARANCE_KEYS.palette)).toBeNull();
    expect(document.documentElement.hasAttribute("data-palette")).toBe(false);
  });
});
