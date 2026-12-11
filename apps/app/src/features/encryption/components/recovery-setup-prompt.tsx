"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@withink/ui/dialog";

import { RecoveryKeyPanel } from "./recovery-key-panel";

interface RecoverySetupPromptProps {
  /** Account email used in the downloaded recovery file. */
  email?: string | null;
  /** Called when the user finishes or dismisses the prompt. */
  onDone: () => void;
}

/**
 * One-time, dismissible nudge for zero-knowledge accounts that sealed their
 * diary before recovery keys existed. Rendered by the app shell once the
 * master key is in memory and no recovery wrap is on file.
 */
export function RecoverySetupPrompt({
  email,
  onDone,
}: RecoverySetupPromptProps) {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onDone();
      }}
    >
      <DialogContent
        size="sm"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle className="font-serif text-xl">
            Add a recovery key
          </DialogTitle>
          <DialogDescription>
            Your diary was sealed before recovery keys existed. Add one now so a
            forgotten Diary Password can still be reset — without it, nobody can
            recover your entries.
          </DialogDescription>
        </DialogHeader>

        <RecoveryKeyPanel
          email={email}
          onDone={onDone}
          onSkip={onDone}
          skipLabel="Maybe later"
        />
      </DialogContent>
    </Dialog>
  );
}
