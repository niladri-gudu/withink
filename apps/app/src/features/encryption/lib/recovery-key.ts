// Client-side helpers for the one-time recovery key.
//
// A recovery key is a second wrap of the master key, keyed by a high-entropy
// code the user saves once. The server stores only the wrapped key and a hash
// of the code, so it can authenticate a reset without ever seeing the code or
// the raw master key. (The unlock proof it receives is a one-way HKDF
// derivative, never the master key itself.)

import {
  decryptText,
  deriveRecoveryKey,
  encryptText,
  generateRandomSalt,
  generateRecoveryCode,
  hashRecoveryCode,
} from "@/lib/crypto-client";

export interface RecoveryKeyMaterial {
  /** Human-transcribable code, grouped as XXXX-XXXX-… . Shown once. */
  code: string;
  /** Salt used to derive the recovery key from the code. */
  salt: string;
  /** The master key wrapped with the recovery key. */
  ciphertext: string;
  /** SHA-256 of the canonical code; the server stores only this. */
  codeHash: string;
}

/**
 * Builds a fresh recovery wrap for the given master key hex and verifies it by
 * unwrapping before it is submitted. A wrap that cannot be unwrapped would
 * silently break future recovery, so this round-trip is mandatory.
 */
export async function buildRecoveryKey(
  masterKeyHex: string,
  code: string = generateRecoveryCode(),
): Promise<RecoveryKeyMaterial> {
  const salt = generateRandomSalt();
  const recoveryKey = await deriveRecoveryKey(code, salt);
  const ciphertext = await encryptText(masterKeyHex, recoveryKey);

  const unwrapped = await decryptText(ciphertext, recoveryKey);
  if (unwrapped !== masterKeyHex) {
    throw new Error("Recovery key verification failed");
  }

  return { code, salt, ciphertext, codeHash: await hashRecoveryCode(code) };
}

export const RECOVERY_KEY_FILENAME = "withink-recovery-key.txt";

/**
 * Downloads the recovery key as a plain-text file. The file contains only the
 * code and plain-language instructions — never the master key or salt. Offered
 * right after generation because the code is not stored anywhere afterwards.
 */
export function downloadRecoveryKeyFile(
  code: string,
  email?: string | null,
): void {
  const lines = [
    "Withink — Recovery key",
    "======================",
    "",
    `Account: ${email || "(your Withink account)"}`,
    `Created: ${new Date().toISOString().slice(0, 10)}`,
    "",
    "Recovery key",
    "------------",
    code,
    "",
    "How to use it",
    "-------------",
    "If you forget your Diary Password, open Withink and choose",
    '"Forgot your Diary Password?", then enter this key to set a new',
    "Diary Password. Your entries stay encrypted; only the password",
    "changes.",
    "",
    "This file is PLAIN TEXT. Anyone who reads it can reset your Diary",
    "Password and read your entries. Store it in a password manager or",
    "another private place — not a shared drive or a screenshot folder.",
    "Withink cannot recover your diary without it.",
    "",
    "If you later create a replacement recovery key, this one stops",
    "working.",
    "",
  ];

  const blob = new Blob([lines.join("\n")], {
    type: "text/plain;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = RECOVERY_KEY_FILENAME;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoke on the next tick so the click has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** localStorage key for the one-time post-unlock recovery prompt. */
export const RECOVERY_PROMPT_DISMISSED_KEY = "withink_recovery_setup_dismissed";
