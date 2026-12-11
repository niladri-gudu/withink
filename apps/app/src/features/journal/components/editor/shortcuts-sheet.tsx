"use client";

import { Button } from "@withink/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@withink/ui/sheet";

import { isApplePlatform } from "@/lib/keyboard";

import {
  EDITOR_SHORTCUTS,
  SHORTCUT_GROUPS,
  shortcutKeyLabel,
} from "./editor-shortcuts";

interface ShortcutsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * The discoverable home for every editor shortcut. Bottom sheet on phones,
 * right folio panel on md+ — the same secondary-workflow shape as the
 * formatting sheet. Radix owns focus trapping and Escape.
 */
export function ShortcutsSheet({ open, onOpenChange }: ShortcutsSheetProps) {
  // Radix only mounts the sheet body once it opens (client-side), so reading
  // the platform here cannot cause a hydration mismatch.
  const apple = isApplePlatform();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="auto">
        <SheetHeader>
          <SheetTitle>Keyboard shortcuts</SheetTitle>
          <SheetDescription>
            Everything you can do without leaving the page.
          </SheetDescription>
        </SheetHeader>

        <div className="no-scrollbar -mx-1 flex-1 overflow-y-auto px-1 pb-2">
          {SHORTCUT_GROUPS.map((group) => {
            const items = EDITOR_SHORTCUTS.filter(
              (shortcut) => shortcut.group === group,
            );
            if (items.length === 0) return null;
            const headingId = `shortcuts-${group.toLowerCase()}`;
            return (
              <section key={group} aria-labelledby={headingId} className="mb-5">
                <h3
                  id={headingId}
                  className="text-readout text-muted-foreground mb-2 tracking-[0.08em] uppercase"
                >
                  {group}
                </h3>
                <dl className="flex flex-col gap-0.5">
                  {items.map((shortcut) => (
                    <div
                      key={shortcut.id}
                      className="flex h-9 items-center justify-between gap-4"
                    >
                      <dt className="text-body-small text-foreground">
                        {shortcut.label}
                      </dt>
                      <dd>
                        <kbd className="border-border bg-secondary text-foreground rounded border px-1.5 py-0.5 font-mono text-[0.6875rem] tracking-wide">
                          {shortcutKeyLabel(shortcut, apple)}
                        </kbd>
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            );
          })}
        </div>

        <Button
          variant="outline"
          onClick={() => onOpenChange(false)}
          className="cursor-pointer"
        >
          Done
        </Button>
      </SheetContent>
    </Sheet>
  );
}
