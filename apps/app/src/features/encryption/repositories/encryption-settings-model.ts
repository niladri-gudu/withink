import mongoose, { Schema, type Document } from "mongoose";

export interface IClientEncryptionSettings extends Document {
  userId: string;
  isClientEncrypted: boolean;
  encryptionSalt: string; // 16-byte random hex generated client-side
  verificationCiphertext: string; // Static verification string encrypted with client-side key
  /**
   * PBKDF2 iterations used to derive the key that wraps the master key.
   * Legacy rows predate this field and default to 100k.
   */
  kdfIterations: number;
  /** Master key wrapped with a recovery-code-derived key (server can't use it
   *  alone). Empty when the account has no recovery key. */
  recoveryCiphertext: string;
  /** Salt the client used to derive the recovery key. */
  recoverySalt: string;
  /** SHA-256 of the canonical recovery code, used to authenticate resets. */
  recoveryCodeHash: string;
  /** When the current recovery key was generated. */
  recoveryCreatedAt: Date | null;
  /**
   * SHA-256 of an HKDF subkey of the master key. Proves key possession for
   * privileged ZK operations. Migrated from `LockSettings.unlockProofHash`.
   * Empty string = not yet bound (trust-on-first-use).
   */
  masterKeyProofHash: string;
  createdAt: Date;
  updatedAt: Date;
}

const ClientEncryptionSettingsSchema = new Schema<IClientEncryptionSettings>(
  {
    userId: { type: String, required: true, unique: true },
    isClientEncrypted: { type: Boolean, default: false },
    encryptionSalt: { type: String, default: "" },
    verificationCiphertext: { type: String, default: "" },
    kdfIterations: { type: Number, default: 100_000 },
    recoveryCiphertext: { type: String, default: "" },
    recoverySalt: { type: String, default: "" },
    recoveryCodeHash: {
      type: String,
      default: "",
      // Defense-in-depth: only empty (no key) or a canonical 64-char SHA-256
      // hex is accepted, so a bad write can never produce an unmatchable row.
      validate: {
        validator: (value: string) =>
          value === "" || /^[0-9a-f]{64}$/i.test(value),
        message: "Invalid recovery code hash",
      },
    },
    recoveryCreatedAt: { type: Date, default: null },
    masterKeyProofHash: {
      type: String,
      default: "",
      // Defense-in-depth: only empty (no proof bound) or a canonical 64-char
      // SHA-256 hex is accepted.
      validate: {
        validator: (value: string) => value === "" || /^[0-9a-f]{64}$/i.test(value),
        message: "Invalid master-key proof hash",
      },
    },
  },
  { timestamps: true },
);

export const ClientEncryptionSettingsModel =
  mongoose.models.ClientEncryptionSettings ||
  mongoose.model<IClientEncryptionSettings>(
    "ClientEncryptionSettings",
    ClientEncryptionSettingsSchema,
  );
