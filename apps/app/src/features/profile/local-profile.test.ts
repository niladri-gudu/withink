import { beforeEach, describe, expect, it, vi } from "vitest";

import { seedLocalProfile, updateLocalEncryption } from "./local-profile";

const { getProfile, putProfile, adoptLegacyEntries, setAccountScope } =
  vi.hoisted(() => ({
    getProfile: vi.fn(),
    putProfile: vi.fn(),
    adoptLegacyEntries: vi.fn(),
    setAccountScope: vi.fn(),
  }));

vi.mock("@/lib/diary-cache-db", () => ({
  diaryCacheDB: {
    getProfile,
    putProfile,
    adoptLegacyEntries,
  },
  setAccountScope,
}));

const encryption = {
  isClientEncrypted: true,
  encryptionSalt: "00".repeat(16),
  verificationCiphertext: `00112233445566778899aabb:${"ab".repeat(32)}`,
  kdfIterations: 600000,
};

function existingProfile(accountId: string, lastKnownPlan: "free" | "plus") {
  return {
    id: "local",
    accountId,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    encryption,
    user: null,
    lastKnownPlan,
    planCheckedAt: "2026-01-01T00:00:00.000Z",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  putProfile.mockResolvedValue(undefined);
  adoptLegacyEntries.mockResolvedValue(undefined);
});

describe("seedLocalProfile account isolation", () => {
  it("keeps the plan and adopts legacy rows when the same account reseeds", async () => {
    getProfile.mockResolvedValue(existingProfile("account-a", "plus"));

    const profile = await seedLocalProfile({
      accountId: "account-a",
      user: null,
      encryption,
    });

    expect(setAccountScope).toHaveBeenCalledWith("account-a");
    expect(adoptLegacyEntries).toHaveBeenCalledWith("account-a");
    expect(profile.accountId).toBe("account-a");
    expect(profile.lastKnownPlan).toBe("plus");
  });

  it("activates the new account namespace without clearing the outgoing account", async () => {
    getProfile.mockResolvedValue(existingProfile("account-a", "plus"));

    const profile = await seedLocalProfile({
      accountId: "account-b",
      user: null,
      encryption,
    });

    // The outgoing account's encrypted rows/pending queue stay on disk under
    // its own namespace; only the *plan* resets for the incoming account.
    expect(setAccountScope).toHaveBeenCalledWith("account-b");
    expect(adoptLegacyEntries).not.toHaveBeenCalled();
    expect(profile.accountId).toBe("account-b");
    expect(profile.lastKnownPlan).toBe("free");
    expect(profile.planCheckedAt).toBeNull();
    expect(profile.user).toBeNull();
    expect(putProfile).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "account-b" }),
    );
  });

  it("does not adopt legacy rows on a first-ever profile", async () => {
    getProfile.mockResolvedValue(null);

    const profile = await seedLocalProfile({
      accountId: "account-a",
      user: null,
      encryption,
    });

    expect(setAccountScope).toHaveBeenCalledWith("account-a");
    expect(adoptLegacyEntries).not.toHaveBeenCalled();
    expect(profile.accountId).toBe("account-a");
  });
});

describe("updateLocalEncryption (password rotation)", () => {
  const newWrap = `00112233445566778899ccdd:${"ef".repeat(32)}`;

  it("merges the rotated wrap and preserves recovery fields", async () => {
    const existing = {
      ...existingProfile("account-a", "free"),
      encryption: {
        ...encryption,
        recoverySalt: "11".repeat(16),
        recoveryCiphertext: `00112233445566778899eeee:${"aa".repeat(32)}`,
      },
    };
    const written = {
      ...existing,
      encryption: { ...existing.encryption, verificationCiphertext: newWrap },
    };
    getProfile
      .mockResolvedValueOnce(existing) // read for merge
      .mockResolvedValueOnce(written); // read-back verification

    const ok = await updateLocalEncryption({
      verificationCiphertext: newWrap,
      kdfIterations: 600000,
    });

    expect(ok).toBe(true);
    expect(putProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        encryption: expect.objectContaining({
          verificationCiphertext: newWrap,
          recoverySalt: existing.encryption.recoverySalt,
          recoveryCiphertext: existing.encryption.recoveryCiphertext,
        }),
      }),
    );
  });

  it("reports failure when the rotated wrap did not land locally", async () => {
    const existing = existingProfile("account-a", "free");
    getProfile
      .mockResolvedValueOnce(existing) // read for merge
      .mockResolvedValueOnce(existing); // stale read-back

    const ok = await updateLocalEncryption({
      verificationCiphertext: newWrap,
    });

    expect(ok).toBe(false);
  });

  it("reports failure when no profile exists yet", async () => {
    getProfile.mockResolvedValue(null);
    const ok = await updateLocalEncryption({
      verificationCiphertext: newWrap,
    });
    expect(ok).toBe(false);
    expect(putProfile).not.toHaveBeenCalled();
  });

  it("persists a recovery wrap without touching the password wrap", async () => {
    const existing = existingProfile("account-a", "free");
    const recovery = {
      recoverySalt: "22".repeat(16),
      recoveryCiphertext: `00112233445566778899ffff:${"cd".repeat(32)}`,
      recoveryCreatedAt: "2026-12-02T00:00:00.000Z",
    };
    getProfile.mockResolvedValueOnce(existing);

    const ok = await updateLocalEncryption(recovery);

    expect(ok).toBe(true);
    expect(putProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        encryption: expect.objectContaining({
          ...recovery,
          verificationCiphertext: existing.encryption.verificationCiphertext,
        }),
      }),
    );
  });
});
