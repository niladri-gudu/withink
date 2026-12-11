"use client";

import * as React from "react";
import { useTheme } from "next-themes";

import { applyThemeColorMetas, resolveStoredPalette } from "./theme-color";
import { readAppearancePref } from "./use-appearance";

/**
 * Keeps the browser chrome in step with the writer's sky and light choice.
 *
 * Mounted once inside the theme provider. It re-runs when next-themes resolves
 * a different skin (including an OS change while in System mode) and when the
 * `<html data-palette>` attribute changes, so navigation and reloads cannot
 * leave stale metadata behind.
 */
export function ThemeColorSync() {
  const { theme, resolvedTheme } = useTheme();

  const sync = React.useCallback(() => {
    const mode = resolvedTheme === "dark" ? "dark" : "light";
    const system = theme !== "light" && theme !== "dark";
    applyThemeColorMetas(
      resolveStoredPalette((key) => readAppearancePref(key)),
      mode,
      system,
    );
  }, [theme, resolvedTheme]);

  React.useEffect(() => {
    sync();
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-palette"],
    });
    return () => observer.disconnect();
  }, [sync]);

  return null;
}
