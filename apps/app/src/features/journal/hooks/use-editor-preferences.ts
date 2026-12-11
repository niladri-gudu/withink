"use client";

import * as React from "react";

import { safeStorage } from "@/lib/safe-storage";

/**
 * Editor preferences that outlive a visit: focus mode, typewriter scrolling,
 * and the ambient soundscape. They are device-local reading preferences, not
 * journal data, so they never sync and never enter the entry payload.
 *
 * Caller: `journal-editor-shell.tsx` (replaces three inline states and their
 * persistence effects). No existing hook owns these keys (the sibling hooks
 * are auto-save, local journal, local notebooks, and sync status).
 *
 * Storage schema: `withink-focus-mode` and `withink-typewriter-enabled` hold
 * "true" or "false"; `withink-ambient-sound` holds `none|rain|library|forest`,
 * with anything else falling back to `none`.
 *
 * Mandate, verbatim: "Extract the editor's lifecycle into explicit, typed,
 * testable responsibilities." "Extract responsibilities into appropriately
 * named modules."
 */

export type AmbientSound = "none" | "rain" | "library" | "forest";

export const FOCUS_KEY = "withink-focus-mode";
export const TYPEWRITER_KEY = "withink-typewriter-enabled";
export const AMBIENT_KEY = "withink-ambient-sound";

const AMBIENT_SOUNDS: readonly AmbientSound[] = [
  "none",
  "rain",
  "library",
  "forest",
];

function readAmbientSound(): AmbientSound {
  const stored = safeStorage.getItem(AMBIENT_KEY);
  return AMBIENT_SOUNDS.includes(stored as AmbientSound)
    ? (stored as AmbientSound)
    : "none";
}

export interface EditorPreferences {
  isFocusMode: boolean;
  setIsFocusMode: React.Dispatch<React.SetStateAction<boolean>>;
  typewriterEnabled: boolean;
  setTypewriterEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  ambientSound: AmbientSound;
  setAmbientSound: React.Dispatch<React.SetStateAction<AmbientSound>>;
}

export function useEditorPreferences(): EditorPreferences {
  const [isFocusMode, setIsFocusMode] = React.useState(
    () => safeStorage.getItem(FOCUS_KEY) === "true",
  );
  const [typewriterEnabled, setTypewriterEnabled] = React.useState(
    () => safeStorage.getItem(TYPEWRITER_KEY) === "true",
  );
  const [ambientSound, setAmbientSound] =
    React.useState<AmbientSound>(readAmbientSound);

  React.useEffect(() => {
    safeStorage.setItem(FOCUS_KEY, String(isFocusMode));
  }, [isFocusMode]);

  React.useEffect(() => {
    safeStorage.setItem(TYPEWRITER_KEY, String(typewriterEnabled));
  }, [typewriterEnabled]);

  React.useEffect(() => {
    safeStorage.setItem(AMBIENT_KEY, ambientSound);
  }, [ambientSound]);

  return {
    isFocusMode,
    setIsFocusMode,
    typewriterEnabled,
    setTypewriterEnabled,
    ambientSound,
    setAmbientSound,
  };
}
