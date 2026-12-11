import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { KDF_ITERATIONS } from "@/lib/kdf";

import { ZkChangeDialog } from "./zk-change-dialog";

const NEW_WRAP = "00112233445566778899ccdd:" + "ef".repeat(32);
const RECOVERY_SALT = "11".repeat(16);
const RECOVERY_WRAP = "00112233445566778899eeee:" + "aa".repeat(32);

const { cryptoMock, workerMock, actionsMock, profileMock, encMock } =
  vi.hoisted(() => ({
    cryptoMock: {
      decryptText: vi.fn().mockResolvedValue("ab".repeat(32)),
      encryptText: vi.fn(),
      deriveUnlockProofHex: vi.fn().mockResolvedValue("aa".repeat(32)),
      importKeyFromHex: vi.fn().mockResolvedValue({}),
    },
    workerMock: {
      deriveKeyFromPasswordAsync: vi.fn().mockResolvedValue({}),
    },
    actionsMock: {
      updateDiaryPasswordAction: vi.fn(),
    },
    profileMock: {
      updateLocalEncryption: vi.fn(),
      clearZkHintCookie: vi.fn(),
    },
    encMock: {
      encryptionSalt: "00".repeat(16),
      verificationCiphertext: "00112233445566778899aabb:" + "ab".repeat(32),
      kdfIterations: 600000,
      recoverySalt: "11".repeat(16),
      recoveryCiphertext: "00112233445566778899eeee:" + "aa".repeat(32),
      recoveryCreatedAt: "2026-01-01T00:00:00.000Z",
      setEncryptionSettings: vi.fn(),
    },
  }));

vi.mock("@/lib/crypto-client", () => cryptoMock);
vi.mock("@/lib/crypto-worker-client", () => workerMock);
vi.mock("@/features/encryption/actions/encryption-actions", () => actionsMock);
vi.mock("@/features/profile/local-profile", () => profileMock);
vi.mock("@/providers/encryption-provider", () => ({
  useEncryption: () => encMock,
}));

async function fillAndSubmit() {
  fireEvent.change(await screen.findByLabelText(/current diary password/i), {
    target: { value: "old-password" },
  });
  fireEvent.change(await screen.findByLabelText(/^new diary password$/i), {
    target: { value: "new-password-123" },
  });
  fireEvent.change(await screen.findByLabelText(/confirm new password/i), {
    target: { value: "new-password-123" },
  });
  fireEvent.click(
    await screen.findByRole("button", { name: /change password/i }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  cryptoMock.encryptText.mockResolvedValue(NEW_WRAP);
  actionsMock.updateDiaryPasswordAction.mockResolvedValue({ success: true });
  profileMock.updateLocalEncryption.mockResolvedValue(true);
});

describe("ZkChangeDialog password rotation", () => {
  it("updates the local profile and preserves the recovery wrap", async () => {
    render(<ZkChangeDialog open onOpenChange={vi.fn()} />);
    await fillAndSubmit();

    await waitFor(() =>
      expect(profileMock.updateLocalEncryption).toHaveBeenCalledTimes(1),
    );

    // Server receives the rotated wrap + proof.
    expect(actionsMock.updateDiaryPasswordAction).toHaveBeenCalledWith(
      NEW_WRAP,
      "aa".repeat(32),
      KDF_ITERATIONS,
    );

    // Local profile is written with the new wrap + KDF params.
    expect(profileMock.updateLocalEncryption).toHaveBeenCalledWith({
      encryptionSalt: encMock.encryptionSalt,
      verificationCiphertext: NEW_WRAP,
      kdfIterations: KDF_ITERATIONS,
    });

    // React state keeps the recovery wrap intact (master key is unchanged).
    expect(encMock.setEncryptionSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        verificationCiphertext: NEW_WRAP,
        encryptionSalt: encMock.encryptionSalt,
        recoverySalt: RECOVERY_SALT,
        recoveryCiphertext: RECOVERY_WRAP,
      }),
    );

    // A successful local write does not force a server-seeded boot.
    expect(profileMock.clearZkHintCookie).not.toHaveBeenCalled();
  });

  it("falls back to a server-seeded boot when the local profile write fails", async () => {
    profileMock.updateLocalEncryption.mockResolvedValue(false);

    render(<ZkChangeDialog open onOpenChange={vi.fn()} />);
    await fillAndSubmit();

    await waitFor(() =>
      expect(profileMock.clearZkHintCookie).toHaveBeenCalledTimes(1),
    );
    // The server change already succeeded; it is authoritative.
    expect(actionsMock.updateDiaryPasswordAction).toHaveBeenCalledTimes(1);
  });
});
