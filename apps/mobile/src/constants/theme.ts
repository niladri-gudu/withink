/**
 * Mobile theme: the shared `@withink/tokens` appearance catalogue resolved to
 * concrete RN colours, plus the Meridian typography roles.
 *
 * `theme.css` remains the web source of truth; values here come from the same
 * OKLCH table in `@withink/tokens/native`, so a palette change lands on both
 * clients at once.
 *
 * Meridian roles: Literata (or the chosen reading face) for display/reading,
 * Schibsted Grotesk (or the chosen UI face) for the interface, a mono for
 * instrument readouts. Every type scale pulls weight-specific families so
 * headings can be Literata 600 — see `useAppFonts()`.
 */

import '@/global.css';

import { Platform } from 'react-native';
import {
  resolveAppearanceTheme,
  type AccentId,
  type FontId,
  type PaletteId,
  type ThemeMode,
  type ThemeTokens,
  type UiFontId,
} from '@withink/tokens/native';

/**
 * Weight-specific family names. RN does not synthesise weights reliably from
 * a single registered face, so each weight is its own family.
 */
export interface FontFamilies {
  /** Body/interface regular → `sans`. */
  sans: string;
  sansMedium: string;
  sansSemiBold: string;
  sansBold: string;
  /** Reading serif, regular → `serif`. */
  serif: string;
  serifMedium: string;
  serifSemiBold: string;
  serifBold: string;
  mono: string;
  monoMedium: string;
  monoBold: string;
  /** Legacy italic reading face. */
  hand: string;
}

const WI = 'ui-sans-serif, system-ui, -apple-system, sans-serif';
const GI = 'Georgia, Cambria, "Times New Roman", serif';
const MI = 'ui-monospace, SFMono-Regular, Menlo, monospace';

/** The registered Meridian faces (loaded by `useAppFonts()`). */
export const SCHIBSTED: FontFamilies = {
  sans: 'SchibstedGrotesk_400Regular',
  sansMedium: 'SchibstedGrotesk_500Medium',
  sansSemiBold: 'SchibstedGrotesk_600SemiBold',
  sansBold: 'SchibstedGrotesk_700Bold',
  serif: 'Literata_400Regular',
  serifMedium: 'Literata_500Medium',
  serifSemiBold: 'Literata_600SemiBold',
  serifBold: 'Literata_700Bold',
  mono: 'JetBrainsMono_400Regular',
  monoMedium: 'JetBrainsMono_500Medium',
  monoBold: 'JetBrainsMono_700Bold',
  hand: 'Literata_400Regular_Italic',
};

/** Web has no font loader; these resolve through `global.css`. */
export const SYSTEM_FONTS: FontFamilies = {
  sans: WI,
  sansMedium: WI,
  sansSemiBold: WI,
  sansBold: WI,
  serif: GI,
  serifMedium: GI,
  serifSemiBold: GI,
  serifBold: GI,
  mono: MI,
  monoMedium: MI,
  monoBold: MI,
  hand: 'Georgia, "Times New Roman", serif',
};

type Weight = 'regular' | 'medium' | 'semiBold' | 'bold';

/**
 * Reading faces. Literata has weight-specific families; the other catalogued
 * serifs are not bundled on native yet, so they fall back to the native
 * serif face until their packages are added (see the appearance screen note).
 */
const READING_FONTS: Record<FontId, { family: string; native: boolean }> = {
  literata: { family: 'Literata', native: true },
  spectral: { family: GI, native: false },
  'source-serif': { family: GI, native: false },
  schibsted: { family: 'SchibstedGrotesk_500Medium', native: true },
  spline: { family: 'JetBrainsMono_400Regular', native: true },
};

const UI_FONT_FAMILIES: Record<string, { base: string; native: boolean }> = {
  schibsted: { base: 'SchibstedGrotesk', native: true },
  literata: { base: 'Literata', native: true },
  spline: { base: 'JetBrainsMono', native: true },
};

const FONT_SUFFIX: Record<Weight, string> = {
  regular: '_400Regular',
  medium: '_500Medium',
  semiBold: '_600SemiBold',
  bold: '_700Bold',
};

function readingFamily(fontId: string, weight: Weight): string {
  const reading = READING_FONTS[fontId as FontId] ?? READING_FONTS.literata;
  if (reading.native && fontId === 'literata') {
    return `${reading.family}${FONT_SUFFIX[weight]}`;
  }
  return reading.family;
}

function uiFamily(uiFontId: string, weight: Weight): string {
  const ui = UI_FONT_FAMILIES[uiFontId] ?? UI_FONT_FAMILIES.schibsted;
  return `${ui.base}${FONT_SUFFIX[weight]}`;
}

/**
 * Resolves a reading face + interface face into the role map. On web all
 * roles fall through to CSS variables so `global.css` can own the stack.
 */
export function fontRoles(fontId: string, uiFontId: string): FontFamilies {
  if (Platform.OS === 'web') return SYSTEM_FONTS;
  return {
    sans: uiFamily(uiFontId, 'regular'),
    sansMedium: uiFamily(uiFontId, 'medium'),
    sansSemiBold: uiFamily(uiFontId, 'semiBold'),
    sansBold: uiFamily(uiFontId, 'bold'),
    serif: readingFamily(fontId, 'regular'),
    serifMedium: readingFamily(fontId, 'medium'),
    serifSemiBold: readingFamily(fontId, 'semiBold'),
    serifBold: readingFamily(fontId, 'bold'),
    mono: 'JetBrainsMono_400Regular',
    monoMedium: 'JetBrainsMono_500Medium',
    monoBold: 'JetBrainsMono_700Bold',
    hand: 'Literata_400Regular_Italic',
  };
}

export function fontsFor(fontId: FontId): FontFamilies {
  return fontRoles(fontId, 'schibsted');
}

export interface MoodColors {
  solid: string;
  background: string;
  border: string;
}

export interface AppTheme extends ThemeTokens {
  /** Legacy aliases kept so existing screens keep reading the same keys. */
  text: string;
  backgroundElement: string;
  backgroundSelected: string;
  textSecondary: string;
  tint: string;
  /** Meridian extensions not carried by the shared token object. */
  /** Accent at 10% (web `--accent-soft`); fills for quiet selection states. */
  accentSoft: string;
  /** Aurora cyan — measurement only (web `--data`). */
  data: string;
  success: string;
  warning: string;
  /** Meridian hairline (web `--meridian`) and its ticks (web `--tick`). */
  meridian: string;
  tick: string;
  /** The observation grid field (web `--grid`). */
  grid: string;
  mood: Record<1 | 2 | 3 | 4 | 5, MoodColors>;
  fonts: FontFamilies;
  /** Root font scale (web `--ui-scale`), 0.8–1.2. */
  scale: number;
}

interface ExtendedTokens {
  accentSoft: string;
  data: string;
  success: string;
  warning: string;
  meridian: string;
  tick: string;
  grid: string;
}

const EXTENDED_DARK: ExtendedTokens = {
  accentSoft: 'rgba(240, 198, 110, 0.13)',
  data: '#7fc8d9',
  success: '#7fd6a0',
  warning: '#edc069',
  meridian: '#3b3f55',
  tick: '#51566e',
  grid: 'rgba(64, 70, 96, 0.5)',
};

const EXTENDED_LIGHT: ExtendedTokens = {
  accentSoft: 'rgba(154, 107, 18, 0.1)',
  data: '#227a95',
  success: '#237a56',
  warning: '#9a6b12',
  meridian: '#c7cad7',
  tick: '#a4a9b8',
  grid: 'rgba(220, 224, 233, 0.55)',
};

function hexToRgba(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function buildAppTheme(
  tokens: ThemeTokens,
  fontId: FontId,
  scale = 1,
  uiFontId: UiFontId = 'schibsted',
): AppTheme {
  const extended = tokens.mode === 'dark' ? EXTENDED_DARK : EXTENDED_LIGHT;
  return {
    ...tokens,
    text: tokens.foreground,
    backgroundElement: tokens.muted,
    backgroundSelected: tokens.secondary,
    textSecondary: tokens.mutedForeground,
    tint: tokens.accent,
    accentSoft: hexToRgba(tokens.accent, tokens.mode === 'dark' ? 0.13 : 0.1),
    data: extended.data,
    success: extended.success,
    warning: extended.warning,
    meridian: extended.meridian,
    tick: extended.tick,
    grid: extended.grid,
    fonts: fontRoles(fontId, uiFontId),
    scale,
  };
}

/** Static fallbacks for code outside the provider (e.g. navigation theme). */
export const Colors = {
  light: buildAppTheme(
    resolveAppearanceTheme('midnight', 'gold', 'light'),
    'literata',
  ),
  dark: buildAppTheme(
    resolveAppearanceTheme('midnight', 'gold', 'dark'),
    'literata',
  ),
} as const;

export type ThemeColor =
  | 'text'
  | 'background'
  | 'backgroundElement'
  | 'backgroundSelected'
  | 'textSecondary';

export const Fonts = SCHIBSTED;

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

/** Meridian radii: controls, plates, sheets. Pills only for chips. */
export const Radii = {
  xs: 4,
  sm: 6,
  md: 6,
  lg: 10,
  xl: 14,
  pill: 999,
} as const;

/** Minimum comfortable touch target (HIG 44pt / Material 48dp). */
export const MinTouchTarget = 44;

export const TypeScale = {
  display: 48,
  title: 32,
  heading: 24,
  body: 16,
  small: 14,
  caption: 12,
  micro: 10,
} as const;

export const Motion = {
  duration: { instant: 90, fast: 140, standard: 200, slow: 280 },
  /** cubic-bezier(0.22, 1, 0.36, 1) */
  easing: 'cubic-bezier(0.22,1,0.36,1)',
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;

export type { AccentId, FontId, PaletteId, ThemeMode, UiFontId };
