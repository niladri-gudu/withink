"use client";

import { useEffect } from "react";

import { hasOpenModal } from "@/lib/keyboard";

interface UseEditorShortcutsOptions {
  isRead: boolean;
  toggleFocusMode: () => void;
  openShortcuts: () => void;
}

/**
 * Cmd/Ctrl+/ opens the shortcut sheet; Cmd/Ctrl+. toggles focus mode.
 * Reading mode has no caret, so focus mode is unavailable there.
 */
export function useEditorShortcuts({
  isRead,
  toggleFocusMode,
  openShortcuts,
}: UseEditorShortcutsOptions) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.altKey || event.shiftKey) return;
      const isSlash = event.key === "/" || event.code === "Slash";
      const isPeriod = event.key === "." || event.code === "Period";
      if (isSlash) {
        event.preventDefault();
        openShortcuts();
        return;
      }
      if (isPeriod) {
        event.preventDefault();
        if (!isRead && !hasOpenModal()) toggleFocusMode();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isRead, toggleFocusMode, openShortcuts]);
}
