"use client";

import * as React from "react";
import { Button } from "@withink/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@withink/ui/dialog";
import { Input } from "@withink/ui/input";
import { cn } from "@withink/utils";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { authClient, clearSessionCookies } from "@/lib/auth-client";
import { diaryCacheDB } from "@/lib/diary-cache-db";
import { clearSwCaches } from "@/lib/sw-cache";
import { clearZkHintCookie } from "@/features/profile/local-profile";

import { deleteAccountAction } from "../actions/settings-actions";

interface DeleteAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Credential accounts must re-enter their password (server-enforced). */
  hasCredentialAccount: boolean;
}

/**
 * Account-deletion confirmation on the Dialog primitive. Owns the
 * type-DELETE + password confirmation state; Radix owns focus trap/Escape —
 * dismissal is locked while deletion runs.
 */
export function DeleteAccountDialog({
  open,
  onOpenChange,
  hasCredentialAccount,
}: DeleteAccountDialogProps) {
  const [deleteConfirmText, setDeleteConfirmText] = React.useState("");
  const [deletePassword, setDeletePassword] = React.useState("");
  const [isDeleting, setIsDeleting] = React.useState(false);

  const handleDelete = async () => {
    if (deleteConfirmText !== "DELETE") {
      toast.error("Please type DELETE to confirm");
      return;
    }
    // Credential accounts must re-enter their password (server-enforced);
    // OAuth-only accounts have no password and skip this.
    if (hasCredentialAccount && !deletePassword.trim()) {
      toast.error("Please enter your password to confirm");
      return;
    }

    setIsDeleting(true);
    const toastId = toast.loading("Deconstructing your diary...");

    try {
      const res = await deleteAccountAction(
        hasCredentialAccount ? deletePassword : undefined,
      );
      if (!res.success) {
        throw new Error(res.error || "Failed to delete account");
      }

      toast.success("Diary dissolved successfully", { id: toastId });
      // The account is gone server-side: drop the local encrypted cache and
      // queue too, so a later sign-in on this browser cannot resurrect stale
      // edits or show another identity's local-first profile.
      clearZkHintCookie();
      await Promise.all([
        clearSwCaches(),
        diaryCacheDB.clearCurrentAccount(),
      ]).catch(() => {});
      clearSessionCookies();
      await authClient.signOut();
      window.location.href = "/login";
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "An unexpected error occurred";
      toast.error(message, { id: toastId });
      setIsDeleting(false);
    }
  };

  const blockDismiss = (e: { preventDefault: () => void }) => {
    if (isDeleting) e.preventDefault();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && isDeleting) return;
        onOpenChange(next);
        if (!next) {
          setDeleteConfirmText("");
          setDeletePassword("");
        }
      }}
    >
      <DialogContent
        size="sm"
        onEscapeKeyDown={blockDismiss}
        onPointerDownOutside={blockDismiss}
        onInteractOutside={blockDismiss}
      >
        <div className="space-y-2">
          <p className="text-readout text-destructive flex items-center gap-2">
            <span aria-hidden="true" className="bg-destructive h-px w-6" />
            Irreversible
          </p>
          <DialogTitle className="text-h3 text-foreground">
            Delete your account?
          </DialogTitle>
          <DialogDescription>
            This permanently erases every entry, letter and photo. Nothing can
            be recovered afterwards — download an archive first if you want to
            keep your writing.
          </DialogDescription>
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="delete-confirm"
              className="text-body-small text-foreground block font-medium"
            >
              Type <span className="text-readout">DELETE</span> to confirm
            </label>
            <Input
              id="delete-confirm"
              placeholder="DELETE"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              disabled={isDeleting}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="text-readout h-11 tracking-[0.2em]"
            />
          </div>
          {hasCredentialAccount && (
            <div className="space-y-2">
              <label
                htmlFor="delete-password"
                className="text-body-small text-foreground block font-medium"
              >
                Your password
              </label>
              <Input
                id="delete-password"
                type="password"
                placeholder="Confirm your password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                disabled={isDeleting}
                autoComplete="current-password"
                className="h-11"
              />
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isDeleting}
              className="sm:min-w-24"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleDelete()}
              disabled={isDeleting || deleteConfirmText !== "DELETE"}
              className={cn("gap-2 sm:min-w-32")}
            >
              {isDeleting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              )}
              {isDeleting ? "Deleting…" : "Delete account"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
