// Browser-compatible zero-knowledge cryptographic utilities using native Web Crypto API.
// Works both in browser and modern Node.js environments via globalThis.crypto.

import type { CryptoProvider } from "@withink/core/crypto";
import { bytesToHex, hexToBytes } from "@withink/core/encoding";

import { isClientCiphertext } from "@/lib/ciphertext";

// Re-exported so existing imports from `@/lib/crypto-client` keep working.
export { bytesToHex, hexToBytes };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * True when a stored content field is ciphertext produced by `encryptText()`.
 * Uses the exact `iv:ciphertext` hex shape — a plaintext title such as
 * "Note: today" must not be mistaken for encrypted data.
 */
export function isCiphertext(value: unknown): value is string {
  return isClientCiphertext(value);
}

// Helper: Generate a secure random salt (16 bytes = 32 hex characters)
export function generateRandomSalt(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

// ---------------------------------------------------------------------------
// Recovery key
//
// A one-time recovery code that lets the user unwrap the master key if they
// forget their Diary Password. It is high-entropy (160 bits), so it can be
// hashed with a fast KDF (HKDF) instead of a slow password KDF. The server
// receives only the wrapped master key and a hash of the code — never the code
// itself — so possession of the code is still required to decrypt.
// ---------------------------------------------------------------------------

const RECOVERY_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
// 20 random bytes = 160 bits = exactly 32 base32 characters.
const RECOVERY_BYTES = 20;
const RECOVERY_CODE_LENGTH = 32;

function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += RECOVERY_ALPHABET[(value >>> (bits - 5)) & 31]!;
      bits -= 5;
    }
  }
  if (bits > 0) out += RECOVERY_ALPHABET[(value << (5 - bits)) & 31]!;
  return out;
}

/** Canonical form: uppercase A–Z/2–7 only, so input is format-insensitive. */
export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z2-7]/g, "");
}

export function isValidRecoveryCode(code: string): boolean {
  return normalizeRecoveryCode(code).length === RECOVERY_CODE_LENGTH;
}

/** Generates a fresh recovery code, grouped for human transcription. */
export function generateRecoveryCode(): string {
  const bytes = new Uint8Array(RECOVERY_BYTES);
  globalThis.crypto.getRandomValues(bytes);
  return base32Encode(bytes).match(/.{1,4}/g)!.join("-");
}

/** Derives the AES-GCM key that wraps/unwraps the master key. */
export async function deriveRecoveryKey(
  code: string,
  saltHex: string,
): Promise<CryptoKey> {
  const normalized = normalizeRecoveryCode(code);
  if (normalized.length !== RECOVERY_CODE_LENGTH) {
    throw new Error("Invalid recovery code");
  }

  const baseKey = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(normalized) as unknown as BufferSource,
    { name: "HKDF" },
    false,
    ["deriveKey"],
  );

  return await globalThis.crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: hexToBytes(saltHex) as unknown as BufferSource,
      info: encoder.encode("withink-recovery-key-v1"),
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
}

/** SHA-256 of the canonical code. Stored server-side to authenticate resets. */
export async function hashRecoveryCode(code: string): Promise<string> {
  const normalized = normalizeRecoveryCode(code);
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    encoder.encode(normalized) as unknown as BufferSource,
  );
  return bytesToHex(new Uint8Array(digest));
}

// Helper: Generate a secure random 32-byte Master Key
export async function generateMasterKey(): Promise<CryptoKey> {
  return await globalThis.crypto.subtle.generateKey(
    {
      name: "AES-GCM",
      length: 256,
    },
    true, // extractable
    ["encrypt", "decrypt"],
  );
}

// Export CryptoKey to raw hex string
export async function exportKeyToHex(key: CryptoKey): Promise<string> {
  const exported = await globalThis.crypto.subtle.exportKey("raw", key);
  return bytesToHex(new Uint8Array(exported));
}

// Import CryptoKey from raw hex string
export async function importKeyFromHex(hex: string): Promise<CryptoKey> {
  const bytes = hexToBytes(hex);
  return await globalThis.crypto.subtle.importKey(
    "raw",
    bytes as unknown as BufferSource,
    { name: "AES-GCM" },
    true, // extractable
    ["encrypt", "decrypt"],
  );
}

// Derive a key from password and salt using PBKDF2
export async function deriveKeyFromPassword(
  password: string,
  saltHex: string,
  iterations = 100000,
): Promise<CryptoKey> {
  const passwordBytes = encoder.encode(password);
  const saltBytes = hexToBytes(saltHex);

  // Import the password as a raw key for PBKDF2 derivation
  const baseKey = await globalThis.crypto.subtle.importKey(
    "raw",
    passwordBytes as unknown as BufferSource,
    { name: "PBKDF2" },
    false, // not extractable
    ["deriveKey", "deriveBits"],
  );

  // Derive an AES-GCM 256-bit key from the password key
  return await globalThis.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBytes as unknown as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    {
      name: "AES-GCM",
      length: 256,
    },
    true, // extractable (so we can decrypt/encrypt keys with it)
    ["encrypt", "decrypt"],
  );
}

// Encrypt plaintext using an AES-GCM CryptoKey
// Returns colon-separated hex format: "iv:ciphertext"
export async function encryptText(
  plaintext: string,
  key: CryptoKey,
): Promise<string> {
  const plaintextBytes = encoder.encode(plaintext);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);

  const encryptedBuffer = await globalThis.crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: iv as unknown as BufferSource,
    },
    key,
    plaintextBytes as unknown as BufferSource,
  );

  const ciphertextHex = bytesToHex(new Uint8Array(encryptedBuffer));
  const ivHex = bytesToHex(iv);

  return `${ivHex}:${ciphertextHex}`;
}

// Decrypt ciphertext ("iv:ciphertext") using an AES-GCM CryptoKey
export async function decryptText(
  encryptedData: string,
  key: CryptoKey,
): Promise<string> {
  if (!encryptedData || !encryptedData.includes(":")) {
    return encryptedData;
  }

  const parts = encryptedData.split(":");
  if (parts.length < 2) {
    return encryptedData;
  }

  const ivHex = parts[0]!;
  const ciphertextHex = parts[1]!;

  const iv = hexToBytes(ivHex);
  const ciphertext = hexToBytes(ciphertextHex);

  const decryptedBuffer = await globalThis.crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: iv as unknown as BufferSource,
    },
    key,
    ciphertext as unknown as BufferSource,
  );

  return decoder.decode(decryptedBuffer);
}

// Derive the unlock-proof subkey from the master key via HKDF-SHA256.
//
// This subkey proves possession of the master key without revealing it:
// it is bound to the master key through a one-way derivation and is never
// used for content encryption, so the client can safely send it to the
// server (over TLS) as an unlock credential. The server stores only
// sha256(proof) — never the proof itself — so a database leak cannot be
// used to mint unlock sessions or decrypt journal content.
export async function deriveUnlockProofHex(key: CryptoKey): Promise<string> {
  const raw = await globalThis.crypto.subtle.exportKey("raw", key);
  const baseKey = await globalThis.crypto.subtle.importKey(
    "raw",
    raw as unknown as BufferSource,
    { name: "HKDF" },
    false,
    ["deriveBits"],
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(0),
      info: encoder.encode("withink-unlock-proof-v1"),
    },
    baseKey,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

/**
 * Decrypts for display, returning "" (not a sentinel string) when the key is
 * missing or the blob fails authentication. Rendering "DECRYPTION_ERROR" as
 * diary text leaked implementation detail and looked like data corruption.
 */
export async function safeDecryptText(
  encryptedData: string,
  key: CryptoKey | null,
): Promise<string> {
  if (!encryptedData || typeof encryptedData !== "string") return "";

  // Legacy plaintext (pre-migration) is shown as-is.
  if (!isCiphertext(encryptedData)) return encryptedData;
  if (!key) return "";

  try {
    return await decryptText(encryptedData, key);
  } catch (error) {
    console.error("Failed to decrypt text client-side:", error);
    return "";
  }
}

/**
 * The web implementation of the shared `CryptoProvider` contract.
 *
 * Typed against the interface so `tsc` fails if the portable crypto surface
 * drifts from what the native client must implement.
 */
export const webCryptoProvider: CryptoProvider<CryptoKey> = {
  generateMasterKey,
  importKeyFromHex,
  exportKeyToHex,
  deriveKeyFromPassword,
  deriveUnlockProofHex,
  encryptText,
  decryptText,
};
