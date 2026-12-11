"use client";

import * as React from "react";

/**
 * Keeps the caret inside the *visual* viewport while the soft keyboard is
 * open, and reserves the matching scroll room on the app's one scroller.
 *
 * Why this exists: the editor lives inside `#main-content`, and ProseMirror's
 * own scroll-into-view math only knows the layout viewport. On iOS the layout
 * viewport does not shrink when the keyboard opens, so a caret near the bottom
 * of a long entry can sit behind the keyboard (and the floating dock) with no
 * correction. Chrome Android shrinks the layout viewport, but the last line
 * still lands under the dock. Both are corrected here using
 * `window.visualViewport`, which reports the actually-visible box.
 *
 * The guard only ever moves the scroll position when the caret is outside the
 * visible box — it never fights a reader who has scrolled away to re-read.
 */

/** App's single scroll container (the shell's <main id="main-content">). */
const SCROLL_ROOT_ID = "main-content";
/** Breathing room under a sticky header (48px row + safe-area). */
const HEADER_CLEARANCE = 56;
/** Minimum distance kept between the caret and the dock's top edge. */
const CARET_GAP = 12;
/** Extra room so the next line can be typed without an immediate re-scroll. */
const REVEAL_MARGIN = 8;

export interface CaretBox {
  top: number;
  bottom: number;
}

export interface VisibleBox {
  top: number;
  bottom: number;
}

/**
 * How far the scroller should move to return the caret to the visible box.
 * Positive scrolls down (content up); zero means the caret is already safe.
 * Pure so the viewport math is unit-tested without a browser.
 */
export function computeCaretScrollDelta(
  caret: CaretBox,
  visible: VisibleBox,
): number {
  if (caret.bottom > visible.bottom) {
    return Math.ceil(caret.bottom - visible.bottom + REVEAL_MARGIN);
  }
  if (caret.top < visible.top) {
    return -Math.ceil(visible.top - caret.top + REVEAL_MARGIN);
  }
  return 0;
}

/** The slice of a TipTap editor this guard needs (keeps the module `any`-free). */
interface GuardEditor {
  isDestroyed?: boolean;
  isFocused?: boolean;
  state: { selection: { head: number } };
  view: { coordsAtPos: (pos: number) => { top: number; bottom: number } };
  on?: (event: string, handler: () => void) => unknown;
  off?: (event: string, handler: () => void) => unknown;
}

interface Options {
  /**
   * The dock's bottom offset as reported by `EditorToolbarDock`
   * (`keyboard gap + 16`). Zero/none still reserves the dock's own height
   * when `reserveDock` is true.
   */
  dockOffset: number;
  /** The dock is visible and must not cover the caret (false in zen/read). */
  reserveDock: boolean;
  /** Dock height in CSS px (toolbar row + padding). */
  dockHeight?: number;
}

/**
 * Wire the guard for a mounted editor. Safe to call with a null/destroyed
 * editor and in browsers without `visualViewport` (the scroll padding is still
 * set, and the browser's own caret reveal remains in charge).
 */
export function useEditorCaretGuard(
  editor: unknown,
  { dockOffset, reserveDock, dockHeight = 64 }: Options,
) {
  // Reserve scroll room on the real scroller rather than on <html>: the app
  // never scrolls the document, so document-level scroll-padding was inert.
  React.useEffect(() => {
    const scroller = document.getElementById(SCROLL_ROOT_ID);
    if (!scroller) return;
    const bottom = dockOffset + (reserveDock ? dockHeight : 0) + 24;
    const previousTop = scroller.style.scrollPaddingTop;
    const previousBottom = scroller.style.scrollPaddingBottom;
    scroller.style.scrollPaddingTop = `${HEADER_CLEARANCE}px`;
    scroller.style.scrollPaddingBottom = `${bottom}px`;
    return () => {
      scroller.style.scrollPaddingTop = previousTop;
      scroller.style.scrollPaddingBottom = previousBottom;
    };
  }, [dockOffset, reserveDock, dockHeight]);

  React.useEffect(() => {
    const viewport = window.visualViewport;
    const scroller = document.getElementById(SCROLL_ROOT_ID);
    if (!viewport || !scroller) return;

    let rafId: number | null = null;

    const revealCaret = () => {
      rafId = null;
      const live = editor as GuardEditor | null;
      if (!live || live.isDestroyed || !live.isFocused) return;

      let caret: CaretBox;
      try {
        const coords = live.view.coordsAtPos(live.state.selection.head);
        caret = { top: coords.top, bottom: coords.bottom };
      } catch {
        // A teardown race or a caret in a detached node: nothing to reveal.
        return;
      }

      // `coordsAtPos` is in layout-viewport (client) coordinates; the visual
      // viewport tells us which slice of that box the keyboard leaves visible.
      const visibleTop = viewport.offsetTop + HEADER_CLEARANCE;
      const visibleBottom =
        viewport.offsetTop +
        viewport.height -
        dockOffset -
        (reserveDock ? dockHeight : 0) -
        CARET_GAP;

      const delta = computeCaretScrollDelta(caret, {
        top: visibleTop,
        bottom: visibleBottom,
      });
      if (delta !== 0) scroller.scrollTop += delta;
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(revealCaret);
    };

    viewport.addEventListener("resize", schedule);
    // Deliberately not listening to `visualViewport` scroll: a reader who
    // pans the page with the keyboard open keeps their place.
    const live = editor as GuardEditor | null;
    const subscribes =
      typeof live?.on === "function" && typeof live?.off === "function";
    if (subscribes) {
      live!.on!("selectionUpdate", schedule);
      live!.on!("focus", schedule);
    }

    return () => {
      viewport.removeEventListener("resize", schedule);
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (subscribes) {
        live!.off!("selectionUpdate", schedule);
        live!.off!("focus", schedule);
      }
    };
  }, [editor, dockOffset, reserveDock, dockHeight]);
}
