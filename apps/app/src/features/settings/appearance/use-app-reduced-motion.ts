"use client";

import * as React from "react";
import { useReducedMotion } from "motion/react";

/**
 * True when either the OS asks for reduced motion OR the writer turned on the
 * in-app "Reduced motion" switch. `motion/react`'s own `useReducedMotion`
 * reads only the OS preference, so components that branch on it ignored the
 * app setting (VIS-06). Watching `data-reduce-motion` keeps every motion
 * component in step the moment the switch flips, without a new store.
 */
export function useAppReducedMotion(): boolean {
  const osPreference = useReducedMotion();
  const [appPreference, setAppPreference] = React.useState(false);

  React.useEffect(() => {
    const root = document.documentElement;
    const read = () =>
      setAppPreference(root.getAttribute("data-reduce-motion") === "true");

    read();
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(read);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-reduce-motion"],
    });
    return () => observer.disconnect();
  }, []);

  return Boolean(osPreference || appPreference);
}
