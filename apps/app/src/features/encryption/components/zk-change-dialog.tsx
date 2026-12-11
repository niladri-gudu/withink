"use client";

import * as React from "react";
import { Button } from "@withink/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@withink/ui/dialog";
import { Input } from "@withink/ui/input";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  decryptText,
  deriveUnlockProofHex,
  encryptText,
  importKeyFromHex,
} from "@/lib/crypto-client";
import { deriveKeyFromPasswordAsync } from "@/lib/crypto-worker-client";
import { KDF_ITERATIONS } from "@/lib/kdf";
import { useEncryption } from "@/providers/encryption-provider";
import { updateDiaryPasswordAction } from "@/features/encryption/actions/encryption-actions";
import {
  clearZkHintCookie,
  updateLocalEncryption,
} from "@/features/profile/local-profile";

interface ZkChangeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Diary Password rotation on the Phase-1 Dialog primitive. Owns its form
 * state; Radix owns focus trap/Escape — dismissal is locked while the
 * re-encryption round-trip is in flight.
 */
export function ZkChangeDialog({ open, onOpenChange }: ZkChangeDialogProps) {
  const {
    encryptionSalt,
    verificationCiphertext,
    kdfIterations,
    recoverySalt,
    recoveryCiphertext,
    recoveryCreatedAt,
    setEncryptionSettings,
  } = useEncryption();
  const [zkOldPassword, setZkOldPassword] = React.useState("");
  const [zkNewPassword, setZkNewPassword] = React.useState("");
  const [zkNewPasswordConfirm, setZkNewPasswordConfirm] = React.useState("");
  const [isChanging, setIsChanging] = React.useState(false);

  const handleChange = async () => {
    if (zkNewPassword !== zkNewPasswordConfirm) {
      toast.error("New passwords do not match");
      return;
    }

    setIsChanging(true);
    const toastId = toast.loading("Updating Diary Password...");

    try {
      // 1. Derive key from old password
      const oldPasswordKey = await deriveKeyFromPasswordAsync(
        zkOldPassword,
        encryptionSalt,
        kdfIterations,
      );

      // 2. Decrypt verificationCiphertext to get master key hex
      let masterKeyHex: string;
      try {
        masterKeyHex = await decryptText(
          verificationCiphertext,
          oldPasswordKey,
        );
      } catch {
        throw new Error("Incorrect current Diary Password");
      }

      // 3. Derive key from new password using the same salt
      const newPasswordKey = await deriveKeyFromPasswordAsync(
        zkNewPassword,
        encryptionSalt,
        KDF_ITERATIONS,
      );

      // 4. Encrypt master key hex with new password key
      const newVerificationCiphertext = await encryptText(
        masterKeyHex,
        newPasswordKey,
      );

      // 5. Prove possession of the master key before replacing its wrap. The
      // server refuses the change without this proof, so a stolen session
      // cannot lock the account owner out by overwriting the key wrap.
      const masterKey = await importKeyFromHex(masterKeyHex);
      const unlockProof = await deriveUnlockProofHex(masterKey);

      // 6. Update server
      const res = await updateDiaryPasswordAction(
        newVerificationCiphertext,
        unlockProof,
        KDF_ITERATIONS,
      );
      if (!res.success) {
        throw new Error(
          res.error === "UNLOCK_PROOF_NOT_BOUND"
            ? "Unlock verification isn't set up for this account yet. Reopen the app to finish setup, then try again."
            : res.error || "Failed to update settings on server",
        );
      }

      // 7. Keep the React provider and the on-device profile in step with the
      // rotated wrap. Recovery fields are passed through unchanged (the
      // master key itself is unchanged) so the recovery key keeps working.
      setEncryptionSettings({
        isClientEncrypted: true,
        encryptionSalt,
        verificationCiphertext: newVerificationCiphertext,
        kdfIterations: KDF_ITERATIONS,
        recoverySalt,
        recoveryCiphertext,
        recoveryCreatedAt,
      });

      // 8. Persist the rotated wrap + KDF params to the local profile so a
      // later local-first boot uses the NEW password. Only the password wrap
      // rotated; the master key (and the recovery wrap) are unchanged.
      const profileUpdated = await updateLocalEncryption({
        encryptionSalt,
        verificationCiphertext: newVerificationCiphertext,
        kdfIterations: KDF_ITERATIONS,
      }).catch(() => false);

      if (!profileUpdated) {
        // The server is authoritative and already holds the new wrap. Drop the
        // local-first hint so the next reload re-seeds the profile from the
        // server rather than trusting a stale (old-password) local wrap.
        clearZkHintCookie();
        console.warn(
          "Diary Password rotated on the server, but the local profile could not be updated. Falling back to a server-seeded boot.",
        );
        toast.warning(
          "Password changed. Reload the page before writing on this device.",
          { id: toastId },
        );
      } else {
        toast.success("Diary Password updated successfully!", { id: toastId });
      }
      onOpenChange(false);
      setZkOldPassword("");
      setZkNewPassword("");
      setZkNewPasswordConfirm("");
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to change password";
      toast.error(message, { id: toastId });
    } finally {
      setIsChanging(false);
    }
  };

  const blockDismiss = (e: { preventDefault: () => void }) => {
    if (isChanging) e.preventDefault();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && isChanging) return;
        onOpenChange(next);
      }}
    >
      <DialogContent
        size="sm"
        onEscapeKeyDown={blockDismiss}
        onPointerDownOutside={blockDismiss}
        onInteractOutside={blockDismiss}
      >
        <DialogHeader>
          <DialogTitle className="font-serif text-xl">
            Change Diary Password
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="zk-current-password"
              className="text-body-small text-foreground font-medium"
            >
              Current Diary Password
            </label>
            <Input
              id="zk-current-password"
              type="password"
              placeholder="Enter current password"
              autoComplete="current-password"
              value={zkOldPassword}
              onChange={(e) => setZkOldPassword(e.target.value)}
              disabled={isChanging}
            />
          </div>
          <div className="space-y-2">
            <label
              htmlFor="zk-new-password"
              className="text-body-small text-foreground font-medium"
            >
              New Diary Password
            </label>
            <Input
              id="zk-new-password"
              type="password"
              placeholder="At least 8 characters"
              autoComplete="new-password"
              value={zkNewPassword}
              onChange={(e) => setZkNewPassword(e.target.value)}
              disabled={isChanging}
            />
          </div>
          <div className="space-y-2">
            <label
              htmlFor="zk-new-password-confirm"
              className="text-body-small text-foreground font-medium"
            >
              Confirm New Password
            </label>
            <Input
              id="zk-new-password-confirm"
              type="password"
              placeholder="Confirm new password"
              autoComplete="new-password"
              value={zkNewPasswordConfirm}
              onChange={(e) => setZkNewPasswordConfirm(e.target.value)}
              disabled={isChanging}
            />
          </div>
        </div>

        <DialogFooter className="mt-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isChanging}
          >
            Cancel
          </Button>
          <Button
            onClick={() => void handleChange()}
            disabled={
              isChanging ||
              !zkOldPassword ||
              !zkNewPassword ||
              !zkNewPasswordConfirm
            }
          >
            {isChanging ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving
              </>
            ) : (
              "Change Password"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
