"use client";

import * as React from "react";
import { Button } from "@withink/ui/button";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { useEncryption } from "@/providers/encryption-provider";

import { downloadRecoveryKeyFile } from "../lib/recovery-key";

interface RecoveryKeyPanelProps {
  /** Account email used in the downloaded recovery file. */
  email?: string | null;
  /** Called after the user confirms they saved the key. */
  onDone: () => void;
  /** Optional secondary action (e.g. "Maybe later" in the one-time prompt). */
  onSkip?: () => void;
  skipLabel?: string;
  /** True when a recovery key already exists — copy switches to "Replace". */
  replacing?: boolean;
}

type Status = "idle" | "generating" | "ready";

function friendlyError(error: string | undefined): string {
  switch (error) {
    case "UNLOCK_PROOF_NOT_BOUND":
      return "Finish the one-time unlock verification first, then create your recovery key.";
    case "Locked":
      return "Unlock your diary first, then try again.";
    case "Too many attempts. Please try again in 5 minutes.":
      return error;
    default:
      return error || "Could not create a recovery key. Please try again.";
  }
}

/**
 * Shared recovery-key creation flow: generate → show once → confirm saved.
 * The provider performs the crypto and the server call; this panel owns only
 * presentation and the acknowledgement gate.
 */
export function RecoveryKeyPanel({
  email,
  onDone,
  onSkip,
  skipLabel = "Maybe later",
  replacing = false,
}: RecoveryKeyPanelProps) {
  const { saveRecoveryKey } = useEncryption();
  const [status, setStatus] = React.useState<Status>("idle");
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [confirmed, setConfirmed] = React.useState(false);
  const codeRef = React.useRef<HTMLElement>(null);

  // Move focus to the revealed key so keyboard and screen-reader users are
  // taken to the one thing they must save, rather than being dropped on body.
  React.useEffect(() => {
    if (status === "ready") codeRef.current?.focus();
  }, [status]);

  const handleCreate = async () => {
    setStatus("generating");
    setError(null);
    const result = await saveRecoveryKey();
    if (!result.success || !result.code) {
      setError(friendlyError(result.error));
      setStatus("idle");
      return;
    }
    setCode(result.code);
    setConfirmed(false);
    setStatus("ready");
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Recovery key copied.");
    } catch {
      toast.error("Could not copy. Select the key and copy it manually.");
    }
  };

  if (status === "ready") {
    return (
      <div className="space-y-4">
        <div className="border-border space-y-3 rounded-xl border p-4">
          <p className="text-body-small text-foreground font-medium">
            Your recovery key
          </p>
          <p className="text-caption text-muted-foreground">
            Save this now — it is shown only once. You&apos;ll need it if you
            forget your Diary Password; we can never recover it for you.
          </p>
          <code
            ref={codeRef}
            tabIndex={-1}
            role="status"
            aria-live="polite"
            className="bg-muted text-foreground block rounded-md px-3 py-2 font-mono text-sm leading-relaxed tracking-wider break-words whitespace-pre-wrap select-all focus:outline-none"
          >
            {code}
          </code>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 px-4"
              onClick={() => void handleCopy()}
            >
              Copy
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 gap-2 px-4"
              onClick={() => downloadRecoveryKeyFile(code, email)}
            >
              <Download className="h-4 w-4" aria-hidden />
              Download
            </Button>
          </div>
          <p className="text-caption text-muted-foreground">
            The downloaded file is plain text — keep it private.
          </p>
        </div>

        <div className="flex items-start gap-3">
          <input
            type="checkbox"
            id="zk-recovery-saved"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="border-border text-accent focus:ring-accent mt-0.5 h-5 w-5 rounded"
          />
          <label
            htmlFor="zk-recovery-saved"
            className="text-muted-foreground text-body-small cursor-pointer leading-relaxed select-none"
          >
            I have saved this recovery key. I understand Withink cannot verify
            this or recover the key for me.
          </label>
        </div>

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            onClick={onDone}
            disabled={!confirmed}
            className="px-6"
          >
            Done
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="border-border space-y-2 rounded-xl border p-4">
        <p className="text-body-small text-foreground font-medium">
          {replacing ? "Replace your recovery key" : "Create a recovery key"}
        </p>
        <p className="text-caption text-muted-foreground">
          A recovery key lets you set a new Diary Password if you forget yours,
          without losing any entries. Withink stores only an encrypted copy and
          a fingerprint — never the key itself — so only your copy can unlock
          your diary.
        </p>
      </div>

      {error && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {onSkip && (
          <Button
            type="button"
            variant="ghost"
            onClick={onSkip}
            disabled={status === "generating"}
          >
            {skipLabel}
          </Button>
        )}
        <Button
          type="button"
          onClick={() => void handleCreate()}
          disabled={status === "generating"}
          className="gap-2 px-6"
        >
          {status === "generating" && (
            <Loader2
              className="h-4 w-4 animate-spin motion-reduce:animate-none"
              aria-hidden
            />
          )}
          {status === "generating"
            ? "Creating…"
            : replacing
              ? "Create new key"
              : "Create key"}
        </Button>
      </div>
    </div>
  );
}
