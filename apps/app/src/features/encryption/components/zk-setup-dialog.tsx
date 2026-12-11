"use client";

import * as React from "react";
import { Button } from "@withink/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@withink/ui/dialog";
import { Input } from "@withink/ui/input";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  deriveUnlockProofHex,
  encryptText,
  exportKeyToHex,
  generateMasterKey,
  generateRandomSalt,
  generateRecoveryCode,
} from "@/lib/crypto-client";
import { deriveKeyFromPasswordAsync } from "@/lib/crypto-worker-client";
import { KDF_ITERATIONS } from "@/lib/kdf";
import { safeStorage } from "@/lib/safe-storage";
import { countWords } from "@/lib/utils/text";
import { useEncryption } from "@/providers/encryption-provider";
import {
  enableClientEncryptionAction,
  getPlaintextEntriesForMigrationAction,
} from "@/features/encryption/actions/encryption-actions";

import { buildRecoveryKey, downloadRecoveryKeyFile } from "../lib/recovery-key";

interface ZkSetupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Zero-knowledge enablement ("Migrate Journal") on the Phase-1 Dialog
 * primitive. Owns its form state; Radix owns focus trap/Escape — dismissal is
 * locked while the one-way migration is in flight.
 */
export function ZkSetupDialog({ open, onOpenChange }: ZkSetupDialogProps) {
  const { setEncryptionSettings, setMasterKey } = useEncryption();
  const [zkPassword, setZkPassword] = React.useState("");
  const [zkPasswordConfirm, setZkPasswordConfirm] = React.useState("");
  const [zkWarningChecked, setZkWarningChecked] = React.useState(false);
  const [recoveryCode, setRecoveryCode] = React.useState("");
  const [recoveryChecked, setRecoveryChecked] = React.useState(false);
  const [isMigrating, setIsMigrating] = React.useState(false);

  // Generate the recovery code after mount so client/server renders agree.
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRecoveryCode(generateRecoveryCode());
  }, []);

  const resetForm = React.useCallback(() => {
    setZkPassword("");
    setZkPasswordConfirm("");
    setZkWarningChecked(false);
    setRecoveryChecked(false);
    // Rotate the shown code: a code that was displayed and dismissed must not
    // be reused as "the same" code on a later open.
    setRecoveryCode(generateRecoveryCode());
  }, []);

  const handleCopyRecovery = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCode);
      toast.success("Recovery key copied.");
    } catch {
      toast.error("Could not copy. Select the key and copy it manually.");
    }
  };

  const handleMigrate = async () => {
    if (isMigrating) return;
    if (zkPassword.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    if (zkPassword !== zkPasswordConfirm) {
      toast.error("Passwords do not match");
      return;
    }
    if (!zkWarningChecked) {
      toast.error("Please confirm the data recovery warning");
      return;
    }
    if (!recoveryCode || !recoveryChecked) {
      toast.error("Please save and confirm your recovery key");
      return;
    }

    setIsMigrating(true);
    const toastId = toast.loading("Encrypting your journal...");

    try {
      // 1. Fetch plaintext entries from the server
      toast.loading("Fetching journal entries...", { id: toastId });
      const fetchRes = await getPlaintextEntriesForMigrationAction();
      if (!fetchRes.success || !fetchRes.entries) {
        throw new Error(fetchRes.error || "Failed to fetch entries");
      }

      const entries = fetchRes.entries;

      // 2. Generate random 16-byte salt and derive password key client-side
      toast.loading("Preparing your keys...", { id: toastId });
      const salt = generateRandomSalt();
      const passwordKey = await deriveKeyFromPasswordAsync(
        zkPassword,
        salt,
        KDF_ITERATIONS,
      );

      // 3. Generate a secure random master key client-side
      const newMasterKey = await generateMasterKey();
      const masterKeyHex = await exportKeyToHex(newMasterKey);

      // Second wrap of the master key, keyed by the recovery code the user is
      // about to save. Only the wrapped key + a hash of the code reach the
      // server; the helper re-unwraps it to prove it is valid.
      // Wrap under the exact code shown to (and saved by) the user.
      const recovery = await buildRecoveryKey(masterKeyHex, recoveryCode);

      // 4. Encrypt the master key with the password key
      const verificationCiphertext = await encryptText(
        masterKeyHex,
        passwordKey,
      );

      // 5. Encrypt all entry texts client-side
      toast.loading(`Encrypting ${entries.length} entries...`, { id: toastId });
      const encryptedEntries = [];
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i]!;

        // Encrypt fields using the master key
        const titleEnc = await encryptText(entry.title || "", newMasterKey);
        const contentHtmlEnc = await encryptText(
          entry.contentHtml,
          newMasterKey,
        );
        const contentTextEnc = await encryptText(
          entry.contentText,
          newMasterKey,
        );
        const contentJsonEnc = await encryptText(
          JSON.stringify(entry.contentJson),
          newMasterKey,
        );

        // Count words
        const wordCount = countWords(entry.contentText);

        encryptedEntries.push({
          id: entry.id,
          title: titleEnc,
          contentHtml: contentHtmlEnc,
          contentText: contentTextEnc,
          contentJson: contentJsonEnc,
          wordCount,
        });
      }

      // 6. Submit to the server. Bind the master-key proof so privileged
      // operations require possession of this master key.
      toast.loading("Saving your encrypted entries...", { id: toastId });
      const unlockProof = await deriveUnlockProofHex(newMasterKey);
      const enableRes = await enableClientEncryptionAction(
        salt,
        verificationCiphertext,
        encryptedEntries,
        unlockProof,
        KDF_ITERATIONS,
        {
          ciphertext: recovery.ciphertext,
          salt: recovery.salt,
          codeHash: recovery.codeHash,
        },
      );
      if (!enableRes.success) {
        throw new Error(
          enableRes.error || "Failed to enable client encryption",
        );
      }

      // Plaintext key caching is removed.
      safeStorage.removeItem("withink_master_key");
      safeStorage.removeSessionItem("withink_master_key");

      // 8. Update local context
      setEncryptionSettings({
        isClientEncrypted: true,
        encryptionSalt: salt,
        verificationCiphertext,
        kdfIterations: KDF_ITERATIONS,
        recoverySalt: recovery.salt,
        recoveryCiphertext: recovery.ciphertext,
        recoveryCreatedAt: new Date().toISOString(),
      });
      setMasterKey(newMasterKey);

      toast.success("Diary Password set. Your journal is encrypted.", {
        id: toastId,
      });
      onOpenChange(false);
      resetForm();
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Failed to migrate to zero-knowledge";
      toast.error(message, { id: toastId });
    } finally {
      setIsMigrating(false);
    }
  };

  const blockDismiss = (e: { preventDefault: () => void }) => {
    if (isMigrating) e.preventDefault();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && isMigrating) return;
        // Clear secret fields and rotate the shown code on dismiss; Radix
        // fires this for Escape, outside-click and the Cancel button.
        if (!next) resetForm();
        onOpenChange(next);
      }}
    >
      <DialogContent
        size="sm"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onEscapeKeyDown={blockDismiss}
        onPointerDownOutside={blockDismiss}
        onInteractOutside={blockDismiss}
      >
        <DialogHeader>
          <DialogTitle className="font-serif text-xl">
            Create a Diary Password
          </DialogTitle>
          <DialogDescription>
            This encrypts your journal on this device. It is different from the
            password you sign in with, and it never reaches our servers.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="zk-setup-password"
              className="text-body-small text-foreground font-medium"
            >
              Diary Password
            </label>
            <Input
              id="zk-setup-password"
              type="password"
              placeholder="At least 8 characters"
              autoComplete="new-password"
              value={zkPassword}
              onChange={(e) => setZkPassword(e.target.value)}
              disabled={isMigrating}
            />
          </div>
          <div className="space-y-2">
            <label
              htmlFor="zk-setup-password-confirm"
              className="text-body-small text-foreground font-medium"
            >
              Confirm Password
            </label>
            <Input
              id="zk-setup-password-confirm"
              type="password"
              placeholder="Confirm password"
              autoComplete="new-password"
              value={zkPasswordConfirm}
              onChange={(e) => setZkPasswordConfirm(e.target.value)}
              disabled={isMigrating}
            />
          </div>

          {recoveryCode && (
            <div className="border-border space-y-3 rounded-xl border p-4">
              <p className="text-body-small text-foreground font-medium">
                Recovery key
              </p>
              <p className="text-muted-foreground text-caption leading-relaxed">
                Save this key now — it is shown only once. You&apos;ll need it
                if you forget your Diary Password.
              </p>
              <div className="flex flex-wrap items-start gap-2">
                <code className="bg-muted text-foreground block min-w-0 flex-1 basis-full rounded-md px-3 py-2 font-mono text-sm leading-relaxed tracking-wider break-words whitespace-pre-wrap select-all sm:basis-auto">
                  {recoveryCode}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 px-4"
                  onClick={() => void handleCopyRecovery()}
                  disabled={isMigrating}
                >
                  Copy
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 gap-2 px-4"
                  onClick={() => downloadRecoveryKeyFile(recoveryCode)}
                  disabled={isMigrating}
                >
                  <Download className="h-4 w-4" aria-hidden />
                  Download
                </Button>
              </div>
              <p className="text-muted-foreground text-caption">
                The downloaded file is plain text — keep it private.
              </p>
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  id="zk-recovery-warning"
                  checked={recoveryChecked}
                  onChange={(e) => setRecoveryChecked(e.target.checked)}
                  disabled={isMigrating}
                  className="border-border text-accent focus:ring-accent mt-0.5 h-5 w-5 rounded"
                />
                <label
                  htmlFor="zk-recovery-warning"
                  className="text-muted-foreground text-body-small cursor-pointer leading-relaxed select-none"
                >
                  I have saved this recovery key. I understand Withink cannot
                  verify this or recover the key for me.
                </label>
              </div>
            </div>
          )}

          <div className="border-accent/25 bg-accent/5 mt-2 flex items-start gap-2.5 rounded-xl border p-4">
            <input
              type="checkbox"
              id="zk-warning"
              checked={zkWarningChecked}
              onChange={(e) => setZkWarningChecked(e.target.checked)}
              disabled={isMigrating}
              className="border-border text-accent focus:ring-accent mt-0.5 h-4 w-4 rounded"
            />
            <label
              htmlFor="zk-warning"
              className="text-muted-foreground text-body-small cursor-pointer leading-relaxed select-none"
            >
              I understand that if I lose both my Diary Password and my recovery
              key, nobody — not even withink — can recover my entries.
            </label>
          </div>
        </div>

        <DialogFooter className="mt-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isMigrating}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void handleMigrate()}
            disabled={
              isMigrating ||
              !zkPassword ||
              zkPassword.length < 8 ||
              zkPassword !== zkPasswordConfirm ||
              !zkWarningChecked ||
              !recoveryCode ||
              !recoveryChecked
            }
          >
            {isMigrating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                Encrypting…
              </>
            ) : (
              "Encrypt my journal"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
