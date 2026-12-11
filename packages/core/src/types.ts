import type { ResolvedPlan } from "./plans";

/**
 * Framework-neutral domain types shared by the web app, the native app, and
 * the sync API. Keep these free of Next.js, React, DOM, and Mongoose.
 */

export interface EncryptionSettings {
  isClientEncrypted: boolean;
  encryptionSalt: string;
  verificationCiphertext: string;
  kdfIterations: number;
  /**
   * The master key wrapped with a recovery-code-derived key. Optional so
   * accounts created before recovery keys existed still type-check; the client
   * uses it to restore access when the Diary Password is forgotten.
   */
  recoveryCiphertext?: string;
  /** Salt used to derive the recovery key from the recovery code. */
  recoverySalt?: string;
  /** ISO timestamp of the last recovery-key creation, or null when unset. */
  recoveryCreatedAt?: string | null;
}

/** Display-only account hint cached on-device for the shell. Never trusted
 *  for authorization; the server session remains authoritative. */
export interface LocalUserHint {
  id: string;
  name: string;
  email: string;
  image?: string | null;
}

/**
 * The on-device identity. `accountId` is null for a purely local profile and
 * becomes the server user id once the profile is linked for sync.
 */
export interface LocalProfile {
  id: string;
  accountId: string | null;
  createdAt: string;
  updatedAt: string;
  encryption: EncryptionSettings;
  /** Display-only account hint; null for a purely local profile. */
  user: LocalUserHint | null;
  /** Last plan seen from the server; UI-only, never authoritative. */
  lastKnownPlan: ResolvedPlan;
  planCheckedAt: string | null;
}

export interface NotebookSummary {
  id: string;
  name: string;
  isDefault: boolean;
  entryCount: number;
  /** ISO timestamp of the notebook's most recent write, or null when empty. */
  lastWrittenAt: string | null;
}
