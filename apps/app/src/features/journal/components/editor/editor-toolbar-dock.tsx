"use client";

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";

import { useAppReducedMotion } from "@/features/settings/appearance/use-app-reduced-motion";

import { EditorToolbar } from "./editor-toolbar";

/* eslint-disable @typescript-eslint/no-explicit-any */

type AmbientSound = "none" | "rain" | "library" | "forest";

interface EditorToolbarDockProps {
  /** The live Tiptap instance; the dock renders empty until it exists. */
  editor: any;
  /**
   * False keeps the dock mounted but empty — the journal's phone-zen state
   * (hidden until the page is tapped). Defaults to always visible.
   */
  visible?: boolean;
  /**
   * Reports the keyboard-avoidance offset so hosts can keep caret-critical
   * scroll-padding in sync (the journal does; the letter composer does).
   */
  onBottomChange?: (px: number) => void;
  /** EditorToolbar passthroughs (zen/typewriter/ambient are journal-only). */
  isFocusMode?: boolean;
  onToggleFocusMode?: () => void;
  typewriterEnabled?: boolean;
  onToggleTypewriter?: () => void;
  ambientSound?: AmbientSound;
  onChangeAmbientSound?: (sound: AmbientSound) => void;
  /** The current selection — the journal passes it so a selection re-reveals. */
  selection?: { from: number; to: number } | null;
  /** Paragraph shape at the caret; "More" wears a dot when it differs. */
  blockState?: { active: boolean };
}

/**
 * The ONE owner of fixed bottom formatting chrome, shared by every
 * fullscreen writing surface (journal editor, letter composer). Centers in
 * the content column (right of the desktop rail), rides the visual viewport
 * above the soft keyboard, respects safe-area insets, and — when the host
 * asks (`dimWhenIdle`) — fades to a quiet ghost while the writer types and
 * returns in full on a pause, a selection or focus.
 */
export function EditorToolbarDock({
  editor,
  visible = true,
  onBottomChange,
  selection = null,
  blockState,
  dimWhenIdle = false,
  ...toolbarProps
}: EditorToolbarDockProps & { dimWhenIdle?: boolean }) {
  const reduceMotion = useAppReducedMotion();
  const [toolbarBottom, setToolbarBottom] = React.useState(16);

  // Keyboard avoidance: the visual viewport shrinks when the soft keyboard
  // opens; the toolbar rides the gap between viewport bottom and layout
  // bottom. rAF-throttled like every other viewport listener.
  React.useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let rafId: number | null = null;
    let lastBottom = -1;
    const update = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const fromBottom =
          window.innerHeight - viewport.height - viewport.offsetTop;
        const bottom = Math.max(fromBottom, 0) + 16;
        if (bottom !== lastBottom) {
          lastBottom = bottom;
          setToolbarBottom(bottom);
        }
      });
    };
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    update();
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  React.useEffect(() => {
    onBottomChange?.(toolbarBottom);
  }, [onBottomChange, toolbarBottom]);

  // Typing quiet: the toolbar dims while the writer types and returns in full
  // after a pause, on a selection, or when the host reveals it.
  const [typing, setTyping] = React.useState(false);
  React.useEffect(() => {
    if (!dimWhenIdle) return;
    const live = editor as {
      on?: (event: "update", handler: () => void) => unknown;
      off?: (event: "update", handler: () => void) => unknown;
    } | null;
    if (
      !live ||
      typeof live.on !== "function" ||
      typeof live.off !== "function"
    ) {
      return;
    }
    const on = live.on.bind(live);
    const off = live.off.bind(live);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onUpdate = () => {
      setTyping(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setTyping(false), 2000);
    };
    on("update", onUpdate);
    return () => {
      off("update", onUpdate);
      if (timer) clearTimeout(timer);
    };
  }, [editor, dimWhenIdle]);

  const hasSelection =
    !!selection && selection.from !== selection.to && selection.from >= 0;
  const dimmed = dimWhenIdle && visible && !hasSelection && typing;

  return (
    <div
      className="fixed right-[var(--shell-inset,0px)] left-[var(--shell-inset,0px)] z-40 flex justify-center px-2 transition-[bottom] duration-300 ease-out sm:px-4 md:left-[calc(var(--shell-inset,0px)+var(--sidebar-width))]"
      style={{
        bottom: `calc(${toolbarBottom}px + env(safe-area-inset-bottom))`,
      }}
    >
      <AnimatePresence>
        {editor && visible && (
          <motion.div
            key="editor-toolbar"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 0.18, ease: "easeOut" }
            }
            className="pointer-events-auto w-full sm:w-fit"
          >
            <div
              className={`border-border/80 bg-card/92 mx-auto w-full rounded-xl border backdrop-blur-md transition-[opacity,box-shadow] duration-300 sm:w-fit ${
                dimmed
                  ? "opacity-40 shadow-none hover:opacity-100"
                  : "opacity-100 shadow-sm"
              }`}
            >
              <EditorToolbar
                editor={editor}
                blockStateActive={blockState?.active}
                {...toolbarProps}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
