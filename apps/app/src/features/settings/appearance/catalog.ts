/**
 * Curated appearance catalog — owned by `@withink/tokens/native` so the web
 * and Expo clients read one source. This module keeps the app-facing type
 * aliases and re-exports, preserving every existing import.
 *
 * The ids MUST stay in sync with the pre-paint allowlists in `layout.tsx` and
 * the CSS selectors in `globals.css`; `@withink/tokens` owns the values.
 */

import {
  ACCENTS,
  APPEARANCE_KEYS,
  FONTS,
  getAccent,
  getFont,
  getPalette,
  getUiFont,
  isAccentId,
  isAccentUnlocked,
  isFontId,
  isFontUnlocked,
  isPaletteId,
  isPaletteUnlocked,
  isTierUnlocked,
  isUiFontId,
  isUiFontUnlocked,
  PALETTES,
  UI_FONTS,
  type AccentId,
  type AccentOption,
  type AppearanceTier,
  type FontId,
  type FontOption,
  type PaletteId,
  type PaletteOption,
  type UiFontId,
} from "@withink/tokens/native";

import type { ResolvedPlan } from "@/features/billing/config/plans";

export {
  ACCENTS,
  APPEARANCE_KEYS,
  FONTS,
  PALETTES,
  UI_FONTS,
  getAccent,
  getFont,
  getPalette,
  getUiFont,
  isAccentId,
  isAccentUnlocked,
  isFontId,
  isFontUnlocked,
  isPaletteId,
  isPaletteUnlocked,
  isTierUnlocked,
  isUiFontId,
  isUiFontUnlocked,
};

export type {
  AccentId,
  AccentOption,
  AppearanceTier,
  FontId,
  FontOption,
  PaletteId,
  PaletteOption,
  UiFontId,
};

export type AppearancePlan = ResolvedPlan;
