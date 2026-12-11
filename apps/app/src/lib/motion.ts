import type { Transition } from "motion/react";

/**
 * The JavaScript half of the motion scale defined in
 * `@withink/tokens/theme.css` (`--motion-*`, `--ease-*`). CSS handles the
 * overwhelming majority of motion; these values exist only for the few
 * `motion/react` surfaces that need to coordinate enter/exit.
 *
 * Roles, not components:
 *  - micro: hover/press feedback
 *  - enter: a surface arriving (dialog, banner, dock)
 *  - exit: a surface leaving
 */
export const MOTION = {
  instant: 0.09,
  fast: 0.14,
  base: 0.2,
  slow: 0.3,
} as const;

export const EASE_STANDARD = [0.22, 1, 0.36, 1] as const;
export const EASE_EXIT = [0.4, 0, 1, 1] as const;

/**
 * The standard curve as a CSS easing string, for Web Animations and CSS
 * callers. Derived from the tuple above so there is exactly one source.
 */
export const EASE_STANDARD_CSS = `cubic-bezier(${EASE_STANDARD.join(", ")})`;

export const motionMicro: Transition = {
  duration: MOTION.fast,
  ease: EASE_STANDARD,
};

export const motionEnter: Transition = {
  duration: MOTION.base,
  ease: EASE_STANDARD,
};

export const motionExit: Transition = {
  duration: MOTION.fast,
  ease: EASE_EXIT,
};
