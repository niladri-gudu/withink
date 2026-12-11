import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DeleteAccountDialog } from "./delete-account-dialog";

const { actionMock, cacheMock, swMock, profileMock, authMock } = vi.hoisted(
  () => ({
    actionMock: { deleteAccountAction: vi.fn() },
    cacheMock: { clearCurrentAccount: vi.fn() },
    swMock: { clearSwCaches: vi.fn() },
    profileMock: { clearZkHintCookie: vi.fn() },
    authMock: { signOut: vi.fn() },
  }),
);

vi.mock("../actions/settings-actions", () => ({
  deleteAccountAction: actionMock.deleteAccountAction,
}));
vi.mock("@/lib/diary-cache-db", () => ({
  diaryCacheDB: { clearCurrentAccount: cacheMock.clearCurrentAccount },
}));
vi.mock("@/lib/sw-cache", () => ({
  clearSwCaches: swMock.clearSwCaches,
}));
vi.mock("@/features/profile/local-profile", () => ({
  clearZkHintCookie: profileMock.clearZkHintCookie,
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { signOut: authMock.signOut },
  clearSessionCookies: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: {
    loading: vi.fn(() => "toast-id"),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

function renderDialog(hasCredentialAccount = true) {
  render(
    <DeleteAccountDialog
      open
      onOpenChange={() => {}}
      hasCredentialAccount={hasCredentialAccount}
    />,
  );
}

function confirmAndDelete(password?: string) {
  fireEvent.change(screen.getByLabelText(/Type DELETE to confirm/i), {
    target: { value: "DELETE" },
  });
  if (password !== undefined) {
    fireEvent.change(screen.getByLabelText(/Your password/i), {
      target: { value: password },
    });
  }
  fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  actionMock.deleteAccountAction.mockResolvedValue({ success: true });
  authMock.signOut.mockResolvedValue(undefined);
  cacheMock.clearCurrentAccount.mockResolvedValue(undefined);
  swMock.clearSwCaches.mockResolvedValue(undefined);
  Object.defineProperty(window, "location", {
    value: { href: "" },
    writable: true,
  });
});

describe("DeleteAccountDialog", () => {
  it("requires the login password for credential accounts", () => {
    renderDialog(true);

    expect(screen.getByLabelText(/Your password/i)).toBeTruthy();
    confirmAndDelete();
    expect(actionMock.deleteAccountAction).not.toHaveBeenCalled();
  });

  it("purges the local encrypted cache and hint after a confirmed deletion", async () => {
    renderDialog(true);

    confirmAndDelete("e2e-only-account-password");

    await waitFor(() =>
      expect(actionMock.deleteAccountAction).toHaveBeenCalledWith(
        "e2e-only-account-password",
      ),
    );
    await waitFor(() =>
      expect(cacheMock.clearCurrentAccount).toHaveBeenCalledTimes(1),
    );
    expect(profileMock.clearZkHintCookie).toHaveBeenCalledTimes(1);
    expect(swMock.clearSwCaches).toHaveBeenCalledTimes(1);
    expect(window.location.href).toBe("/login");
  });

  it("skips the password field for OAuth-only accounts", async () => {
    renderDialog(false);

    expect(screen.queryByLabelText(/Your password/i)).toBeNull();
    confirmAndDelete();

    await waitFor(() =>
      expect(actionMock.deleteAccountAction).toHaveBeenCalledWith(undefined),
    );
    await waitFor(() =>
      expect(cacheMock.clearCurrentAccount).toHaveBeenCalledTimes(1),
    );
  });

  it("keeps local data when the server refuses the deletion", async () => {
    actionMock.deleteAccountAction.mockResolvedValue({
      success: false,
      error: "Incorrect password",
    });
    renderDialog(true);

    confirmAndDelete("wrong-password");

    await waitFor(() =>
      expect(actionMock.deleteAccountAction).toHaveBeenCalledTimes(1),
    );
    expect(cacheMock.clearCurrentAccount).not.toHaveBeenCalled();
    expect(profileMock.clearZkHintCookie).not.toHaveBeenCalled();
    expect(window.location.href).not.toBe("/login");
  });
});
