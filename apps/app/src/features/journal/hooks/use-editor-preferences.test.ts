import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import {
  AMBIENT_KEY,
  FOCUS_KEY,
  TYPEWRITER_KEY,
  useEditorPreferences,
} from "./use-editor-preferences";

/**
 * Behaviour under test (`use-editor-preferences.ts`, created this session; no
 * prior test file): mount-time adoption of device preferences, a safe fallback
 * for an unknown soundscape, and immediate persistence of every change.
 *
 * Mandate, verbatim: "Extract the editor's lifecycle into explicit, typed,
 * testable responsibilities."
 */

describe("useEditorPreferences", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("defaults to calm, non-persisted-looking values", () => {
    const { result } = renderHook(() => useEditorPreferences());
    expect(result.current.isFocusMode).toBe(false);
    expect(result.current.typewriterEnabled).toBe(false);
    expect(result.current.ambientSound).toBe("none");
  });

  it("adopts stored preferences on mount", () => {
    window.localStorage.setItem(FOCUS_KEY, "true");
    window.localStorage.setItem(TYPEWRITER_KEY, "true");
    window.localStorage.setItem(AMBIENT_KEY, "rain");

    const { result } = renderHook(() => useEditorPreferences());
    expect(result.current.isFocusMode).toBe(true);
    expect(result.current.typewriterEnabled).toBe(true);
    expect(result.current.ambientSound).toBe("rain");
  });

  it("falls back to no sound for an unknown stored value", () => {
    window.localStorage.setItem(AMBIENT_KEY, "volcano");
    const { result } = renderHook(() => useEditorPreferences());
    expect(result.current.ambientSound).toBe("none");
  });

  it("persists every change immediately", () => {
    const { result } = renderHook(() => useEditorPreferences());

    act(() => result.current.setIsFocusMode(true));
    expect(window.localStorage.getItem(FOCUS_KEY)).toBe("true");

    act(() => result.current.setTypewriterEnabled(true));
    expect(window.localStorage.getItem(TYPEWRITER_KEY)).toBe("true");

    act(() => result.current.setAmbientSound("forest"));
    expect(window.localStorage.getItem(AMBIENT_KEY)).toBe("forest");

    act(() => result.current.setIsFocusMode(false));
    expect(window.localStorage.getItem(FOCUS_KEY)).toBe("false");
  });
});
