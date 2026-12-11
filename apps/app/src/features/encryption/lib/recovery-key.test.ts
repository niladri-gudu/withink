import { describe, expect, it } from "vitest";

import {
  decryptText,
  deriveRecoveryKey,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from "@/lib/crypto-client";

import { buildRecoveryKey } from "./recovery-key";

// Synthetic 32-byte master key (all-0xab).
const MASTER_KEY_HEX = "ab".repeat(32);

describe("buildRecoveryKey", () => {
  it("wraps the master key so the code + salt unwrap it again", async () => {
    const material = await buildRecoveryKey(MASTER_KEY_HEX);

    const recoveryKey = await deriveRecoveryKey(material.code, material.salt);
    await expect(decryptText(material.ciphertext, recoveryKey)).resolves.toBe(
      MASTER_KEY_HEX,
    );
  });

  it("uses the supplied code so the displayed code is the one persisted", async () => {
    // Fixed, already-normalized 32-char code.
    const code = "ABCDEFGH".repeat(4);
    const material = await buildRecoveryKey(MASTER_KEY_HEX, code);

    expect(material.code).toBe(code);
    const recoveryKey = await deriveRecoveryKey(code, material.salt);
    await expect(decryptText(material.ciphertext, recoveryKey)).resolves.toBe(
      MASTER_KEY_HEX,
    );
  });

  it("returns a canonical code, 32-hex salt, ciphertext and matching hash", async () => {
    const material = await buildRecoveryKey(MASTER_KEY_HEX);

    expect(normalizeRecoveryCode(material.code)).toHaveLength(32);
    expect(material.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(material.ciphertext).toMatch(/^[0-9a-f]{24}:[0-9a-f]+$/);
    await expect(hashRecoveryCode(material.code)).resolves.toBe(
      material.codeHash,
    );
  });

  it("generates a fresh code and salt on every call", async () => {
    const first = await buildRecoveryKey(MASTER_KEY_HEX);
    const second = await buildRecoveryKey(MASTER_KEY_HEX);

    expect(first.code).not.toBe(second.code);
    expect(first.salt).not.toBe(second.salt);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it("rejects a recovery code that does not belong to the wrap", async () => {
    const material = await buildRecoveryKey(MASTER_KEY_HEX);
    // Same length, valid alphabet, different code.
    const wrongCode = "A".repeat(32);

    const wrongKey = await deriveRecoveryKey(wrongCode, material.salt);
    await expect(decryptText(material.ciphertext, wrongKey)).rejects.toThrow();
  });

  it("refuses to build a wrap for a malformed code", async () => {
    await expect(buildRecoveryKey(MASTER_KEY_HEX, "ABC")).rejects.toThrow(
      "Invalid recovery code",
    );
  });

  it("produces independent material for a replacement key", async () => {
    const original = await buildRecoveryKey(MASTER_KEY_HEX);
    const replacement = await buildRecoveryKey(MASTER_KEY_HEX);

    expect(replacement.code).not.toBe(original.code);
    expect(replacement.salt).not.toBe(original.salt);
    expect(replacement.codeHash).not.toBe(original.codeHash);

    // The replacement wrap works; the original code does not open it.
    const replacementKey = await deriveRecoveryKey(
      replacement.code,
      replacement.salt,
    );
    await expect(
      decryptText(replacement.ciphertext, replacementKey),
    ).resolves.toBe(MASTER_KEY_HEX);

    const originalKey = await deriveRecoveryKey(
      original.code,
      replacement.salt,
    );
    await expect(
      decryptText(replacement.ciphertext, originalKey),
    ).rejects.toThrow();
  });
});
