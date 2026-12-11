"use client";

import * as React from "react";
import { MotionConfig } from "motion/react";

import { useAppReducedMotion } from "./use-app-reduced-motion";

/**
 * Makes the app's "Reduced motion" switch authoritative for every
 * `motion/react` animation (VIS-06). `MotionConfig reducedMotion="always"`
 * disables transform/layout animation; the CSS `[data-reduce-motion]` rules
 * already neutralise transitions and authored keyframes.
 */
export function MotionPreference({ children }: { children: React.ReactNode }) {
  const reduceMotion = useAppReducedMotion();
  return (
    <MotionConfig reducedMotion={reduceMotion ? "always" : "user"}>
      {children}
    </MotionConfig>
  );
}
