"use client";

import * as React from "react";

import { safeStorage } from "@/lib/safe-storage";

import {
  APPEARANCE_KEYS,
  isAccentId,
  isFontId,
  isPaletteId,
  isUiFontId,
  type AccentId,
  type FontId,
  type PaletteId,
  type UiFontId,
} from "./catalog";

export type Density = "comfortable" | "compact";

export interface AppearancePrefs {
  palette: PaletteId;
  font: FontId;
  uiFont: UiFontId;
  accent: AccentId;
  accentHue: number;
  scale: number;
  journalSize: number;
  leading: number;
  width: number;
  density: Density;
  reduceMotion: boolean;
}

export interface AppearanceLimits {
  scale: readonly [number, number];
  journalSize: readonly [number, number];
  leading: readonly [number, number];
  width: readonly [number, number];
}

export const APPEARANCE_LIMITS: AppearanceLimits = {
  scale: [0.875, 1.125],
  journalSize: [1, 1.5],
  leading: [1.5, 2],
  width: [52, 80],
};

export const APPEARANCE_DEFAULTS: AppearancePrefs = {
  palette: "midnight",
  font: "literata",
  uiFont: "schibsted",
  accent: "gold",
  accentHue: 78,
  scale: 1,
  journalSize: 1.1875,
  leading: 1.75,
  width: 66,
  density: "comfortable",
  reduceMotion: false,
};

/**
 * Appearance is account-scoped: two accounts in the same browser must never
 * inherit each other's sky, face, accent, or type scale. The non-secret account
 * id already lives in `withink-active-account` (written by the local profile
 * seeder and used by the IndexedDB layer), so it is the isolation key here too.
 *
 * These values are cosmetic, not secret: they stay plaintext in localStorage so
 * the pre-paint script can apply them synchronously. Encrypting them would
 * require async WebCrypto and reintroduce a default-theme flash.
 *
 * `reduceMotion` is deliberately device-level: an accessibility preference
 * should follow the person/device, and it must apply while the diary is locked.
 */
const ACCOUNT_STORAGE_KEY = "withink-active-account";
/** NUL cannot appear in a user id, matching the IndexedDB scope separator. */
const SCOPE_SEP = String.fromCharCode(0);
const DEVICE_KEYS: ReadonlySet<string> = new Set([APPEARANCE_KEYS.reduceMotion]);

/** The account whose appearance this browser should show, if known. */
export function getAppearanceAccountId(): string | null {
  return safeStorage.getItem(ACCOUNT_STORAGE_KEY);
}

/** localStorage key for one preference inside an account's namespace. */
export function scopedAppearanceKey(key: string, accountId: string): string {
  return `${accountId}${SCOPE_SEP}${key}`;
}

/**
 * Reads a preference for the active account, falling back to the legacy
 * browser-wide key so an upgrade does not lose the writer's current look. The
 * fallback is migrated into the account namespace on the next load.
 */
export function readAppearancePref(
  key: string,
  accountId: string | null = getAppearanceAccountId(),
): string | null {
  if (accountId && !DEVICE_KEYS.has(key)) {
    const scoped = safeStorage.getItem(scopedAppearanceKey(key, accountId));
    if (scoped !== null) return scoped;
  }
  return safeStorage.getItem(key);
}

function writeAppearancePref(
  key: string,
  value: string,
  accountId: string | null,
): void {
  if (accountId && !DEVICE_KEYS.has(key)) {
    safeStorage.setItem(scopedAppearanceKey(key, accountId), value);
    return;
  }
  safeStorage.setItem(key, value);
}

/**
 * One-time adoption of the pre-scoping browser-wide keys into the current
 * account's namespace. Runs only when a scoped key is absent, so a later
 * account can never claim another writer's stored choice.
 */
export function migrateLegacyAppearance(accountId: string | null): void {
  if (!accountId) return;
  for (const key of Object.values(APPEARANCE_KEYS)) {
    if (DEVICE_KEYS.has(key)) continue;
    const scopedKey = scopedAppearanceKey(key, accountId);
    if (safeStorage.getItem(scopedKey) !== null) continue;
    const legacy = safeStorage.getItem(key);
    if (legacy === null) continue;
    safeStorage.setItem(scopedKey, legacy);
    safeStorage.removeItem(key);
  }
  // Legacy scale fallback read by the pre-paint script.
  const paperScale = "withink-paper-scale";
  const scopedScale = scopedAppearanceKey(APPEARANCE_KEYS.scale, accountId);
  const legacyScale = safeStorage.getItem(paperScale);
  if (
    legacyScale !== null &&
    safeStorage.getItem(scopedScale) === null
  ) {
    safeStorage.setItem(scopedScale, legacyScale);
    safeStorage.removeItem(paperScale);
  }
}

function readString(key: string, accountId: string | null): string | null {
  return readAppearancePref(key, accountId);
}

function readNumber(
  key: string,
  fallback: number,
  min: number,
  max: number,
  accountId: string | null,
) {
  const raw = readAppearancePref(key, accountId);
  const value = raw === null ? NaN : Number(raw);
  return Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

function loadPrefs(accountId: string | null = getAppearanceAccountId()): AppearancePrefs {
  migrateLegacyAppearance(accountId);
  const palette = readString(APPEARANCE_KEYS.palette, accountId);
  const font = readString(APPEARANCE_KEYS.font, accountId);
  const uiFont = readString(APPEARANCE_KEYS.uiFont, accountId);
  const accent = readString(APPEARANCE_KEYS.accent, accountId);
  return {
    palette:
      palette && isPaletteId(palette) ? palette : APPEARANCE_DEFAULTS.palette,
    font: font && isFontId(font) ? font : APPEARANCE_DEFAULTS.font,
    uiFont: uiFont && isUiFontId(uiFont) ? uiFont : APPEARANCE_DEFAULTS.uiFont,
    accent: accent && isAccentId(accent) ? accent : APPEARANCE_DEFAULTS.accent,
    accentHue: readNumber(
      APPEARANCE_KEYS.accentHue,
      APPEARANCE_DEFAULTS.accentHue,
      0,
      360,
      accountId,
    ),
    scale: readNumber(
      APPEARANCE_KEYS.scale,
      APPEARANCE_DEFAULTS.scale,
      ...APPEARANCE_LIMITS.scale,
      accountId,
    ),
    journalSize: readNumber(
      APPEARANCE_KEYS.journalSize,
      APPEARANCE_DEFAULTS.journalSize,
      ...APPEARANCE_LIMITS.journalSize,
      accountId,
    ),
    leading: readNumber(
      APPEARANCE_KEYS.leading,
      APPEARANCE_DEFAULTS.leading,
      ...APPEARANCE_LIMITS.leading,
      accountId,
    ),
    width: readNumber(
      APPEARANCE_KEYS.width,
      APPEARANCE_DEFAULTS.width,
      ...APPEARANCE_LIMITS.width,
      accountId,
    ),
    density:
      readString(APPEARANCE_KEYS.density, accountId) === "compact"
        ? "compact"
        : "comfortable",
    reduceMotion:
      readString(APPEARANCE_KEYS.reduceMotion, accountId) === "true",
  };
}

/** Push a full preference object onto <html>. Safe to call at any time. */
export function applyAppearance(prefs: AppearancePrefs): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  if (prefs.palette === APPEARANCE_DEFAULTS.palette) {
    root.removeAttribute("data-palette");
  } else {
    root.setAttribute("data-palette", prefs.palette);
  }
  if (prefs.font === APPEARANCE_DEFAULTS.font) {
    root.removeAttribute("data-font");
  } else {
    root.setAttribute("data-font", prefs.font);
  }
  if (prefs.uiFont === APPEARANCE_DEFAULTS.uiFont) {
    root.removeAttribute("data-ui-font");
  } else {
    root.setAttribute("data-ui-font", prefs.uiFont);
  }
  // Always set the accent, including gold: gold is an explicit override of a
  // curated sky's own accent, not an absence of choice.
  root.setAttribute("data-accent", prefs.accent);

  root.style.setProperty("--accent-hue", String(prefs.accentHue));
  root.style.setProperty("--ui-scale", String(prefs.scale));
  root.style.setProperty("--journal-size", `${prefs.journalSize}rem`);
  root.style.setProperty("--journal-leading", String(prefs.leading));
  root.style.setProperty("--reading-width", `${prefs.width}ch`);

  if (prefs.density === "compact") {
    root.setAttribute("data-density", "compact");
  } else {
    root.removeAttribute("data-density");
  }
  if (prefs.reduceMotion) {
    root.setAttribute("data-reduce-motion", "true");
  } else {
    root.removeAttribute("data-reduce-motion");
  }
}

/**
 * Remove every curated appearance key and reset the live DOM to the defaults.
 * Called on sign-out so a different account on the same browser never inherits
 * another writer's sky, face, accent or scale. Light/dark mode stays a
 * device-level choice (next-themes owns that key).
 */
export function clearAppearanceStorage(
  accountId: string | null = getAppearanceAccountId(),
): void {
  // Adopt any pre-scoping keys into the signing-out account BEFORE removing
  // them, so they are restored on its next visit and are never inherited by
  // the next account. The account's own scoped keys are deliberately kept.
  migrateLegacyAppearance(accountId);
  for (const key of Object.values(APPEARANCE_KEYS)) {
    if (DEVICE_KEYS.has(key)) continue;
    safeStorage.removeItem(key);
  }
  // Legacy key still read by the pre-paint script as a scale fallback.
  safeStorage.removeItem("withink-paper-scale");
  // reduceMotion is device-level and intentionally survives sign-out.
  applyAppearance({
    ...APPEARANCE_DEFAULTS,
    reduceMotion:
      safeStorage.getItem(APPEARANCE_KEYS.reduceMotion) === "true",
  });
}

/**
 * Client-side appearance preference store (localStorage, same precedent as
 * withink-paper-scale). The pre-paint inline script in layout.tsx applies the
 * stored values before first paint; this hook re-reads the same keys after
 * hydration so the picker UI reflects them, and re-applies on change.
 *
 * Cosmetics only — no server action, and selections are grandfathered:
 * nothing ever revokes a stored preference.
 */
export function useAppearance(): AppearancePrefs & {
  hydrated: boolean;
  setPrefs: (patch: Partial<AppearancePrefs>) => void;
  reset: () => void;
} {
  const [prefs, setPrefsState] =
    React.useState<AppearancePrefs>(APPEARANCE_DEFAULTS);
  const [hydrated, setHydrated] = React.useState(false);
  const accountIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    accountIdRef.current = getAppearanceAccountId();
    const stored = loadPrefs(accountIdRef.current);
    setPrefsState(stored);
    applyAppearance(stored);
    setHydrated(true);
  }, []);

  const persist = React.useCallback((next: AppearancePrefs) => {
    const accountId = accountIdRef.current;
    writeAppearancePref(APPEARANCE_KEYS.palette, next.palette, accountId);
    writeAppearancePref(APPEARANCE_KEYS.font, next.font, accountId);
    writeAppearancePref(APPEARANCE_KEYS.uiFont, next.uiFont, accountId);
    writeAppearancePref(APPEARANCE_KEYS.accent, next.accent, accountId);
    writeAppearancePref(
      APPEARANCE_KEYS.accentHue,
      String(next.accentHue),
      accountId,
    );
    writeAppearancePref(APPEARANCE_KEYS.scale, String(next.scale), accountId);
    writeAppearancePref(
      APPEARANCE_KEYS.journalSize,
      String(next.journalSize),
      accountId,
    );
    writeAppearancePref(
      APPEARANCE_KEYS.leading,
      String(next.leading),
      accountId,
    );
    writeAppearancePref(APPEARANCE_KEYS.width, String(next.width), accountId);
    writeAppearancePref(APPEARANCE_KEYS.density, next.density, accountId);
    writeAppearancePref(
      APPEARANCE_KEYS.reduceMotion,
      String(next.reduceMotion),
      accountId,
    );
    applyAppearance(next);
  }, []);

  const setPrefs = React.useCallback(
    (patch: Partial<AppearancePrefs>) => {
      setPrefsState((prev) => {
        const next = { ...prev, ...patch };
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const reset = React.useCallback(() => {
    setPrefsState(APPEARANCE_DEFAULTS);
    persist(APPEARANCE_DEFAULTS);
  }, [persist]);

  return { ...prefs, hydrated, setPrefs, reset };
}
