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

interface ZkRecoveryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Account email used in the downloaded recovery file. */
  email?: string | null;
  /** Switches the copy from "create" to "replace". */
  hasRecoveryKey?: boolean;
}

/**
 * Settings entry point for creating or replacing the recovery key. The
 * generation flow lives in `RecoveryKeyPanel`, which is shared with the
 * one-time post-unlock prompt.
 */
export function ZkRecoveryDialog({
  open,
  onOpenChange,
  email,
  hasRecoveryKey = false,
}: ZkRecoveryDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="sm"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle className="font-serif text-xl">
            {hasRecoveryKey ? "Replace recovery key" : "Create a recovery key"}
          </DialogTitle>
          <DialogDescription>
            A recovery key lets you set a new Diary Password if you forget the
            old one, without losing any entries. It is shown only once.
          </DialogDescription>
        </DialogHeader>

        <RecoveryKeyPanel
          email={email}
          replacing={hasRecoveryKey}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
