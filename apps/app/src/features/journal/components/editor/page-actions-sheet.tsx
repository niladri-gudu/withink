"use client";

import { Button } from "@withink/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@withink/ui/sheet";
import { cn } from "@withink/utils";
import {
  BookOpen,
  Copy,
  FileDown,
  Keyboard,
  Maximize2,
  Minimize2,
  Pencil,
  Printer,
  Search,
  type LucideIcon,
} from "lucide-react";

interface PageActionsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Reading mode is active for this page. */
  isRead: boolean;
  /** False for a blank page: copy/export/print have nothing to work on. */
  hasContent: boolean;
  onToggleRead: () => void;
  onPrint: () => void;
  onCopy: () => void;
  onExport: () => void;
  onShowShortcuts: () => void;
  /** Opens the app's one global search dialog. */
  onSearch: () => void;
  /** Phone entry point for zen (the top row keeps the toggle on larger screens). */
  isFocusMode: boolean;
  onToggleFocus: () => void;
}

function ActionRow({
  icon: Icon,
  label,
  hint,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "text-body-small focus-visible:ring-ring flex h-11 w-full items-center gap-3 rounded-md px-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none",
        disabled
          ? "text-muted-foreground/60 cursor-not-allowed"
          : "text-foreground hover:bg-muted cursor-pointer",
      )}
    >
      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="flex-1">{label}</span>
      {hint ? (
        <span className="text-caption text-muted-foreground">{hint}</span>
      ) : null}
    </button>
  );
}

/**
 * Per-page actions: reading mode, print, copy, Markdown export and the
 * shortcut help. Print/copy/export work from the already-decrypted live
 * document — nothing is re-fetched, decrypted or uploaded here.
 */
export function PageActionsSheet({
  open,
  onOpenChange,
  isRead,
  hasContent,
  onToggleRead,
  onPrint,
  onCopy,
  onExport,
  onShowShortcuts,
  onSearch,
  isFocusMode,
  onToggleFocus,
}: PageActionsSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="auto">
        <SheetHeader>
          <SheetTitle>This page</SheetTitle>
          <SheetDescription>
            Read, take a copy, or find another page.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-0.5">
          <ActionRow
            icon={isRead ? Pencil : BookOpen}
            label={isRead ? "Edit this page" : "Read this page"}
            hint={isRead ? undefined : "Reading mode"}
            onClick={onToggleRead}
          />
          {!isRead ? (
            <ActionRow
              icon={isFocusMode ? Minimize2 : Maximize2}
              label={isFocusMode ? "Exit focus mode" : "Focus mode"}
              hint="Zen"
              onClick={onToggleFocus}
            />
          ) : null}

          <div aria-hidden="true" className="bg-border/50 mx-2 my-1 h-px" />

          <p className="text-readout text-muted-foreground px-3 pt-1 pb-0.5">
            Take a copy
          </p>
          <ActionRow
            icon={Printer}
            label="Print"
            disabled={!hasContent}
            onClick={onPrint}
          />
          <ActionRow
            icon={Copy}
            label="Copy entry"
            disabled={!hasContent}
            onClick={onCopy}
          />
          <ActionRow
            icon={FileDown}
            label="Export as Markdown"
            hint=".md"
            disabled={!hasContent}
            onClick={onExport}
          />

          <div aria-hidden="true" className="bg-border/50 mx-2 my-1 h-px" />

          <ActionRow
            icon={Search}
            label="Search your diary"
            onClick={onSearch}
          />
          <ActionRow
            icon={Keyboard}
            label="Keyboard shortcuts"
            onClick={onShowShortcuts}
          />
        </div>

        {!hasContent ? (
          <p className="text-caption text-muted-foreground mt-3">
            Nothing to print or copy yet — this page is empty.
          </p>
        ) : null}

        <Button
          variant="outline"
          onClick={() => onOpenChange(false)}
          className="mt-auto cursor-pointer"
        >
          Done
        </Button>
      </SheetContent>
    </Sheet>
  );
}
