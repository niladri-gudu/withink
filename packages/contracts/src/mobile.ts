import type { EncryptionSettings } from "@withink/core";

/**
 * Everything a native client needs before it can unlock the diary.
 *
 * Deliberately excludes the unlock-proof hash: it stays server-side. The
 * native client derives the master key from the salt and the verification
 * ciphertext.
 */
export interface MobileBootstrap {
  user: {
    id: string;
    name: string;
    email: string;
  };
  encryption: Pick<
    EncryptionSettings,
    | "isClientEncrypted"
    | "encryptionSalt"
    | "verificationCiphertext"
    | "kdfIterations"
  >;
}
