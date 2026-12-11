/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { decryptToken } from "@/lib/encryption";
import { getRequestSession } from "@/lib/request-cache";
import { EncryptionSettingsRepository } from "@/features/encryption/repositories/encryption-settings-repository";
import { EntryRepository } from "@/features/journal/repositories/entry-repository";

import { getPlaintextEntriesForMigrationAction } from "./encryption-actions";

const SERVER_CIPHERTEXT = `${"a".repeat(24)}:${"b".repeat(32)}:${"cd".repeat(16)}`;

vi.mock("@/lib/request-cache", () => ({
  getRequestSession: vi.fn(),
}));

vi.mock("@/lib/db/mongoose", () => ({
  connectDB: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/db", () => ({
  client: { db: vi.fn() },
}));

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/lib/encryption", () => ({
  decryptToken: vi.fn(),
}));

vi.mock("@/features/journal/repositories/entry-model", () => ({
  EntryModel: {},
}));

vi.mock("@/features/encryption/repositories/encryption-settings-model", () => ({
  ClientEncryptionSettingsModel: {},
}));

vi.mock("@/features/journal/repositories/entry-repository", () => ({
  EntryRepository: { getAllEntries: vi.fn() },
}));

vi.mock(
  "@/features/encryption/repositories/encryption-settings-repository",
  () => ({
    EncryptionSettingsRepository: { getSettings: vi.fn() },
  }),
);

vi.mock("@/features/encryption/lib/master-key-proof", () => ({
  hashMasterKeyProof: vi.fn(),
  verifyMasterKeyProofHash: vi.fn(),
}));

describe("getPlaintextEntriesForMigrationAction", () => {
  const session = { user: { id: "user-1" } };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getRequestSession).mockResolvedValue(session as any);
    vi.mocked(EncryptionSettingsRepository.getSettings).mockResolvedValue({
      isClientEncrypted: false,
    } as any);
  });

  it("aborts instead of returning a decryption-failure sentinel", async () => {
    vi.mocked(EntryRepository.getAllEntries).mockResolvedValue([
      {
        _id: { toString: () => "entry-1" },
        date: "2026-01-01",
        title: "Title",
        contentHtml: SERVER_CIPHERTEXT,
        contentText: "",
        contentJson: "",
        mood: null,
      } as any,
    ]);
    vi.mocked(decryptToken).mockImplementation(() => {
      throw new Error("Unsupported state or unable to authenticate data");
    });

    const result = await getPlaintextEntriesForMigrationAction();

    // The action must refuse rather than hand the client a value it would
    // re-encrypt and overwrite the original ciphertext with.
    expect(result.success).toBe(false);
    expect(result.entries).toBeUndefined();
    expect(result.error).toMatch(/could not be decrypted safely/i);
  });

  it("decrypts ciphertext-shaped fields and passes legacy plaintext through", async () => {
    vi.mocked(EntryRepository.getAllEntries).mockResolvedValue([
      {
        _id: { toString: () => "entry-1" },
        date: "2026-01-01",
        title: "Title",
        contentHtml: SERVER_CIPHERTEXT,
        contentText: "already plaintext",
        contentJson: "",
        mood: 3,
      } as any,
    ]);
    vi.mocked(decryptToken).mockReturnValue("<p>Decrypted body</p>");

    const result = await getPlaintextEntriesForMigrationAction();

    expect(result.success).toBe(true);
    expect(result.entries).toHaveLength(1);
    expect(result.entries?.[0]?.contentHtml).toBe("<p>Decrypted body</p>");
    expect(result.entries?.[0]?.contentText).toBe("already plaintext");
  });

  it("refuses once zero-knowledge is already enabled", async () => {
    vi.mocked(EncryptionSettingsRepository.getSettings).mockResolvedValue({
      isClientEncrypted: true,
    } as any);

    const result = await getPlaintextEntriesForMigrationAction();

    expect(result.success).toBe(false);
    expect(EntryRepository.getAllEntries).not.toHaveBeenCalled();
  });
});
