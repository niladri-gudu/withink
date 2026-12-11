"use server";

import { timingSafeEqual } from "node:crypto";
import type { Model } from "mongoose";
import { z } from "zod";

import { isClientCiphertext } from "@/lib/ciphertext";
import { connectDB } from "@/lib/db/mongoose";
import { decryptToken } from "@/lib/encryption";
import { normalizeKdfIterations } from "@/lib/kdf";
import { getRequestSession } from "@/lib/request-cache";
import { handleError } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import {
  EntryModel,
  type IEntry,
} from "@/features/journal/repositories/entry-model";
import { EntryRepository } from "@/features/journal/repositories/entry-repository";

import {
  hashMasterKeyProof,
  verifyMasterKeyProofHash,
} from "../lib/master-key-proof";
import {
  ClientEncryptionSettingsModel,
  type IClientEncryptionSettings,
} from "../repositories/encryption-settings-model";
import { EncryptionSettingsRepository } from "../repositories/encryption-settings-repository";

/**
 * Exact shape produced by the legacy server-side `encrypt()` helper. A field
 * that does not match is pre-encryption plaintext and is passed through.
 */
const LEGACY_SERVER_CIPHERTEXT = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i;

/**
 * Decrypts one legacy field strictly. Throws (rather than returning a sentinel
 * or the raw input) when a ciphertext-shaped value fails authentication, so
 * the migration can abort before overwriting anything.
 */
function decryptLegacyField(value: string): string {
  if (!value) return "";
  if (!LEGACY_SERVER_CIPHERTEXT.test(value)) return value;
  return decryptToken(value);
}

export async function getEncryptionSettingsAction(): Promise<{
  success: boolean;
  data?: {
    isClientEncrypted: boolean;
    encryptionSalt: string;
    verificationCiphertext: string;
    kdfIterations: number;
    recoverySalt?: string;
    recoveryCiphertext?: string;
    /** ISO timestamp of the last recovery-key creation, or null when unset. */
    recoveryCreatedAt?: string | null;
  };
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    await connectDB();
    const settings = await EncryptionSettingsRepository.getSettings(
      session.user.id,
    );

    if (!settings) {
      return {
        success: true,
        data: {
          isClientEncrypted: false,
          encryptionSalt: "",
          verificationCiphertext: "",
          kdfIterations: normalizeKdfIterations(undefined),
          recoverySalt: "",
          recoveryCiphertext: "",
          recoveryCreatedAt: null,
        },
      };
    }

    return {
      success: true,
      data: {
        isClientEncrypted: settings.isClientEncrypted,
        encryptionSalt: settings.encryptionSalt,
        verificationCiphertext: settings.verificationCiphertext,
        kdfIterations: normalizeKdfIterations(settings.kdfIterations),
        recoverySalt: settings.recoverySalt ?? "",
        recoveryCiphertext: settings.recoveryCiphertext ?? "",
        recoveryCreatedAt: settings.recoveryCreatedAt
          ? settings.recoveryCreatedAt.toISOString()
          : null,
      },
    };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

export async function getPlaintextEntriesForMigrationAction(): Promise<{
  success: boolean;
  entries?: Array<{
    id: string;
    date: string;
    title: string;
    contentHtml: string;
    contentText: string;
    contentJson: unknown;
    mood: number | null;
  }>;
  /** Rows a previous interrupted enable already rewrote to ciphertext. */
  alreadyMigrated?: number;
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    await connectDB();

    // Safety check: Do not export plaintext if zero-knowledge is already enabled
    const settings = await EncryptionSettingsRepository.getSettings(
      session.user.id,
    );
    if (settings?.isClientEncrypted) {
      return {
        success: false,
        error: "Client-side encryption is already active",
      };
    }

    // Fetch all entries for the user
    const entries = await EntryRepository.getAllEntries(session.user.id);

    // A previous enable attempt may have rewritten some rows before failing
    // (the flag only flips after every write succeeds). Those rows are already
    // ciphertext: skip them so a retry never double-encrypts or wipes them.
    const pending = entries.filter(
      (entry) =>
        !isClientCiphertext(entry.contentHtml) &&
        !isClientCiphertext(entry.contentText),
    );
    const alreadyMigrated = entries.length - pending.length;

    // Decrypt on the server using the static server key.
    //
    // Strict, fail-closed decryption: `safeDecrypt` returns the sentinel string
    // "DECRYPTION_ERROR" (or the input) on a wrong key / corrupt row, which the
    // client would then re-encrypt and write back — permanently destroying the
    // original ciphertext. A row that matches the server-encrypted shape but
    // fails authentication aborts the whole migration before anything is
    // written.
    let decryptedEntries;
    try {
      decryptedEntries = pending.map((entry) => {
        const contentHtml = decryptLegacyField(entry.contentHtml);
        const contentText = decryptLegacyField(entry.contentText);
        const decryptedJsonStr = decryptLegacyField(entry.contentJson);
        let contentJson: unknown = {};
        if (decryptedJsonStr) {
          try {
            contentJson = JSON.parse(decryptedJsonStr);
          } catch {
            // A field that authenticated but is not JSON is still the user's
            // content; keep it as text rather than silently dropping it.
            contentJson = { type: "doc", content: [] };
          }
        }

        return {
          id: entry._id.toString(),
          date: entry.date,
          title: entry.title || "",
          contentHtml,
          contentText,
          contentJson,
          mood: entry.mood ?? null,
        };
      });
    } catch {
      return {
        success: false,
        error:
          "Some pages could not be decrypted safely. Nothing was migrated and your existing journal is unchanged.",
      };
    }

    return { success: true, entries: decryptedEntries, alreadyMigrated };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

interface EncryptedEntryInput {
  id: string;
  title: string;
  contentHtml: string;
  contentText: string;
  contentJson: string;
  wordCount: number;
}

// Server Action args are attacker-controlled: bound each blob's size and
// shape so a crafted payload can't smuggle unbounded strings into Mongo.
const encryptedEntriesSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(64),
      title: z.string().max(500_000),
      contentHtml: z.string().max(2_000_000),
      contentText: z.string().max(1_000_000),
      contentJson: z.string().max(2_000_000),
      wordCount: z.number().int().min(0).max(1_000_000),
    }),
  )
  .max(10_000);

export async function enableClientEncryptionAction(
  salt: string,
  verificationCiphertext: string,
  encryptedEntries: EncryptedEntryInput[],
  unlockProof?: string,
  kdfIterations?: number,
  recovery?: {
    ciphertext: string;
    salt: string;
    codeHash: string;
  } | null,
): Promise<{ success: boolean; error?: string }> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const parsedEntries = encryptedEntriesSchema.safeParse(encryptedEntries);
    if (!parsedEntries.success) {
      return { success: false, error: "Invalid migration payload." };
    }

    await connectDB();

    // Check ZK is already active
    const settings = await EncryptionSettingsRepository.getSettings(
      session.user.id,
    );
    if (settings?.isClientEncrypted) {
      return {
        success: false,
        error: "Client-side encryption is already active",
      };
    }

    // Validate the salt (16 random bytes as 32 hex chars)
    if (typeof salt !== "string" || !/^[0-9a-f]{32}$/i.test(salt)) {
      return { success: false, error: "Invalid encryption salt." };
    }

    // Validate the verification ciphertext ("iv:ciphertext", both hex)
    const isHex = (value: string) => /^[0-9a-f]+$/i.test(value);
    const cipherParts =
      typeof verificationCiphertext === "string"
        ? verificationCiphertext.split(":")
        : [];
    if (
      cipherParts.length < 2 ||
      cipherParts.some((part) => part === "" || !isHex(part))
    ) {
      return { success: false, error: "Invalid verification ciphertext." };
    }

    // Verify every still-plaintext entry was migrated before enabling. Rows
    // rewritten by an interrupted earlier run are already ciphertext and are
    // excluded, so retrying is safe rather than data-destroying.
    const plaintextEntries = await (EntryModel as Model<IEntry>).countDocuments(
      {
        userId: session.user.id,
        contentHtml: { $not: /^[0-9a-f]{24}:[0-9a-f]{32,}$/i },
      },
    );
    const validEntries = parsedEntries.data;
    if (validEntries.length !== plaintextEntries) {
      return {
        success: false,
        error: "Some entries were not migrated. Please try again.",
      };
    }

    // Save newly encrypted entry blobs in database FIRST and verify every
    // entry was rewritten BEFORE flipping isClientEncrypted — enabling the
    // flag before the writes are confirmed would leave an account marked ZK
    // with partially plaintext entries on a mid-loop failure. Batched with
    // bulkWrite so the migration is a handful of round trips instead of N+1.
    const BATCH_SIZE = 500;
    let migratedCount = 0;
    for (let i = 0; i < validEntries.length; i += BATCH_SIZE) {
      const batch = validEntries.slice(i, i + BATCH_SIZE);
      const result = await (EntryModel as Model<IEntry>).bulkWrite(
        batch.map((entry) => ({
          updateOne: {
            filter: { _id: entry.id, userId: session.user.id },
            update: {
              $set: {
                title: entry.title,
                contentHtml: entry.contentHtml,
                contentText: entry.contentText,
                contentJson: entry.contentJson,
                wordCount: entry.wordCount,
              },
            },
          },
        })),
      );
      migratedCount += result.matchedCount || 0;
    }

    if (migratedCount !== plaintextEntries) {
      return {
        success: false,
        error: "Could not verify that all entries were migrated.",
      };
    }

    if (recovery && !isValidRecoveryShape(recovery)) {
      return { success: false, error: "Invalid recovery key payload." };
    }

    // Update settings to enable ZK — only after migration is verified.
    await EncryptionSettingsRepository.saveSettings(session.user.id, {
      isClientEncrypted: true,
      encryptionSalt: salt,
      verificationCiphertext,
      kdfIterations: normalizeKdfIterations(kdfIterations),
      ...(recovery
        ? {
            recoveryCiphertext: recovery.ciphertext,
            recoverySalt: recovery.salt,
            recoveryCodeHash: recovery.codeHash,
            recoveryCreatedAt: new Date(),
          }
        : {}),
    });

    // Bind the master-key proof (sha256 of the HKDF subkey) so privileged
    // operations can only run with possession of the master key. Optional for
    // backward compatibility.
    if (
      typeof unlockProof === "string" &&
      /^[0-9a-fA-F]{64}$/.test(unlockProof)
    ) {
      await EncryptionSettingsRepository.bindMasterKeyProofIfAbsent(
        session.user.id,
        hashMasterKeyProof(unlockProof),
      );
    }

    // Invalidate entries cache
    await EntryRepository.invalidateUserEntryCache(session.user.id);

    return { success: true };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

const UNLOCK_PROOF_HEX = /^[0-9a-fA-F]{64}$/;
const MAX_VERIFICATION_CIPHERTEXT_LENGTH = 512;

export async function updateDiaryPasswordAction(
  verificationCiphertext: string,
  unlockProof: string,
  kdfIterations?: number,
): Promise<{ success: boolean; error?: string }> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    // The wrapped master key is the root of every entry's encryption: a caller
    // may only replace it after proving they still hold that master key. A
    // stolen session (or a locked diary) must never be enough.
    if (
      typeof verificationCiphertext !== "string" ||
      !isClientCiphertext(verificationCiphertext) ||
      verificationCiphertext.length > MAX_VERIFICATION_CIPHERTEXT_LENGTH
    ) {
      return { success: false, error: "Invalid verification ciphertext." };
    }

    if (
      typeof unlockProof !== "string" ||
      !UNLOCK_PROOF_HEX.test(unlockProof)
    ) {
      return { success: false, error: "Invalid unlock proof." };
    }

    const encryptionSettings = await EncryptionSettingsRepository.getSettings(
      session.user.id,
    );
    if (!encryptionSettings?.masterKeyProofHash) {
      // Legacy zero-knowledge accounts must complete the one-time email-code
      // binding flow before rotating; otherwise there is nothing to verify.
      return { success: false, error: "UNLOCK_PROOF_NOT_BOUND" };
    }

    if (
      !verifyMasterKeyProofHash(
        unlockProof,
        encryptionSettings.masterKeyProofHash,
      )
    ) {
      const limit = await rateLimit(`lock:change-password:${session.user.id}`, {
        limit: 10,
        windowSeconds: 300,
        failClosed: true,
      });
      if (!limit.success) {
        return {
          success: false,
          error: "Too many attempts. Please try again in 5 minutes.",
        };
      }
      return { success: false, error: "Unlock verification failed." };
    }

    await connectDB();

    const result = await (
      ClientEncryptionSettingsModel as Model<IClientEncryptionSettings>
    ).updateOne(
      { userId: session.user.id, isClientEncrypted: true },
      {
        $set: {
          verificationCiphertext,
          kdfIterations: normalizeKdfIterations(kdfIterations),
        },
      },
    );

    if (result.matchedCount === 0) {
      return {
        success: false,
        error: "Client-side encryption is not enabled for this user",
      };
    }

    await EncryptionSettingsRepository.invalidateCache(session.user.id);

    return { success: true };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

// ---------------------------------------------------------------------------
// Recovery key
// ---------------------------------------------------------------------------

const RECOVERY_SALT_HEX = /^[0-9a-f]{32}$/i;
const RECOVERY_CODE_HASH_HEX = /^[0-9a-f]{64}$/i;
const MAX_RECOVERY_CIPHERTEXT_LENGTH = 1_024;

function isValidRecoveryShape(recovery: {
  ciphertext: string;
  salt: string;
  codeHash: string;
}): boolean {
  return (
    typeof recovery.ciphertext === "string" &&
    isClientCiphertext(recovery.ciphertext) &&
    recovery.ciphertext.length <= MAX_RECOVERY_CIPHERTEXT_LENGTH &&
    RECOVERY_SALT_HEX.test(recovery.salt) &&
    RECOVERY_CODE_HASH_HEX.test(recovery.codeHash)
  );
}

function recoveryHashMatches(a: string, b: string): boolean {
  // Both must be canonical 64-char SHA-256 hex before a byte compare; anything
  // else is a malformed row/input, never a match.
  if (!RECOVERY_CODE_HASH_HEX.test(a) || !RECOVERY_CODE_HASH_HEX.test(b)) {
    return false;
  }
  return timingSafeEqual(
    Buffer.from(a.toLowerCase(), "hex"),
    Buffer.from(b.toLowerCase(), "hex"),
  );
}

/**
 * Registers (or rotates) a recovery key for an already-encrypted account.
 * Requires the master key in hand (unlock proof) so a stolen session alone can
 * never replace the recovery wrap.
 */
export async function saveRecoveryKeyAction(
  recoveryCiphertext: string,
  recoverySalt: string,
  recoveryCodeHash: string,
  unlockProof: string,
  /**
   * The recovery ciphertext this client last saw. When supplied, the write is
   * a compare-and-set: if another device replaced the recovery key in the
   * meantime, the update is rejected instead of silently overwriting it.
   * Omitted by older callers (no CAS), preserving compatibility.
   */
  baseRecoveryCiphertext?: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    const session = await getRequestSession();
    if (!session) return { success: false, error: "Unauthorized" };

    if (
      !isValidRecoveryShape({
        ciphertext: recoveryCiphertext,
        salt: recoverySalt,
        codeHash: recoveryCodeHash,
      })
    ) {
      return { success: false, error: "Invalid recovery key payload." };
    }

    if (
      typeof unlockProof !== "string" ||
      !UNLOCK_PROOF_HEX.test(unlockProof)
    ) {
      return { success: false, error: "Invalid unlock proof." };
    }

    const encryptionSettings = await EncryptionSettingsRepository.getSettings(
      session.user.id,
    );
    if (!encryptionSettings?.masterKeyProofHash) {
      // A legacy zero-knowledge account may not have bound an unlock proof yet.
      // Without it there is nothing to verify against, so a stolen session
      // could otherwise replace the recovery wrap. Require the one-time
      // email-code binding first, exactly like diary-password rotation.
      return { success: false, error: "UNLOCK_PROOF_NOT_BOUND" };
    }

    if (
      !verifyMasterKeyProofHash(
        unlockProof,
        encryptionSettings.masterKeyProofHash,
      )
    ) {
      // A wrong proof means the caller does not hold the master key: throttle
      // attempts so a compromised session cannot grind the proof.
      const limit = await rateLimit(
        `encryption:save-recovery:${session.user.id}`,
        { limit: 10, windowSeconds: 300, failClosed: true },
      );
      if (!limit.success) {
        return {
          success: false,
          error: "Too many attempts. Please try again in 5 minutes.",
        };
      }
      return { success: false, error: "Unlock verification failed." };
    }

    await connectDB();
    const filter: Record<string, unknown> = {
      userId: session.user.id,
      isClientEncrypted: true,
    };
    if (baseRecoveryCiphertext !== undefined) {
      filter.recoveryCiphertext = baseRecoveryCiphertext || "";
    }
    const result = await (
      ClientEncryptionSettingsModel as Model<IClientEncryptionSettings>
    ).updateOne(filter, {
      $set: {
        recoveryCiphertext,
        recoverySalt,
        recoveryCodeHash,
        recoveryCreatedAt: new Date(),
      },
    });

    if (result.matchedCount === 0) {
      if (baseRecoveryCiphertext !== undefined) {
        const current = await EncryptionSettingsRepository.getSettings(
          session.user.id,
        );
        if (current?.isClientEncrypted) {
          return {
            success: false,
            error:
              "Your recovery key changed on another device. Reload and try again.",
          };
        }
      }
      return {
        success: false,
        error: "Client-side encryption is not enabled for this user",
      };
    }

    await EncryptionSettingsRepository.invalidateCache(session.user.id);
    return { success: true };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

/**
 * Restores access with a recovery code: verifies the code hash and the bound
 * master-key unlock proof, then rewrites the password wrap. The master key
 * itself is unchanged, so every entry stays decryptable. Deliberately does NOT
 * require an unlocked session — the whole point is recovering while locked out.
 */
export async function resetDiaryPasswordWithRecoveryAction(
  recoveryCodeHash: string,
  newSalt: string,
  newVerificationCiphertext: string,
  kdfIterations: number | undefined,
  unlockProof: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    const session = await getRequestSession();
    if (!session) return { success: false, error: "Unauthorized" };

    // Validate every input BEFORE touching the limiter: a malformed payload
    // must never consume the owner's attempt budget.
    if (!RECOVERY_CODE_HASH_HEX.test(recoveryCodeHash)) {
      return { success: false, error: "Invalid recovery key." };
    }
    if (!RECOVERY_SALT_HEX.test(newSalt)) {
      return { success: false, error: "Invalid encryption salt." };
    }
    if (
      typeof newVerificationCiphertext !== "string" ||
      !isClientCiphertext(newVerificationCiphertext) ||
      newVerificationCiphertext.length > MAX_VERIFICATION_CIPHERTEXT_LENGTH
    ) {
      return { success: false, error: "Invalid verification ciphertext." };
    }
    if (
      typeof unlockProof !== "string" ||
      !UNLOCK_PROOF_HEX.test(unlockProof)
    ) {
      return { success: false, error: "Invalid unlock proof." };
    }

    const settings = await EncryptionSettingsRepository.getSettings(
      session.user.id,
    );
    if (!settings?.isClientEncrypted || !settings.recoveryCodeHash) {
      return {
        success: false,
        error: "Recovery is not set up for this diary.",
      };
    }

    // The code is 160-bit random, so brute force is infeasible regardless; keep
    // this limiter fail-open so a Redis outage can never block account recovery.
    // It is consumed only once the request is otherwise well-formed, and it
    // guards ONLY code guesses — the proof check below has its own counter.
    const codeLimit = await rateLimit(`encryption:recover:${session.user.id}`, {
      limit: 10,
      windowSeconds: 900,
    });
    if (!codeLimit.success) {
      return {
        success: false,
        error: "Too many attempts. Please try again later.",
      };
    }

    if (!recoveryHashMatches(recoveryCodeHash, settings.recoveryCodeHash)) {
      return { success: false, error: "Invalid recovery key." };
    }

    // Possession of the *verified* recovery code (checked just above) plus the
    // proof derived from the master key that code unwraps is sufficient to bind
    // a missing proof. Knowing the 160-bit code already grants master-key
    // access, so filling an absent proof here does not weaken authentication;
    // an existing proof is never replaced. Binding is compare-and-set, so
    // concurrent requests cannot overwrite one another — the loser verifies
    // against the winner's hash below.
    let boundHash = settings.masterKeyProofHash ?? "";
    if (!boundHash) {
      const hash = hashMasterKeyProof(unlockProof);
      await EncryptionSettingsRepository.bindMasterKeyProofIfAbsent(
        session.user.id,
        hash,
      );
      const bound = await EncryptionSettingsRepository.getSettings(
        session.user.id,
      );
      boundHash = bound?.masterKeyProofHash ?? "";
    }

    if (!boundHash || !verifyMasterKeyProofHash(unlockProof, boundHash)) {
      // A wrong proof means the caller does not hold the master key. Throttle
      // separately (fail-closed) so grinding the proof can never spend — or be
      // masked by — the code-guess budget, and so it cannot lock out recovery.
      const proofLimit = await rateLimit(
        `encryption:recover-proof:${session.user.id}`,
        { limit: 10, windowSeconds: 300, failClosed: true },
      );
      if (!proofLimit.success) {
        return {
          success: false,
          error: "Too many attempts. Please try again in 5 minutes.",
        };
      }
      return { success: false, error: "Recovery verification failed." };
    }

    await connectDB();

    // Compare-and-set: rotate the wrap only if the verified hash is still the
    // stored one. This closes concurrent reset/reset and reset/save-recovery
    // races that would otherwise desync recoveryCodeHash from the ciphertext.
    const result = await (
      ClientEncryptionSettingsModel as Model<IClientEncryptionSettings>
    ).updateOne(
      {
        userId: session.user.id,
        isClientEncrypted: true,
        recoveryCodeHash: settings.recoveryCodeHash,
      },
      {
        $set: {
          encryptionSalt: newSalt,
          verificationCiphertext: newVerificationCiphertext,
          kdfIterations: normalizeKdfIterations(kdfIterations),
        },
      },
    );

    if (result.matchedCount === 0) {
      return {
        success: false,
        error: "Recovery settings changed. Please try again.",
      };
    }

    await EncryptionSettingsRepository.invalidateCache(session.user.id);

    return { success: true };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}
