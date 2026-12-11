"use client";

import * as React from "react";
import { Button } from "@withink/ui/button";
import { Input } from "@withink/ui/input";
import { Loader2 } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";

import { isValidRecoveryCode } from "@/lib/crypto-client";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useEncryption } from "@/providers/encryption-provider";
import { useAppReducedMotion } from "@/features/settings/appearance/use-app-reduced-motion";

import { EncryptionGate } from "./encryption-gate";

interface DiaryPasswordUnlockScreenProps {
  onUnlockSuccess?: () => void;
  /** Optional escape hatch for a shared device or a forgotten password. */
  onSignOut?: () => void;
}

export function DiaryPasswordUnlockScreen({
  onUnlockSuccess,
  onSignOut,
}: DiaryPasswordUnlockScreenProps) {
  const [password, setPassword] = React.useState("");
  const [isVerifying, setIsVerifying] = React.useState(false);
  const [shake, setShake] = React.useState(false);
  const [mode, setMode] = React.useState<"unlock" | "recovery">("unlock");
  const [recoveryCode, setRecoveryCode] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = React.useState("");
  const [unlockError, setUnlockError] = React.useState<string | null>(null);
  const [recoveryError, setRecoveryError] = React.useState<string | null>(null);
  const { unlockWithPassword, resetWithRecovery, recoveryCiphertext } =
    useEncryption();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const reduceMotion = useAppReducedMotion();

  // Switching between unlock and reset replaces the whole form. Move focus to
  // the new heading so keyboard and screen-reader users are not dropped on
  // <body> with no context.
  const switchMode = (next: "unlock" | "recovery") => {
    setMode(next);
    setUnlockError(null);
    setRecoveryError(null);
    setTimeout(() => headingRef.current?.focus(), 0);
  };

  // Trap keyboard focus inside the gate so Tab can't reach the (locked)
  // shell behind it — matching the PIN lock screen's behavior.
  const gateContainerRef = useFocusTrap(true);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVerifying || !password) return;

    setIsVerifying(true);
    setUnlockError(null);
    const result = await unlockWithPassword(password);
    if (result.ok) {
      onUnlockSuccess?.();
    } else if (result.reason === "not-ready") {
      // Settings haven't been seeded yet (or the wrap is unreadable). Do not
      // blame the user's password, and keep what they typed.
      setUnlockError(
        "Your diary is still loading. Please try again in a moment.",
      );
    } else {
      setUnlockError(
        "Incorrect Diary Password. Check it and try again — this is not your sign-in password.",
      );
      setPassword("");
      if (!reduceMotion) {
        setShake(true);
        setTimeout(() => setShake(false), 500);
      }
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
    setIsVerifying(false);
  };

  const handleRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVerifying || !recoveryCode || !recoveryCiphertext) return;

    // Validate the code's shape before any crypto or network call. The
    // canonical form is 32 base32 characters (A–Z, 2–7); describing that is
    // far clearer than the generic "didn't work" shown for an AES-GCM
    // authentication failure.
    setRecoveryError(null);
    if (!isValidRecoveryCode(recoveryCode)) {
      setRecoveryError(
        "That recovery key isn't complete. It has 32 letters and digits (A–Z and 2–7), usually written in groups of four.",
      );
      return;
    }
    if (newPassword.length < 8) {
      setRecoveryError("Your new Diary Password needs at least 8 characters.");
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setRecoveryError("The two new passwords don't match yet.");
      return;
    }

    setIsVerifying(true);
    const result = await resetWithRecovery(recoveryCode, newPassword);
    if (result.ok) {
      // The reset keeps the existing recovery wrap, so the key just used still
      // works. Say so, and point at the only place to replace it.
      toast.success(
        "Diary Password reset. Your existing recovery key still works — replace it in Settings → Privacy & security if it may have been exposed.",
        { duration: 10_000 },
      );
      onUnlockSuccess?.();
    } else {
      // Surface rate-limit / setup errors, but never distinguish a proof
      // mismatch from a wrong key — both stay the generic message.
      if (result.error?.startsWith("Too many attempts")) {
        setRecoveryError(result.error);
      } else if (result.error === "Recovery is not set up for this diary.") {
        setRecoveryError(result.error);
      } else if (
        result.error === "Recovery failed. Please try again." ||
        result.error === "Recovery settings changed. Please try again."
      ) {
        // Infrastructure/race failures are not evidence about the code, so
        // show the real reason instead of blaming the key.
        setRecoveryError(result.error);
      } else if (result.error === "UNLOCK_PROOF_NOT_BOUND") {
        setRecoveryError(
          "Finish the one-time unlock verification first, then try again.",
        );
      } else {
        // Keep what they typed: re-entering a 32-character key after every
        // failure is error-prone, and retrying is always safe (the server
        // only rotates the wrap after a verified proof).
        setRecoveryError(
          "That recovery key didn't work. Check the code and try again.",
        );
      }
    }
    setIsVerifying(false);
  };

  return (
    <EncryptionGate
      containerRef={gateContainerRef}
      readout="Diary lock / Encrypted"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.22 }}
        className="p-[var(--surface-pad)] sm:p-7"
      >
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-h2 text-foreground focus:outline-none"
        >
          {mode === "unlock"
            ? "Unlock your diary"
            : "Reset with a recovery key"}
        </h1>
        <p className="text-body text-muted-foreground mt-2 max-w-[42ch]">
          {mode === "unlock"
            ? "Your entries are encrypted on this device. Enter your Diary Password to decrypt them here — it never leaves your device."
            : "Enter the recovery key you saved when you sealed your diary, then choose a new Diary Password. Your entries stay encrypted; only the password changes."}
        </p>
        <p className="text-caption text-muted-foreground mt-3 max-w-[46ch]">
          <span className="text-foreground">Sign-in password</span> opens
          Withink · <span className="text-foreground">Diary Password</span>{" "}
          decrypts your entries ·{" "}
          <span className="text-foreground">Device PIN</span> unlocks this
          device · <span className="text-foreground">Recovery key</span> resets
          a forgotten Diary Password.
        </p>
        <div className="text-readout text-muted-foreground border-border mt-5 flex items-center gap-3 border-t pt-3">
          <span aria-hidden="true" className="bg-accent h-px w-5" />
          <span>
            {mode === "unlock" ? "Diary Password / Unlock" : "Recovery / Reset"}
          </span>
        </div>

        {mode === "unlock" ? (
          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div className="space-y-2">
              <label
                htmlFor="diary-password"
                className="text-label text-muted-foreground"
              >
                Diary Password
              </label>
              <motion.div
                animate={
                  shake && !reduceMotion
                    ? { x: [0, -10, 10, -10, 10, -5, 5, -2, 2, 0] }
                    : {}
                }
                transition={{ duration: 0.5 }}
              >
                <Input
                  ref={inputRef}
                  id="diary-password"
                  type="password"
                  placeholder="Your Diary Password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setUnlockError(null);
                  }}
                  className="bg-background h-11 text-base"
                  autoComplete="current-password"
                  autoFocus
                  disabled={isVerifying}
                  required
                  aria-invalid={!!unlockError}
                  aria-describedby={
                    unlockError ? "diary-password-error" : "diary-password-hint"
                  }
                />
              </motion.div>
              <p
                id="diary-password-hint"
                className="text-caption text-muted-foreground"
              >
                This is the password you chose to encrypt your entries, not your
                sign-in password. It never reaches our servers.
              </p>
              {unlockError && (
                <p
                  id="diary-password-error"
                  role="alert"
                  className="text-caption text-destructive"
                >
                  {unlockError}
                </p>
              )}
            </div>

            <Button
              type="submit"
              size="lg"
              className="h-11 w-full"
              disabled={isVerifying || !password}
            >
              {isVerifying && (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
              )}
              {isVerifying ? "Unlocking…" : "Unlock diary"}
            </Button>

            <Button
              type="button"
              variant="ghost"
              className="text-muted-foreground hover:text-foreground h-11 w-full"
              onClick={() => switchMode("recovery")}
              disabled={isVerifying}
            >
              Forgot your Diary Password?
            </Button>
          </form>
        ) : (
          <form onSubmit={handleRecovery} className="mt-6 space-y-5">
            {!recoveryCiphertext && (
              <p className="text-caption text-destructive">
                This diary has no recovery key on file, so a forgotten Diary
                Password cannot be reset.
              </p>
            )}
            {recoveryError && (
              <p role="alert" className="text-caption text-destructive">
                {recoveryError}
              </p>
            )}
            <div className="space-y-2">
              <label
                htmlFor="recovery-code"
                className="text-label text-muted-foreground"
              >
                Recovery key
              </label>
              <Input
                id="recovery-code"
                type="text"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                placeholder="XXXX-XXXX-XXXX-…"
                value={recoveryCode}
                onChange={(e) => {
                  setRecoveryCode(e.target.value);
                  setRecoveryError(null);
                }}
                className="bg-background h-11 font-mono text-base tracking-wider"
                disabled={isVerifying}
                required
                aria-invalid={!!recoveryError}
                aria-describedby="recovery-code-hint"
              />
              <p
                id="recovery-code-hint"
                className="text-caption text-muted-foreground"
              >
                32 letters and digits (A–Z and 2–7), usually in groups of four.
              </p>
            </div>
            <div className="space-y-2">
              <label
                htmlFor="recovery-new-password"
                className="text-label text-muted-foreground"
              >
                New Diary Password
              </label>
              <Input
                id="recovery-new-password"
                type="password"
                placeholder="At least 8 characters"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="bg-background h-11 text-base"
                disabled={isVerifying}
                required
              />
            </div>
            <div className="space-y-2">
              <label
                htmlFor="recovery-new-password-confirm"
                className="text-label text-muted-foreground"
              >
                Confirm new password
              </label>
              <Input
                id="recovery-new-password-confirm"
                type="password"
                placeholder="Type it again"
                autoComplete="new-password"
                value={newPasswordConfirm}
                onChange={(e) => setNewPasswordConfirm(e.target.value)}
                className="bg-background h-11 text-base"
                disabled={isVerifying}
                required
              />
            </div>

            <Button
              type="submit"
              size="lg"
              className="h-11 w-full"
              disabled={
                isVerifying ||
                !recoveryCiphertext ||
                !recoveryCode ||
                newPassword.length < 8 ||
                newPassword !== newPasswordConfirm
              }
            >
              {isVerifying && (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
              )}
              {isVerifying ? "Resetting…" : "Reset Diary Password"}
            </Button>

            <Button
              type="button"
              variant="ghost"
              className="text-muted-foreground hover:text-foreground h-11 w-full"
              onClick={() => switchMode("unlock")}
              disabled={isVerifying}
            >
              Back to Diary Password
            </Button>
          </form>
        )}

        {onSignOut && (
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground mt-2 h-11 w-full"
            onClick={onSignOut}
            disabled={isVerifying}
          >
            Sign out and use a different account
          </Button>
        )}
      </motion.div>
    </EncryptionGate>
  );
}
