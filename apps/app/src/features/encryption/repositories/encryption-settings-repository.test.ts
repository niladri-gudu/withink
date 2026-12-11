import { beforeEach, describe, expect, it, vi } from "vitest";

import { EncryptionSettingsRepository } from "./encryption-settings-repository";

const getCachedValue = vi.fn();
const setCachedValue = vi.fn();
const connectDB = vi.fn();
const findOne = vi.fn();

vi.mock("@/lib/redis", () => ({
  redis: null,
  getCachedValue: (...args: unknown[]) => getCachedValue(...args),
  setCachedValue: (...args: unknown[]) => setCachedValue(...args),
}));

vi.mock("@/lib/db/mongoose", () => ({
  connectDB: () => connectDB(),
}));

vi.mock("./encryption-settings-model", () => ({
  ClientEncryptionSettingsModel: {
    findOne: (...args: unknown[]) => findOne(...args),
  },
}));

const ISO = "2026-11-30T08:15:00.000Z";

function baseSettings(overrides: Record<string, unknown> = {}) {
  return {
    userId: "user-1",
    isClientEncrypted: true,
    encryptionSalt: "a".repeat(32),
    verificationCiphertext: "iv:tag:cipher",
    kdfIterations: 600_000,
    recoveryCiphertext: "",
    recoverySalt: "",
    recoveryCodeHash: "",
    recoveryCreatedAt: null,
    ...overrides,
  };
}

describe("EncryptionSettingsRepository.getSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findOne.mockReturnValue({ lean: vi.fn().mockResolvedValue(null) });
  });

  it("revives a cached ISO string into a Date", async () => {
    getCachedValue.mockResolvedValue(baseSettings({ recoveryCreatedAt: ISO }));

    const settings = await EncryptionSettingsRepository.getSettings("user-1");

    expect(settings?.recoveryCreatedAt).toBeInstanceOf(Date);
    expect(settings?.recoveryCreatedAt?.toISOString()).toBe(ISO);
  });

  it("revives a Date serialized from Mongo (JSON round-trip)", async () => {
    getCachedValue.mockResolvedValue(null);
    findOne.mockReturnValue({
      lean: vi
        .fn()
        .mockResolvedValue(baseSettings({ recoveryCreatedAt: new Date(ISO) })),
    });

    const settings = await EncryptionSettingsRepository.getSettings("user-1");

    expect(settings?.recoveryCreatedAt).toBeInstanceOf(Date);
    expect(settings?.recoveryCreatedAt?.toISOString()).toBe(ISO);
  });

  it("keeps a null recoveryCreatedAt null", async () => {
    getCachedValue.mockResolvedValue(baseSettings());

    const settings = await EncryptionSettingsRepository.getSettings("user-1");

    expect(settings?.recoveryCreatedAt).toBeNull();
  });

  it("returns null when no settings exist", async () => {
    getCachedValue.mockResolvedValue(null);

    const settings = await EncryptionSettingsRepository.getSettings("user-1");

    expect(settings).toBeNull();
  });
});
