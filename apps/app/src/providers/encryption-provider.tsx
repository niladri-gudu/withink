"use client";

import * as React from "react";

import {
  decryptText,
  deriveRecoveryKey,
  deriveUnlockProofHex,
  encryptText,
  exportKeyToHex,
  generateRandomSalt,
  hashRecoveryCode,
  importKeyFromHex,
} from "@/lib/crypto-client";
import { deriveKeyFromPasswordAsync } from "@/lib/crypto-worker-client";
import { createDerivedKeyCache } from "@/lib/derived-key-cache";
import {
  KDF_ITERATIONS,
  LEGACY_KDF_ITERATIONS,
  normalizeKdfIterations,
} from "@/lib/kdf";
import { releaseMemoryIndex } from "@/lib/memory-index-bus";
import { safeStorage } from "@/lib/safe-storage";
import {
  resetDiaryPasswordWithRecoveryAction,
  saveRecoveryKeyAction,
} from "@/features/encryption/actions/encryption-actions";
import { masterKeyProofBindingRequiredAction } from "@/features/encryption/actions/proof-actions";
import { buildRecoveryKey } from "@/features/encryption/lib/recovery-key";
import { diaryCacheService } from "@/features/journal/services/diary-cache-service";
import { journalSyncService } from "@/features/journal/services/journal-sync-service";
import { clearMediaEntryCache } from "@/features/media/lib/media-entry-cache";
import {
  clearZkHintCookie,
  updateLocalEncryption,
} from "@/features/profile/local-profile";

// Memory-only cache of derived wrapper keys, keyed by the password's one-way
// tag so a wrong attempt can never poison a later correct unlock. See
// `derived-key-cache.ts` for the invariant and its tests.
const derivedKeyCache = createDerivedKeyCache((password, saltHex, iterations) =>
  deriveKeyFromPasswordAsync(password, saltHex, iterations),
);

function deriveCachedKey(
  password: string,
  saltHex: string,
  iterations: number,
): Promise<CryptoKey> {
  return derivedKeyCache.keyFor(password, saltHex, iterations);
}

function evictCachedKey(
  password: string,
  saltHex: string,
  iterations: number,
): Promise<void> {
  return derivedKeyCache.evict(password, saltHex, iterations);
}

function clearDerivedKeyCache(): void {
  derivedKeyCache.clear();
}

interface EncryptionSettings {
  isClientEncrypted: boolean;
  encryptionSalt: string;
  verificationCiphertext: string;
  kdfIterations?: number;
  recoverySalt?: string;
  recoveryCiphertext?: string;
  recoveryCreatedAt?: string | null;
}

type UnlockOutcome =
  { ok: true } | { ok: false; reason: "wrong-password" | "not-ready" };

interface EncryptionContextType {
  masterKey: CryptoKey | null;
  setMasterKey: (key: CryptoKey | null) => void;
  isClientEncrypted: boolean;
  encryptionSalt: string;
  verificationCiphertext: string;
  /** Salt + wrapped master key for recovery-code based password reset. */
  recoverySalt: string;
  recoveryCiphertext: string;
  /** ISO timestamp of the last recovery-key creation, or null when unset. */
  recoveryCreatedAt: string | null;
  /** PBKDF2 iterations bound to this account's Diary Password. */
  kdfIterations: number;
  isUnlocked: boolean;
  setEncryptionSettings: (settings: EncryptionSettings) => void;
  encryptionSettingsSeeded: boolean;
  unlockWithPassword: (password: string) => Promise<UnlockOutcome>;
  /** Derives the master-key proof from the in-memory master key.
   *  Returns null when no key is available (locked / non-ZK session). */
  getUnlockProof: () => Promise<string | null>;
  /**
   * Unwraps the master key with a saved recovery code and re-wraps it under a
   * new Diary Password. Returns a discriminated result so the UI can tell a
   * wrong code apart from a rate-limited or unconfigured reset.
   */
  resetWithRecovery: (
    code: string,
    newPassword: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  /**
   * Creates or rotates the recovery key using the in-memory master key.
   * Returns the generated code exactly once so the caller can show/download it.
   */
  saveRecoveryKey: () => Promise<{
    success: boolean;
    code?: string;
    error?: string;
  }>;
  /** True when the server has no bound master-key proof for this account and
   *  the one-time email-code binding step must complete before privileged
   *  zero-knowledge operations are allowed. */
  proofBindingRequired: boolean;
  setProofBindingRequired: (required: boolean) => void;
  lock: () => void;
}

const EncryptionContext = React.createContext<
  EncryptionContextType | undefined
>(undefined);

export function EncryptionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [masterKey, setMasterKeyState] = React.useState<CryptoKey | null>(null);
  // Ref mirror of the master key so async flows that finish after a state
  // update (e.g. the PIN fast-path's background server verify) can still
  // derive the unlock proof without waiting for a re-render.
  const masterKeyRef = React.useRef<CryptoKey | null>(null);
  const setMasterKey = React.useCallback((key: CryptoKey | null) => {
    masterKeyRef.current = key;
    setMasterKeyState(key);
  }, []);
  const [isClientEncrypted, setIsClientEncrypted] = React.useState(false);
  const [encryptionSalt, setEncryptionSalt] = React.useState("");
  const [verificationCiphertext, setVerificationCiphertext] =
    React.useState("");
  const [recoverySalt, setRecoverySalt] = React.useState("");
  const [recoveryCiphertext, setRecoveryCiphertext] = React.useState("");
  const [recoveryCreatedAt, setRecoveryCreatedAt] = React.useState<
    string | null
  >(null);
  const [kdfIterations, setKdfIterations] = React.useState(
    LEGACY_KDF_ITERATIONS,
  );
  // True when a diary-password unlock decrypted correctly but the server has
  // no bound unlock proof yet (accounts that enabled zero-knowledge before
  // proof binding existed). The user must complete the one-time email-code
  // upgrade before server-gated content will stream.
  const [proofBindingRequired, setProofBindingRequired] = React.useState(false);
  // Flips true the moment server-seeded settings land, so consumers can tell
  // "account is genuinely not zero-knowledge" apart from "seed hasn't run yet"
  // and avoid mounting setup/migration UI off stale defaults.
  const [encryptionSettingsSeeded, setEncryptionSettingsSeeded] =
    React.useState(false);

  const isUnlocked = React.useMemo(() => {
    if (!isClientEncrypted) return true;
    return masterKey !== null;
  }, [isClientEncrypted, masterKey]);

  // Attempt to restore master key from sessionStorage or localStorage on load is removed
  // to avoid exposing plaintext master key in browser storage.
  React.useEffect(() => {
    // Clear any legacy plaintext keys from storage
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("withink_master_key");
      localStorage.removeItem("withink_master_key");
    }
  }, []);

  // Background cloud sync when the diary is unlocked.
  // Runs on unlock, on network recovery, on tab becoming visible again,
  // and on a periodic interval (covers "server down but navigator.onLine=true").
  React.useEffect(() => {
    if (!masterKey) return;

    const runSync = () => {
      journalSyncService.requestSync(masterKey);
    };

    // Run once on unlock
    runSync();

    const handleOnline = () => {
      runSync();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        runSync();
      }
    };

    const interval = setInterval(() => {
      // Skip background sync while the tab is hidden — the visibilitychange
      // handler above runs it when the tab becomes visible again. The interval
      // is intentionally long: the pull path bails out when the server sync
      // list is unchanged, so frequent ticks would only re-run the cheap
      // fingerprint check.
      if (document.hidden) return;
      runSync();
    }, 120_000);

    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [masterKey]);

  const setEncryptionSettings = React.useCallback(
    (settings: EncryptionSettings) => {
      setIsClientEncrypted(settings.isClientEncrypted);
      setEncryptionSalt(settings.encryptionSalt);
      setVerificationCiphertext(settings.verificationCiphertext);
      setRecoverySalt(settings.recoverySalt ?? "");
      setRecoveryCiphertext(settings.recoveryCiphertext ?? "");
      setRecoveryCreatedAt(settings.recoveryCreatedAt ?? null);
      setKdfIterations(normalizeKdfIterations(settings.kdfIterations));
      setEncryptionSettingsSeeded(true);
    },
    [],
  );

  const unlockWithPassword = React.useCallback(
    async (password: string): Promise<UnlockOutcome> => {
      if (!encryptionSalt || !verificationCiphertext) {
        console.error("Encryption settings not loaded");
        return { ok: false, reason: "not-ready" };
      }

      try {
        // 1. Derive the temporary key from the Diary Password + Salt
        const passwordKey = await deriveCachedKey(
          password,
          encryptionSalt,
          kdfIterations,
        );

        // 2. Try to decrypt the verification ciphertext (which yields the Master Key hex)
        const decryptedMasterKeyHex = await decryptText(
          verificationCiphertext,
          passwordKey,
        );

        // 3. Import decrypted master key hex as the real CryptoKey
        const key = await importKeyFromHex(decryptedMasterKeyHex);
        masterKeyRef.current = key;
        setMasterKey(key);

        // Legacy zero-knowledge accounts may predate master-key proof binding.
        // Detect it in the background so the one-time email-code card can be
        // shown; content itself is no longer gated on the proof.
        void masterKeyProofBindingRequiredAction()
          .then((res) => {
            if (res.success && res.required) {
              setProofBindingRequired(true);
            }
          })
          .catch((err) => {
            console.error("Failed to check master-key proof binding:", err);
          });

        return { ok: true };
      } catch {
        await evictCachedKey(password, encryptionSalt, kdfIterations);
        // Do not log the error object: it originates in the unlock path, where
        // a future crypto wrapper could echo request material (password/key).
        console.error("Incorrect Diary Password");
        return { ok: false, reason: "wrong-password" };
      }
    },
    [encryptionSalt, verificationCiphertext, kdfIterations, setMasterKey],
  );

  /**
   * Recovery path: unwrap the master key with the saved recovery code, then
   * re-wrap it under a fresh Diary Password. The master key is unchanged, so
   * every entry stays decryptable. Only the password wrap and salt are rotated.
   */
  const resetWithRecovery = React.useCallback(
    async (code: string, newPassword: string) => {
      if (!recoverySalt || !recoveryCiphertext) {
        return { ok: false, error: "Recovery is not set up for this diary." };
      }
      if (newPassword.length < 8) {
        return { ok: false, error: "Password must be at least 8 characters" };
      }

      // Unwrap first: a bad code (or corrupt wrap) fails AES-GCM here and is
      // reported as an invalid key, distinct from any server/infra error below.
      let unwrapped: { masterKeyHex: string; newMasterKey: CryptoKey };
      try {
        const recoveryKey = await deriveRecoveryKey(code, recoverySalt);
        const masterKeyHex = await decryptText(recoveryCiphertext, recoveryKey);
        unwrapped = {
          masterKeyHex,
          newMasterKey: await importKeyFromHex(masterKeyHex),
        };
      } catch {
        return { ok: false, error: "Invalid recovery key." };
      }
      const { masterKeyHex, newMasterKey } = unwrapped;

      try {
        const newSalt = generateRandomSalt();
        const passwordKey = await deriveCachedKey(
          newPassword,
          newSalt,
          KDF_ITERATIONS,
        );
        const newVerificationCiphertext = await encryptText(
          masterKeyHex,
          passwordKey,
        );
        const unlockProof = await deriveUnlockProofHex(newMasterKey);
        const codeHash = await hashRecoveryCode(code);

        const res = await resetDiaryPasswordWithRecoveryAction(
          codeHash,
          newSalt,
          newVerificationCiphertext,
          KDF_ITERATIONS,
          unlockProof,
        );
        if (!res.success) {
          return { ok: false, error: res.error };
        }

        setMasterKey(newMasterKey);
        setEncryptionSettings({
          isClientEncrypted: true,
          encryptionSalt: newSalt,
          verificationCiphertext: newVerificationCiphertext,
          kdfIterations: KDF_ITERATIONS,
          recoverySalt,
          recoveryCiphertext,
          recoveryCreatedAt,
        });

        // Keep the on-device profile in step with the rotated wrap so the
        // local-first shell (and a cold boot) can still offer recovery. This
        // MUST be awaited and verified: a reload in the window where the
        // stale wrap is still cached would reject the new, correct password.
        const profileUpdated = await updateLocalEncryption({
          encryptionSalt: newSalt,
          verificationCiphertext: newVerificationCiphertext,
          kdfIterations: KDF_ITERATIONS,
          recoverySalt,
          recoveryCiphertext,
          recoveryCreatedAt,
        }).catch(() => false);

        if (!profileUpdated) {
          // The server is authoritative and already holds the new wrap. Drop
          // the local-first hint so the next reload re-seeds from the server
          // instead of trusting a stale (old-password) local wrap.
          clearZkHintCookie();
          console.warn(
            "Diary Password recovered, but the local profile could not be updated. Falling back to a server-seeded boot.",
          );
        }

        // Legacy zero-knowledge accounts may still need the one-time proof
        // binding; detect it in the background (content is no longer gated).
        void masterKeyProofBindingRequiredAction()
          .then((res) => {
            if (res.success && res.required) {
              setProofBindingRequired(true);
            }
          })
          .catch((err) => {
            console.error(
              "Failed to check master-key proof binding after recovery:",
              err,
            );
          });

        return { ok: true };
      } catch {
        // Recovery material (code / unwrapped key) is in scope here; keep the
        // error object out of the console.
        console.error("Recovery failed");
        return { ok: false, error: "Recovery failed. Please try again." };
      }
    },
    [
      recoverySalt,
      recoveryCiphertext,
      recoveryCreatedAt,
      setMasterKey,
      setEncryptionSettings,
    ],
  );

  /**
   * Creates or rotates the recovery wrap for the unlocked account. The code is
   * generated and verified client-side, then submitted with a proof of the
   * master key; only the wrapped key and code hash reach the server.
   */
  const saveRecoveryKey = React.useCallback(async () => {
    const key = masterKeyRef.current;
    if (!key) {
      return { success: false, error: "Unlock your diary first." };
    }

    try {
      const masterKeyHex = await exportKeyToHex(key);
      const material = await buildRecoveryKey(masterKeyHex);
      const unlockProof = await deriveUnlockProofHex(key);

      const baseRecoveryCiphertext = recoveryCiphertext || "";
      const res = await saveRecoveryKeyAction(
        material.ciphertext,
        material.salt,
        material.codeHash,
        unlockProof,
        baseRecoveryCiphertext,
      );

      if (!res.success) {
        return {
          success: false,
          error: res.error ?? "Could not save the recovery key.",
        };
      }

      const createdAt = new Date().toISOString();
      setRecoverySalt(material.salt);
      setRecoveryCiphertext(material.ciphertext);
      setRecoveryCreatedAt(createdAt);
      // Persist the wrap to the on-device profile too, so a reload on the
      // local-first path still exposes the recovery option.
      void updateLocalEncryption({
        recoverySalt: material.salt,
        recoveryCiphertext: material.ciphertext,
        recoveryCreatedAt: createdAt,
      });
      return { success: true, code: material.code };
    } catch (err) {
      return {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "Could not save the recovery key.",
      };
    }
  }, [recoveryCiphertext]);

  const getUnlockProof = React.useCallback(async (): Promise<string | null> => {
    const key = masterKeyRef.current;
    if (!key) return null;
    try {
      return await deriveUnlockProofHex(key);
    } catch {
      return null;
    }
  }, []);

  const lock = React.useCallback(() => {
    masterKeyRef.current = null;
    setMasterKey(null);
    // Release the derived wrapper keys too: they decrypt verificationCiphertext
    // straight to the master-key hex, so keeping them after lock would defeat
    // the memory-hygiene goal. Re-unlock re-runs PBKDF2 in the worker (~100ms).
    clearDerivedKeyCache();
    // Release decrypted plaintext held for instant local search and the media
    // lightbox.
    diaryCacheService.clearTimelineCache();
    clearMediaEntryCache();
    // Drop the memory instrument (and cancel any in-flight warm-up) so the
    // decrypted corpus does not outlive the unlock.
    releaseMemoryIndex();
    if (typeof window !== "undefined") {
      safeStorage.removeSessionItem("withink_master_key");
      safeStorage.removeItem("withink_master_key");
    }
  }, [setMasterKey]);

  // Memoize the context value so consumers (the app shell, sidebar, editor,
  // save indicator, media lightbox, settings) don't re-render on every provider
  // render. Without this, toggling the unlock prompt or the master key would
  // cascade re-renders through the whole consumer tree.
  const contextValue = React.useMemo<EncryptionContextType>(
    () => ({
      masterKey,
      setMasterKey,
      isClientEncrypted,
      encryptionSalt,
      verificationCiphertext,
      recoverySalt,
      recoveryCiphertext,
      recoveryCreatedAt,
      kdfIterations,
      encryptionSettingsSeeded,
      isUnlocked,
      setEncryptionSettings,
      unlockWithPassword,
      getUnlockProof,
      resetWithRecovery,
      saveRecoveryKey,
      proofBindingRequired,
      setProofBindingRequired,
      lock,
    }),
    [
      masterKey,
      isClientEncrypted,
      encryptionSalt,
      verificationCiphertext,
      recoverySalt,
      recoveryCiphertext,
      recoveryCreatedAt,
      kdfIterations,
      encryptionSettingsSeeded,
      isUnlocked,
      setEncryptionSettings,
      unlockWithPassword,
      getUnlockProof,
      resetWithRecovery,
      saveRecoveryKey,
      proofBindingRequired,
      lock,
      setMasterKey,
    ],
  );

  return (
    <EncryptionContext.Provider value={contextValue}>
      {children}
    </EncryptionContext.Provider>
  );
}

export function useEncryption() {
  const context = React.useContext(EncryptionContext);
  if (context === undefined) {
    throw new Error("useEncryption must be used within an EncryptionProvider");
  }
  return context;
}
