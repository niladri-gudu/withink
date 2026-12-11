"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";

import { hasOpenModal } from "@/lib/keyboard";
import { zenAudioService } from "@/lib/zen-audio";
import { useMediaQuery } from "@/hooks/use-media-query";

import type { AmbientSound } from "./use-editor-preferences";

/** How long the revealed toolbar lingers on a phone in zen mode. */
const ZEN_REVEAL_HIDE_MS = 3000;
/** The app's one scroll container (the shell's <main id="main-content">). */
const SCROLL_ROOT_ID = "main-content";

interface UseEditorChromeOptions {
  /** The writing column — the dialogue zone on phones in focus mode. */
  editorZoneRef: RefObject<HTMLElement | null>;
  isFocusMode: boolean;
  setIsFocusMode: Dispatch<SetStateAction<boolean>>;
  typewriterEnabled: boolean;
  ambientSound: AmbientSound;
  /** Re-arm the reveal timer whenever the document snapshot changes. */
  documentText: string;
  documentHtml: string;
}

/**
 * The editor's presentation chrome: zen reveal, mobile focus isolation, the
 * scroll rule, ambient/typewriter sound, and Escape. None of it owns the
 * document or its persistence.
 */
export function useEditorChrome({
  editorZoneRef,
  isFocusMode,
  setIsFocusMode,
  typewriterEnabled,
  ambientSound,
  documentText,
  documentHtml,
}: UseEditorChromeOptions) {
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [toolbarRevealed, setToolbarRevealed] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleZenHide = useCallback(() => {
    if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
    revealTimerRef.current = setTimeout(
      () => setToolbarRevealed(false),
      ZEN_REVEAL_HIDE_MS,
    );
  }, []);

  const revealZenToolbar = useCallback(() => {
    setToolbarRevealed(true);
    scheduleZenHide();
  }, [scheduleZenHide]);

  // Both entry points (header button, toolbar exit) route through here so a
  // fresh zen session always starts with chrome hidden — no reset effect.
  const toggleFocusMode = useCallback(() => {
    setToolbarRevealed(false);
    if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
    setIsFocusMode((prev) => !prev);
  }, [setIsFocusMode]);

  useEffect(() => {
    return () => {
      if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
    };
  }, []);

  // On a phone, focus mode is a place, not a toggle: everything outside the
  // dialogue leaves the accessibility tree so a swipe lands on the page.
  useEffect(() => {
    if (!isFocusMode || !isMobile) return;
    const isolated: Array<{ element: HTMLElement; hadInert: string | null }> =
      [];
    let node: HTMLElement | null = editorZoneRef.current;
    while (node && node !== document.body) {
      const parent: HTMLElement | null = node.parentElement;
      for (const sibling of Array.from<Element>(parent?.children ?? [])) {
        if (sibling === node || !(sibling instanceof HTMLElement)) continue;
        if (sibling.getAttribute("aria-hidden") === "true") continue;
        if (sibling.getAttribute("data-radix-portal") !== null) continue;
        isolated.push({
          element: sibling,
          hadInert: sibling.getAttribute("inert"),
        });
        sibling.setAttribute("inert", "");
        sibling.setAttribute("aria-hidden", "true");
      }
      node = parent;
    }
    return () => {
      for (const { element, hadInert } of isolated) {
        element.removeAttribute("aria-hidden");
        if (hadInert === null) element.removeAttribute("inert");
        else element.setAttribute("inert", hadInert);
      }
    };
  }, [isFocusMode, isMobile, editorZoneRef]);

  // Typing (each snapshot tick) keeps the revealed toolbar alive; it tucks
  // itself away once the writer settles back into the page.
  useEffect(() => {
    if (isFocusMode && isMobile && toolbarRevealed && documentText) {
      scheduleZenHide();
    }
  }, [
    documentHtml,
    documentText,
    isFocusMode,
    isMobile,
    toolbarRevealed,
    scheduleZenHide,
  ]);

  // The top row is quiet, so its hairline (the scroll-progress rule) draws in
  // as the page moves. rAF-throttled; only re-renders when it changes.
  useEffect(() => {
    const scroller = document.getElementById(SCROLL_ROOT_ID);
    if (!scroller) return;

    let rafId: number | null = null;
    let lastScrolled = false;

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const next = scroller.scrollTop > 8;
        if (next !== lastScrolled) {
          lastScrolled = next;
          setScrolled(next);
        }
      });
    };

    scroller.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => {
      scroller.removeEventListener("scroll", handleScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  // Escape leaves zen (keyboard users shouldn't have to hunt for the exit).
  // A dialog/sheet owns Escape while it is open: never exit zen underneath it.
  useEffect(() => {
    if (!isFocusMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Escape") return;
      if (hasOpenModal()) return;
      setIsFocusMode(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFocusMode, setIsFocusMode]);

  // Ambient sound management
  useEffect(() => {
    if (isFocusMode && ambientSound !== "none") {
      zenAudioService.startAmbientLandscape(ambientSound);
    } else {
      zenAudioService.stopAmbientLandscape();
    }
    return () => {
      zenAudioService.stopAmbientLandscape();
    };
  }, [isFocusMode, ambientSound]);

  // Mechanical typing sounds keydown listener
  useEffect(() => {
    if (!isFocusMode || !typewriterEnabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") return;
      const ignoreKeys = [
        "Shift",
        "Control",
        "Alt",
        "Meta",
        "CapsLock",
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
      ];
      if (ignoreKeys.includes(e.key)) return;

      zenAudioService.playTypewriterClick();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFocusMode, typewriterEnabled]);

  const zenHidesChrome = isFocusMode && isMobile;

  return {
    isMobile,
    scrolled,
    toolbarRevealed,
    revealZenToolbar,
    toggleFocusMode,
    zenHidesChrome,
  };
}
