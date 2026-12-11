"use client";

import * as React from "react";

import { canOpenGlobalSearch } from "../lib/search-shortcut";

/**
 * Mounts the single Cmd/Ctrl+K listener for the app shell. Guards live in
 * `canOpenGlobalSearch` so typing, IME, auto-repeat and open modals always win
 * over the shortcut.
 */
export function useGlobalSearchShortcut({
  enabled,
  onOpen,
}: {
  enabled: boolean;
  onOpen: () => void;
}) {
  React.useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!canOpenGlobalSearch(event)) return;
      event.preventDefault();
      onOpen();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, onOpen]);
}
