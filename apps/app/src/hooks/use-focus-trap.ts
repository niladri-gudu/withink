import { useEffect, useRef } from "react";

const FOCUSABLE_SELECTOR =
  'a[href], area[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), iframe, object, embed, [tabindex="0"], [contenteditable]';

/**
 * Traps Tab/Shift+Tab focus within the attached container while `active`.
 *
 * The focusable list is recomputed inside each Tab handler: dialogs whose
 * contents change while open (multi-step flows, inline confirmations) would
 * otherwise cycle through a stale element list that misses newly-shown
 * controls.
 */
export function useFocusTrap(
  active: boolean,
  /**
   * Used only when the element that opened the trap has been removed from the
   * DOM by the time it closes (for example, deleting the media item whose
   * thumbnail opened the lightbox). Returning null falls back to no restore.
   */
  getFallbackFocus?: () => HTMLElement | null,
) {
  const containerRef = useRef<HTMLElement | null>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);
  const restoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackRef = useRef(getFallbackFocus);
  useEffect(() => {
    fallbackRef.current = getFallbackFocus;
  });

  useEffect(() => {
    if (!active) return;

    previousActiveElementRef.current = document.activeElement as HTMLElement;

    const container = containerRef.current;
    if (!container) return;

    const getFocusableElements = () => {
      return Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => {
        // Filter out elements that are not visible or display none
        return !!(
          el.offsetWidth ||
          el.offsetHeight ||
          el.getClientRects().length
        );
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;

      const focusableElements = getFocusableElements();
      if (focusableElements.length === 0) {
        e.preventDefault();
        return;
      }

      const firstElement = focusableElements[0]!;
      const lastElement = focusableElements[focusableElements.length - 1]!;

      // Focus escaped the trap (body, browser chrome, or a sibling overlay).
      // Pull it back to an edge instead of letting the next Tab leave.
      if (!container.contains(document.activeElement)) {
        (e.shiftKey ? lastElement : firstElement).focus();
        e.preventDefault();
        return;
      }

      if (e.shiftKey) {
        if (document.activeElement === firstElement) {
          lastElement.focus();
          e.preventDefault();
        }
      } else {
        if (document.activeElement === lastElement) {
          firstElement.focus();
          e.preventDefault();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    // Focus the first focusable element initially
    let focusTimer: ReturnType<typeof setTimeout> | undefined;
    const initialFocusable = getFocusableElements();
    if (initialFocusable.length > 0) {
      focusTimer = setTimeout(() => {
        initialFocusable[0]?.focus();
      }, 50);
    }

    return () => {
      if (focusTimer) clearTimeout(focusTimer);
      // A stale restore from a previous activation must not steal focus back
      // after this trap has already moved on.
      if (restoreTimerRef.current) clearTimeout(restoreTimerRef.current);
      window.removeEventListener("keydown", handleKeyDown);
      // Restore focus to the previously active element. If it was removed
      // while the trap was open, restore to the caller's fallback instead of
      // silently dropping focus to <body>.
      const restoreEl = previousActiveElementRef.current;
      const stillMounted =
        restoreEl !== null && restoreEl.isConnected === true;
      const target = stillMounted
        ? restoreEl
        : (fallbackRef.current?.() ?? null);
      if (target && target.isConnected !== false) {
        // Small delay to prevent issues with state updates
        restoreTimerRef.current = setTimeout(() => {
          if (target.isConnected !== false) target.focus();
          restoreTimerRef.current = null;
        }, 50);
      }
    };
  }, [active]);

  return containerRef;
}
