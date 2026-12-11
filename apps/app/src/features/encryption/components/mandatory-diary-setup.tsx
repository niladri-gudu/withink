"use client";

import * as React from "react";
import { BrandLoader } from "@withink/ui/brand-loader";
import { Button } from "@withink/ui/button";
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
import { countWords } from "@/lib/utils/text";
import { useEncryption } from "@/providers/encryption-provider";
import {
  AcknowledgeCheckbox,
  fieldInputClass,
  PasswordToggle,
} from "@/features/auth/components/auth-plate";
import {
  enableClientEncryptionAction,
  getPlaintextEntriesForMigrationAction,
} from "@/features/encryption/actions/encryption-actions";

import { buildRecoveryKey, downloadRecoveryKeyFile } from "../lib/recovery-key";
import { EncryptionGate } from "./encryption-gate";

// Upper bound on the initial "how many entries need sealing" probe. It is only
// a display hint (the submit path re-fetches the entries authoritatively), so
// it must never hold the setup surface in its loading state indefinitely if the
// server action hangs or the tab is backgrounded.
const PRELOAD_TIMEOUT_MS = 15_000;

interface MandatoryDiarySetupProps {
  /** Account email written into the downloaded recovery file. */
  email?: string | null;
  onSetupSuccess: (
    masterKeyHex: string,
    salt: string,
    verificationCiphertext: string,
  ) => void;
}

export function MandatoryDiarySetup({
  email,
  onSetupSuccess,
}: MandatoryDiarySetupProps) {
  const { setEncryptionSettings, setMasterKey } = useEncryption();
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [warningChecked, setWarningChecked] = React.useState(false);
  const [recoveryCode, setRecoveryCode] = React.useState("");
  const [recoveryChecked, setRecoveryChecked] = React.useState(false);
  const [isMigrating, setIsMigrating] = React.useState(false);
  const [entryCount, setEntryCount] = React.useState<number | null>(null);
  const [loadingInitial, setLoadingInitial] = React.useState(true);
  // A ref closes the double-click window that React state alone cannot: the
  // button is disabled only on the next render, and the setup is one-way.
  const submittingRef = React.useRef(false);
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  // Focus the heading when the real form arrives (the first render is the
  // "preparing…" loader, which has no heading) so keyboard and screen-reader
  // users land in the gate rather than at the top of the document.
  React.useEffect(() => {
    if (!loadingInitial) headingRef.current?.focus();
  }, [loadingInitial]);

  // Check how many entries need migration on mount. Bounded so a hung action
  // (network stall, backgrounded tab) can never leave the setup surface in its
  // loading state forever; the submit path re-fetches the entries, so an
  // optimistic count is only a display hint, never a write decision.
  React.useEffect(() => {
    let cancelled = false;
    const fetchEntriesInfo = async () => {
      try {
        const res = await Promise.race([
          getPlaintextEntriesForMigrationAction(),
          new Promise<null>((resolve) =>
            setTimeout(() => resolve(null), PRELOAD_TIMEOUT_MS),
          ),
        ]);
        if (cancelled) return;
        if (res && res.success && res.entries) {
          setEntryCount(res.entries.length);
        } else {
          setEntryCount(0);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Failed to load entries count:", err);
          setEntryCount(0);
        }
      } finally {
        if (!cancelled) setLoadingInitial(false);
      }
    };
    void fetchEntriesInfo();
    return () => {
      cancelled = true;
    };
  }, []);

  // Generate the recovery code after mount so the server and client renders
  // agree (a random value during SSR would mismatch on hydration).
  React.useEffect(() => {
    // Intentionally post-mount: a random code during SSR would mismatch on
    // hydration, so this one-time set is the correct pattern.
    // eslint-disable-next-line react-hooks/set-state-in-effect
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

  const handleSetupAndMigrate = async (e: React.FormEvent) => {
    e.preventDefault();

    // Re-entrancy guard: migration is one-way, so never run it twice against
    // the same account (two salts/keys would leave a mismatched wrap). The ref
    // closes the window before the disabled button re-renders.
    if (submittingRef.current || isMigrating) return;
    submittingRef.current = true;

    if (password.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    if (!warningChecked) {
      toast.error("Please confirm the data recovery warning");
      return;
    }
    if (!recoveryCode || !recoveryChecked) {
      toast.error("Please save and confirm your recovery key");
      return;
    }

    setIsMigrating(true);
    const toastId = toast.loading(
      entryCount && entryCount > 0
        ? "Sealing your existing entries..."
        : "Securing your diary...",
    );

    try {
      // 1. Fetch entries to encrypt
      const fetchRes = await getPlaintextEntriesForMigrationAction();
      if (!fetchRes.success || !fetchRes.entries) {
        throw new Error(
          fetchRes.error || "Failed to fetch entries for migration",
        );
      }
      const entries = fetchRes.entries;

      // 2. Generate random salt and derive password key
      const salt = generateRandomSalt();
      const passwordKey = await deriveKeyFromPasswordAsync(
        password,
        salt,
        KDF_ITERATIONS,
      );

      // 3. Generate secure random master key
      const newMasterKey = await generateMasterKey();
      const masterKeyHex = await exportKeyToHex(newMasterKey);

      // A second wrap of the master key, keyed by the recovery code the user
      // is about to save. The helper re-unwraps it to prove it is valid; only
      // the wrapped key + a hash of the code ever reach the server.
      // Wrap under the exact code shown to (and saved by) the user. Generating
      // a second code here would store a wrap the user can never reproduce.
      const recovery = await buildRecoveryKey(masterKeyHex, recoveryCode);

      // 4. Encrypt the master key with password key
      const verificationCiphertext = await encryptText(
        masterKeyHex,
        passwordKey,
      );

      // 5. Encrypt all entry texts client-side
      if (entries.length > 0) {
        toast.loading(`Encrypting ${entries.length} entries...`, {
          id: toastId,
        });
      }
      const encryptedEntries = [];
      for (const entry of entries) {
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

      // 6. Submit settings and encrypted entries to the server.
      // The unlock proof binds this master key to the lock's unlock cookie so
      // the cookie can never be minted without possession of the key.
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

      // Plaintext raw key caching is removed for security compliance.
      localStorage.removeItem("withink_master_key");
      sessionStorage.removeItem("withink_master_key");

      // 8. Update client context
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

      toast.success(
        entries.length > 0
          ? `Your ${entries.length} existing ${entries.length === 1 ? "entry is" : "entries are"} sealed.`
          : "Diary Password set successfully!",
        { id: toastId },
      );

      onSetupSuccess(masterKeyHex, salt, verificationCiphertext);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Encryption setup failed";
      toast.error(message, { id: toastId });
    } finally {
      submittingRef.current = false;
      setIsMigrating(false);
    }
  };

  if (loadingInitial) {
    return <BrandLoader message="preparing your private diary..." />;
  }

  const isMigratingOldData = entryCount !== null && entryCount > 0;

  return (
    <EncryptionGate variant="stacked" readout="Diary lock / Setup">
      <div className="p-[var(--surface-pad)] sm:p-7">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-h2 text-foreground focus:outline-none"
        >
          {isMigratingOldData ? "Seal your journal" : "Create a Diary Password"}
        </h1>
        <p className="text-body text-muted-foreground mt-2 max-w-[46ch] text-pretty">
          {isMigratingOldData
            ? `Your ${entryCount} ${entryCount === 1 ? "entry is" : "entries are"} encrypted in your browser with this password before anything is sent back.`
            : "Your entries are encrypted in your browser with this password before they are saved. We never receive the password or a copy of the key."}
        </p>
        <div className="text-readout text-muted-foreground border-border mt-5 flex items-center gap-3 border-t pt-3">
          <span aria-hidden="true" className="bg-accent h-px w-5" />
          <span>Encryption / Diary Password</span>
        </div>

        <div className="border-border mt-6 space-y-2 border-t pt-4">
          <p className="text-body-small text-muted-foreground max-w-[46ch]">
            <span className="text-foreground">
              This is not your sign-in password.
            </span>{" "}
            Your sign-in password opens Withink. The Diary Password below
            encrypts your entries and never reaches our servers.
          </p>
        </div>

        <form onSubmit={handleSetupAndMigrate} className="mt-6 space-y-5">
          <div className="space-y-2">
            <label
              htmlFor="zk-setup-pwd"
              className="text-label text-muted-foreground"
            >
              Diary Password
            </label>
            <div className="relative">
              <Input
                id="zk-setup-pwd"
                type={showPassword ? "text" : "password"}
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isMigrating}
                required
                minLength={8}
                autoComplete="new-password"
                aria-describedby="zk-password-hint"
                className={fieldInputClass(false, "pr-16")}
              />
              <PasswordToggle
                shown={showPassword}
                onToggle={() => setShowPassword(!showPassword)}
                labels={{ show: "Show", hide: "Hide" }}
              />
            </div>
            <p
              id="zk-password-hint"
              className="text-caption text-muted-foreground"
            >
              At least 8 characters. Longer is safer — aim for 12 or a short
              phrase you won&apos;t forget.
            </p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="zk-setup-pwd-conf"
              className="text-label text-muted-foreground"
            >
              Confirm Diary Password
            </label>
            <Input
              id="zk-setup-pwd-conf"
              type="password"
              placeholder="Type it again"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={isMigrating}
              required
              autoComplete="new-password"
              aria-invalid={!!confirmPassword && confirmPassword !== password}
              aria-describedby={
                confirmPassword && confirmPassword !== password
                  ? "zk-setup-pwd-conf-error"
                  : undefined
              }
              className={fieldInputClass(
                !!confirmPassword && confirmPassword !== password,
              )}
            />
            {confirmPassword && confirmPassword !== password && (
              <p
                id="zk-setup-pwd-conf-error"
                role="alert"
                className="text-caption text-destructive"
              >
                The two passwords don&apos;t match yet.
              </p>
            )}
          </div>

          {/* Always mounted so the announcement is a change, not initial
              content inside a newly inserted live region. */}
          <p role="status" aria-live="polite" className="sr-only">
            {recoveryCode
              ? "Your recovery key is ready. Save it now — it is shown only once."
              : ""}
          </p>
          {recoveryCode && (
            <fieldset className="border-border space-y-3 border-t pt-5">
              <legend className="text-label text-muted-foreground mb-2 -ml-0">
                Recovery key
              </legend>
              <p className="text-caption text-muted-foreground">
                Save this key now — it is shown only once. You&apos;ll need it
                if you forget your Diary Password. If you reload this page
                before finishing, a new key is generated.
              </p>
              <div className="flex flex-wrap items-start gap-2">
                <code
                  id="zk-recovery-code"
                  className="bg-muted text-foreground block min-w-0 flex-1 basis-full rounded-md px-3 py-2 font-mono text-sm leading-relaxed tracking-wider break-words whitespace-pre-wrap select-all sm:basis-auto"
                >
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
                  onClick={() => downloadRecoveryKeyFile(recoveryCode, email)}
                  disabled={isMigrating}
                >
                  <Download className="h-4 w-4" aria-hidden />
                  Download
                </Button>
              </div>
              <AcknowledgeCheckbox
                id="zk-recovery-warning"
                checked={recoveryChecked}
                onChange={setRecoveryChecked}
                disabled={isMigrating}
              >
                I have saved this recovery key
              </AcknowledgeCheckbox>
              <p className="text-caption text-muted-foreground">
                We can&apos;t verify this for you. If the key is lost and you
                forget your Diary Password, your entries cannot be recovered.
                The downloaded file is plain text — keep it private.
              </p>
            </fieldset>
          )}

          <AcknowledgeCheckbox
            id="zk-setup-warning"
            checked={warningChecked}
            onChange={setWarningChecked}
            disabled={isMigrating}
          >
            I understand that if I lose both my Diary Password and my recovery
            key, nobody — not even withink — can recover my entries.
          </AcknowledgeCheckbox>

          <Button
            type="submit"
            size="lg"
            className="h-11 w-full"
            disabled={
              isMigrating ||
              !password ||
              password.length < 8 ||
              password !== confirmPassword ||
              !warningChecked ||
              !recoveryCode ||
              !recoveryChecked
            }
          >
            {isMigrating && (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
            )}
            {isMigrating
              ? isMigratingOldData
                ? "Encrypting your entries…"
                : "Sealing your diary…"
              : isMigratingOldData
                ? "Encrypt and unlock"
                : "Create Diary Password"}
          </Button>
        </form>
      </div>
    </EncryptionGate>
  );
}
