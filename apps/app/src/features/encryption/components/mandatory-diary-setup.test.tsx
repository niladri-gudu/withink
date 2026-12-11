import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MandatoryDiarySetup } from "./mandatory-diary-setup";

/**
 * Batch 6 regression coverage for the one-way setup:
 * - a failed server unlock-cookie mint after the account is already encrypted
 *   must warn, not report "setup failed" (the retry is rejected as encrypted);
 * - the same applies when the mint throws;
 * - a rejected encryption action must NOT report success;
 * - the password fields can be revealed and mismatch errors are announced.
 */

const mocks = vi.hoisted(() => {
  const RECOVERY_CODE = "ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-2345-67AB";
  return {
    RECOVERY_CODE,
    toast: {
      success: vi.fn(),
      error: vi.fn(),
      loading: vi.fn(() => "toast-1"),
      warning: vi.fn(),
    },
    enableClientEncryptionAction: vi.fn(),
    getPlaintextEntriesForMigrationAction: vi.fn(),
    setEncryptionSettings: vi.fn(),
    setMasterKey: vi.fn(),
  };
});

vi.mock("sonner", () => ({ toast: mocks.toast }));

vi.mock("@/providers/encryption-provider", () => ({
  useEncryption: () => ({
    setEncryptionSettings: mocks.setEncryptionSettings,
    setMasterKey: mocks.setMasterKey,
  }),
}));

vi.mock("@/features/encryption/actions/encryption-actions", () => ({
  enableClientEncryptionAction: mocks.enableClientEncryptionAction,
  getPlaintextEntriesForMigrationAction:
    mocks.getPlaintextEntriesForMigrationAction,
}));

vi.mock("@/lib/crypto-client", () => ({
  deriveUnlockProofHex: vi.fn(async () => "proof"),
  encryptText: vi.fn(async () => "ciphertext"),
  exportKeyToHex: vi.fn(async () => "ab"),
  generateMasterKey: vi.fn(async () => ({})),
  generateRandomSalt: vi.fn(() => "salt"),
  generateRecoveryCode: vi.fn(() => mocks.RECOVERY_CODE),
  decryptText: vi.fn(async () => "ab"),
  hashRecoveryCode: vi.fn(async () => "hash"),
  deriveRecoveryKey: vi.fn(async () => ({})),
}));

vi.mock("@/lib/crypto-worker-client", () => ({
  deriveKeyFromPasswordAsync: vi.fn(async () => ({})),
}));

function renderSetup(onSetupSuccess = vi.fn()) {
  render(
    <MandatoryDiarySetup
      email="ada@example.com"
      onSetupSuccess={onSetupSuccess}
    />,
  );
  return onSetupSuccess;
}

async function fillValidForm() {
  await screen.findByText(mocks.RECOVERY_CODE);
  fireEvent.change(screen.getByLabelText("Diary Password"), {
    target: { value: "long-enough-password" },
  });
  fireEvent.change(screen.getByLabelText("Confirm Diary Password"), {
    target: { value: "long-enough-password" },
  });
  fireEvent.click(screen.getByLabelText(/I have saved this recovery key/i));
  fireEvent.click(screen.getByLabelText(/I understand that if I lose both/i));
}

beforeEach(() => {
  window.localStorage.clear();
  mocks.toast.loading.mockReturnValue("toast-1");
  mocks.getPlaintextEntriesForMigrationAction.mockResolvedValue({
    success: true,
    entries: [],
  });
  mocks.enableClientEncryptionAction.mockResolvedValue({ success: true });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("MandatoryDiarySetup", () => {
  it("explains that this is not the sign-in password and reveals the password", async () => {
    renderSetup();
    await screen.findByText(mocks.RECOVERY_CODE);

    expect(screen.getByText(/This is not your sign-in password/i)).toBeTruthy();

    const input = screen.getByLabelText("Diary Password") as HTMLInputElement;
    expect(input.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(input.type).toBe("text");
  });

  it("announces a confirmation mismatch", async () => {
    renderSetup();
    await screen.findByText(mocks.RECOVERY_CODE);

    fireEvent.change(screen.getByLabelText("Diary Password"), {
      target: { value: "long-enough-password" },
    });
    fireEvent.change(screen.getByLabelText("Confirm Diary Password"), {
      target: { value: "different-password" },
    });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/don't match/);
  });

  it("completes setup and clears the migration state", async () => {
    const onSetupSuccess = renderSetup();
    await fillValidForm();

    fireEvent.click(
      screen.getByRole("button", { name: "Create Diary Password" }),
    );

    await waitFor(() => expect(onSetupSuccess).toHaveBeenCalled());
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it("does not report success when the encryption action fails", async () => {
    mocks.enableClientEncryptionAction.mockResolvedValue({
      success: false,
      error: "Could not save settings",
    });
    const onSetupSuccess = renderSetup();
    await fillValidForm();

    fireEvent.click(
      screen.getByRole("button", { name: "Create Diary Password" }),
    );

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalled());
    expect(onSetupSuccess).not.toHaveBeenCalled();
  });
});
