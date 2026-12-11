import { describe, expect, it } from "vitest";

import {
  decryptText,
  deriveRecoveryKey,
  encryptText,
  exportKeyToHex,
  generateMasterKey,
  generateRandomSalt,
  generateRecoveryCode,
  hashRecoveryCode,
  isValidRecoveryCode,
  normalizeRecoveryCode,
} from "./crypto-client";

describe("recovery key", () => {
  it("generates a grouped, valid recovery code", () => {
    const code = generateRecoveryCode();
    expect(code).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){7}$/);
    expect(isValidRecoveryCode(code)).toBe(true);
    expect(normalizeRecoveryCode(code)).toHaveLength(32);
  });

  it("normalizes case, dashes and whitespace", () => {
    expect(normalizeRecoveryCode(" abcd efgh-ijkl ")).toBe("ABCDEFGHIJKL");
  });

  it("rejects empty, truncated, over-long, and invalid-character codes", () => {
    const base = "ABCDEFGH".repeat(4);
    for (const bad of [
      "",
      "ABCD",
      base.slice(0, 31),
      base + "A",
      // 0/1/8/9 are outside RFC4648 base32 and are stripped by normalization.
      "ABCDEFGH".repeat(3) + "ABCDEFG0",
      "1".repeat(32),
    ]) {
      expect(isValidRecoveryCode(bad), bad).toBe(false);
    }
    expect(isValidRecoveryCode(base)).toBe(true);
  });

  it("rejects a malformed code before deriving a key", async () => {
    await expect(
      deriveRecoveryKey("NOT-A-REAL-KEY", generateRandomSalt()),
    ).rejects.toThrow("Invalid recovery code");
  });

  it("accepts case/separator variants of the same code", async () => {
    const code = generateRecoveryCode();
    const salt = generateRandomSalt();
    const masterKey = await generateMasterKey();
    const masterKeyHex = await exportKeyToHex(masterKey);
    const recoveryKey = await deriveRecoveryKey(code, salt);
    const wrapped = await encryptText(masterKeyHex, recoveryKey);

    const variant = code.toLowerCase().replace(/-/g, " ");
    const variantKey = await deriveRecoveryKey(variant, salt);
    await expect(decryptText(wrapped, variantKey)).resolves.toBe(masterKeyHex);
  });

  it("rejects a tampered recovery ciphertext", async () => {
    const code = generateRecoveryCode();
    const salt = generateRandomSalt();
    const masterKeyHex = await exportKeyToHex(await generateMasterKey());
    const recoveryKey = await deriveRecoveryKey(code, salt);
    const wrapped = await encryptText(masterKeyHex, recoveryKey);

    // Flip one ciphertext nibble; AES-GCM authentication must fail.
    const [iv, cipher] = wrapped.split(":");
    const flipped =
      cipher!.slice(0, -1) + (cipher!.slice(-1) === "a" ? "b" : "a");
    await expect(
      decryptText(`${iv}:${flipped}`, recoveryKey),
    ).rejects.toBeTruthy();
  });

  it("rejects the right code with the wrong salt", async () => {
    const code = generateRecoveryCode();
    const masterKeyHex = await exportKeyToHex(await generateMasterKey());
    const recoveryKey = await deriveRecoveryKey(code, generateRandomSalt());
    const wrapped = await encryptText(masterKeyHex, recoveryKey);

    const wrongSaltKey = await deriveRecoveryKey(code, generateRandomSalt());
    await expect(decryptText(wrapped, wrongSaltKey)).rejects.toBeTruthy();
  });

  it("round-trips the master key wrap", async () => {
    const code = generateRecoveryCode();
    const salt = generateRandomSalt();
    const masterKey = await generateMasterKey();
    const masterKeyHex = await exportKeyToHex(masterKey);

    const recoveryKey = await deriveRecoveryKey(code, salt);
    const wrapped = await encryptText(masterKeyHex, recoveryKey);
    const unwrapped = await decryptText(wrapped, recoveryKey);

    expect(unwrapped).toBe(masterKeyHex);
  });

  it("fails to unwrap with a different code", async () => {
    const code = generateRecoveryCode();
    const salt = generateRandomSalt();
    const masterKey = await generateMasterKey();
    const masterKeyHex = await exportKeyToHex(masterKey);
    const recoveryKey = await deriveRecoveryKey(code, salt);
    const wrapped = await encryptText(masterKeyHex, recoveryKey);

    const wrongKey = await deriveRecoveryKey(generateRecoveryCode(), salt);
    await expect(decryptText(wrapped, wrongKey)).rejects.toBeTruthy();
  });

  it("hashes the canonical code deterministically", async () => {
    const code = generateRecoveryCode();
    const hash = await hashRecoveryCode(code);
    expect(hash).toHaveLength(64);
    // Case and separators are irrelevant to the canonical form.
    expect(await hashRecoveryCode(code.toLowerCase())).toBe(hash);
    expect(await hashRecoveryCode(code.replace(/-/g, " "))).toBe(hash);
  });
});
