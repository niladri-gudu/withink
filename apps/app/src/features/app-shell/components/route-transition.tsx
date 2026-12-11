"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import { EASE_STANDARD_CSS, MOTION } from "@/lib/motion";
import { useAppReducedMotion } from "@/features/settings/appearance/use-app-reduced-motion";

const ROUTE_SETTLE_DISTANCE = 6; // px — a breath, not a slide

/**
 * Whether any route canvas has painted in this document yet. A fresh instance
 * after the fullscreen editor (where this boundary unmounts) is still a
 * navigation, not a hydration; only the document's first canvas is exempt.
 */
let hasPaintedRouteCanvas = false;

// Layout effects do not run on the server; falling back to an effect there
// keeps the SSR pass quiet without changing the browser's pre-paint timing.
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

/**
 * The hook above drives re-renders, but the effect must decide synchronously:
 * a preference flipped immediately before a navigation has not necessarily
 * flushed through state yet. Read the DOM and the media query directly.
 */
function prefersReducedMotionNow(): boolean {
  if (typeof window === "undefined") return true;
  if (document.documentElement.getAttribute("data-reduce-motion") === "true") {
    return true;
  }
  // Test environments (jsdom) have no matchMedia; treat that as "no motion".
  if (typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The one route transition for every authenticated, non-fullscreen page.
 *
 * The shell (and this boundary) stay mounted; only the server-rendered
 * children swap when the pathname changes. On that commit we replay a single
 * restrained fade-and-rise on the wrapper with the Web Animations API, before
 * the browser paints, so the incoming page never flashes at full opacity
 * first. The first paint is deliberately left alone: hydration has already
 * revealed the page, and fading it would read as a flicker.
 *
 * No `key` and no remount: server children, streamed Suspense state and the
 * editor's per-date instance are untouched. Reduced motion (OS or in-app)
 * skips the replay entirely rather than running a near-zero animation.
 */
export function RouteTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const reduceMotion = useAppReducedMotion();
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  // The document's first canvas starts "already settled"; every later instance
  // (including one re-mounted after the editor) starts unclaimed and animates.
  const lastSettledPath = React.useRef<string | null>(
    hasPaintedRouteCanvas ? null : pathname,
  );
  const animationRef = React.useRef<Animation | null>(null);

  useIsomorphicLayoutEffect(() => {
    hasPaintedRouteCanvas = true;

    // Hydration's own first paint is not a navigation, and a re-run caused by
    // a preference change is not one either.
    if (lastSettledPath.current === pathname) return;
    lastSettledPath.current = pathname;

    const element = wrapperRef.current;
    if (!element || reduceMotion || prefersReducedMotionNow()) return;

    // Rapid navigation: replace the in-flight settle rather than stacking.
    animationRef.current?.cancel();

    const animation = element.animate(
      [
        {
          opacity: 0,
          transform: `translate3d(0, ${ROUTE_SETTLE_DISTANCE}px, 0)`,
        },
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
      ],
      {
        duration: MOTION.base * 1000,
        easing: EASE_STANDARD_CSS,
        fill: "both",
      },
    );
    animationRef.current = animation;

    // Drop the fill once it lands so no transform outlives the transition
    // (a lingering transform would become a containing block for fixed
    // descendants). `finished` rejects when cancelled — that is expected.
    void animation.finished
      .catch(() => undefined)
      .then(() => {
        if (animationRef.current === animation) {
          animation.cancel();
          animationRef.current = null;
        }
      });
  }, [pathname, reduceMotion]);

  return (
    <div ref={wrapperRef} data-slot="route-canvas" className="w-full">
      {children}
    </div>
  );
}
