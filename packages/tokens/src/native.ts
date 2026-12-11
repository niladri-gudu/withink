/**
 * The canonical appearance catalog and native token source.
 *
 * `theme.css` remains the web's ground truth for CSS. This module carries the
 * same values and ids so the Expo client can render the identical skies,
 * accents and typography without a CSS engine. The web catalog re-exports
 * these ids/plans, so a new sky is added once.
 *
 * RN does not understand `oklch()`, so `resolveAppearanceTheme` converts the
 * shared OKLCH triples to sRGB at hand-off time.
 */

export type ThemeMode = "light" | "dark";

export type ResolvedPlan = "free" | "plus" | "pro";

/** Minimum plan that may SELECT the item (existing selections grandfather). */
export type AppearanceTier = ResolvedPlan;

export type PaletteId = "midnight" | "aurora" | "ember" | "lunar" | "dusk";
export type FontId =
  | "literata"
  | "spectral"
  | "source-serif"
  | "schibsted"
  | "spline";
export type UiFontId = "schibsted" | "literata" | "spline";
export type AccentId =
  | "gold"
  | "azure"
  | "sage"
  | "ember"
  | "rose"
  | "violet"
  | "custom";

const PLAN_RANK: Record<ResolvedPlan, number> = { free: 0, plus: 1, pro: 2 };

export function isTierUnlocked(
  minPlan: AppearanceTier,
  plan: ResolvedPlan,
): boolean {
  return PLAN_RANK[plan] >= PLAN_RANK[minPlan];
}

export interface PaletteOption {
  id: PaletteId;
  name: string;
  desc: string;
  minPlan: AppearanceTier;
  /** Hex previews for the picker card (documented swatch exception). */
  swatchLight: string;
  swatchDark: string;
  accentLight: string;
  accentDark: string;
  /** Background hexes for the web `theme-color` metas. */
  metaLight: string;
  metaDark: string;
}

export interface FontOption {
  id: FontId;
  name: string;
  desc: string;
  minPlan: AppearanceTier;
}

/** An interface face: a narrower id set than the journal faces. */
export interface UiFontOption {
  id: UiFontId;
  name: string;
  desc: string;
  minPlan: AppearanceTier;
}

export interface AccentOption {
  id: AccentId;
  name: string;
  desc: string;
  minPlan: AppearanceTier;
  swatchLight: string;
  swatchDark: string;
}

export const PALETTES: readonly PaletteOption[] = [
  {
    id: "midnight",
    name: "Midnight",
    desc: "Indigo night, porcelain day — the house sky",
    minPlan: "free",
    swatchLight: "#F6F8FA",
    swatchDark: "#0E1120",
    accentLight: "#9A6B12",
    accentDark: "#F0C66E",
    metaLight: "#F6F8FA",
    metaDark: "#0E1120",
  },
  {
    id: "aurora",
    name: "Aurora",
    desc: "Deep teal night under a green glow",
    minPlan: "plus",
    swatchLight: "#F2F7F4",
    swatchDark: "#0B1A1B",
    accentLight: "#2F6B55",
    accentDark: "#86E8BE",
    metaLight: "#F2F7F4",
    metaDark: "#0B1A1B",
  },
  {
    id: "ember",
    name: "Ember",
    desc: "Warm charcoal lit by lamplight",
    minPlan: "plus",
    swatchLight: "#F8F5F0",
    swatchDark: "#1A1410",
    accentLight: "#8A4A1F",
    accentDark: "#F5B65C",
    metaLight: "#F8F5F0",
    metaDark: "#1A1410",
  },
  {
    id: "lunar",
    name: "Lunar",
    desc: "Graphite and pale blue, no colour noise",
    minPlan: "plus",
    swatchLight: "#F5F6F8",
    swatchDark: "#16181C",
    accentLight: "#3F5F8A",
    accentDark: "#B8CFEA",
    metaLight: "#F5F6F8",
    metaDark: "#16181C",
  },
  {
    id: "dusk",
    name: "Dusk",
    desc: "Plum and rose, for the last hour",
    minPlan: "pro",
    swatchLight: "#F8F3F5",
    swatchDark: "#1B1219",
    accentLight: "#93405C",
    accentDark: "#F0A8C8",
    metaLight: "#F8F3F5",
    metaDark: "#1B1219",
  },
] as const;

export const FONTS: readonly FontOption[] = [
  {
    id: "literata",
    name: "Literata",
    desc: "The house reading serif — warm, sturdy, made for screens",
    minPlan: "free",
  },
  {
    id: "spectral",
    name: "Spectral",
    desc: "A literary serif with a little more bite",
    minPlan: "pro",
  },
  {
    id: "source-serif",
    name: "Source Serif",
    desc: "Clean, even, quietly contemporary",
    minPlan: "pro",
  },
  {
    id: "schibsted",
    name: "Schibsted",
    desc: "The interface grotesque, used for writing",
    minPlan: "pro",
  },
  {
    id: "spline",
    name: "Spline",
    desc: "A monospaced hand for the meticulous",
    minPlan: "pro",
  },
] as const;

export const UI_FONTS: readonly UiFontOption[] = [
  {
    id: "schibsted",
    name: "Schibsted",
    desc: "The house interface voice",
    minPlan: "free",
  },
  {
    id: "literata",
    name: "Literata",
    desc: "A serif interface for readers",
    minPlan: "pro",
  },
  {
    id: "spline",
    name: "Spline",
    desc: "A measured, monospaced interface",
    minPlan: "pro",
  },
] as const;

export const ACCENTS: readonly AccentOption[] = [
  {
    id: "gold",
    name: "Star Gold",
    desc: "The house accent — lamplight on indigo",
    minPlan: "free",
    swatchLight: "#9A6B12",
    swatchDark: "#F0C66E",
  },
  {
    id: "azure",
    name: "Azure",
    desc: "Cold sky, clear signal",
    minPlan: "pro",
    swatchLight: "#35608C",
    swatchDark: "#A8C8F0",
  },
  {
    id: "sage",
    name: "Sage",
    desc: "Aurora green at low tide",
    minPlan: "pro",
    swatchLight: "#2F6B55",
    swatchDark: "#9AD9B6",
  },
  {
    id: "ember",
    name: "Ember",
    desc: "A warm signal in the dark",
    minPlan: "pro",
    swatchLight: "#A34426",
    swatchDark: "#F09A72",
  },
  {
    id: "rose",
    name: "Rose",
    desc: "Dusk light on the page",
    minPlan: "pro",
    swatchLight: "#93405C",
    swatchDark: "#F0A8C8",
  },
  {
    id: "violet",
    name: "Violet",
    desc: "Deep sky, late hour",
    minPlan: "pro",
    swatchLight: "#5C4A9A",
    swatchDark: "#C4B8F0",
  },
  {
    id: "custom",
    name: "Custom hue",
    desc: "Pick your own accent hue",
    minPlan: "pro",
    swatchLight: "#8A7A5A",
    swatchDark: "#D8C8A8",
  },
] as const;

/** Persistence keys (localStorage on web, SecureStore on native). */
export const APPEARANCE_KEYS = {
  palette: "withink-palette",
  font: "withink-font",
  uiFont: "withink-ui-font",
  accent: "withink-accent",
  accentHue: "withink-accent-hue",
  scale: "withink-ui-scale",
  journalSize: "withink-journal-size",
  leading: "withink-journal-leading",
  width: "withink-reading-width",
  density: "withink-density",
  reduceMotion: "withink-reduce-motion",
} as const;

export function isPaletteId(value: string): value is PaletteId {
  return PALETTES.some((palette) => palette.id === value);
}

export function isFontId(value: string): value is FontId {
  return FONTS.some((font) => font.id === value);
}

export function isUiFontId(value: string): value is UiFontId {
  return UI_FONTS.some((font) => font.id === value);
}

export function isAccentId(value: string): value is AccentId {
  return ACCENTS.some((accent) => accent.id === value);
}

export function getPalette(id: string): PaletteOption | undefined {
  return PALETTES.find((palette) => palette.id === id);
}

export function getFont(id: string): FontOption | undefined {
  return FONTS.find((font) => font.id === id);
}

export function getUiFont(id: string): UiFontOption | undefined {
  return UI_FONTS.find((font) => font.id === id);
}

export function getAccent(id: string): AccentOption | undefined {
  return ACCENTS.find((accent) => accent.id === id);
}

export function isPaletteUnlocked(id: string, plan: ResolvedPlan): boolean {
  const palette = getPalette(id);
  return palette ? isTierUnlocked(palette.minPlan, plan) : false;
}

export function isFontUnlocked(id: string, plan: ResolvedPlan): boolean {
  const font = getFont(id);
  return font ? isTierUnlocked(font.minPlan, plan) : false;
}

export function isUiFontUnlocked(id: string, plan: ResolvedPlan): boolean {
  const font = getUiFont(id);
  return font ? isTierUnlocked(font.minPlan, plan) : false;
}

export function isAccentUnlocked(id: string, plan: ResolvedPlan): boolean {
  const accent = getAccent(id);
  return accent ? isTierUnlocked(accent.minPlan, plan) : false;
}

/* ─── OKLCH → sRGB ─────────────────────────────────────────────────────── */

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function gammaEncode(value: number): number {
  const x = clamp01(value);
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

/** Converts an OKLCH triple to 0–255 sRGB channels. */
export function oklchToRgb(
  l: number,
  c: number,
  h: number,
): [number, number, number] {
  const radians = (h * Math.PI) / 180;
  const a = c * Math.cos(radians);
  const b = c * Math.sin(radians);

  const lPrime = l + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = l - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = l - 0.0894841775 * a - 1.291485548 * b;

  const l3 = lPrime * lPrime * lPrime;
  const m3 = mPrime * mPrime * mPrime;
  const s3 = sPrime * sPrime * sPrime;

  const r = 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  const g = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  const blue = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3;

  return [
    Math.round(gammaEncode(r) * 255),
    Math.round(gammaEncode(g) * 255),
    Math.round(gammaEncode(blue) * 255),
  ];
}

/** `oklch(l c h)` or `oklch(l c h / alpha)` → `#rrggbb` / `rgba(r, g, b, a)`. */
export function oklch(value: string): string {
  const match = value.match(
    /oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+))?\s*\)/,
  );
  if (!match) {
    throw new Error(`Unsupported colour: ${value}`);
  }
  const [, l, c, h, alpha] = match;
  const [r, g, b] = oklchToRgb(Number(l), Number(c), Number(h));
  if (alpha === undefined) {
    return `#${[r, g, b]
      .map((channel) => channel.toString(16).padStart(2, "0"))
      .join("")}`;
  }
  return `rgba(${r}, ${g}, ${b}, ${Number(alpha)})`;
}

/* ─── Token values (mirrors theme.css) ─────────────────────────────────── */

interface RawTokens {
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  destructive: string;
  destructiveForeground: string;
  border: string;
  input: string;
  ring: string;
}

const MOOD_LIGHT = {
  solid: [
    "oklch(0.5 0.15 27)",
    "oklch(0.49 0.08 250)",
    "oklch(0.5 0.02 260)",
    "oklch(0.47 0.1 155)",
    "oklch(0.55 0.13 80)",
  ],
  background: [
    "oklch(0.5 0.15 27 / 0.1)",
    "oklch(0.49 0.08 250 / 0.1)",
    "oklch(0.5 0.02 260 / 0.09)",
    "oklch(0.47 0.1 155 / 0.1)",
    "oklch(0.55 0.13 80 / 0.12)",
  ],
  border: [
    "oklch(0.5 0.15 27 / 0.22)",
    "oklch(0.49 0.08 250 / 0.22)",
    "oklch(0.5 0.02 260 / 0.2)",
    "oklch(0.47 0.1 155 / 0.22)",
    "oklch(0.55 0.13 80 / 0.26)",
  ],
};

const MOOD_DARK = {
  solid: [
    "oklch(0.7 0.14 28)",
    "oklch(0.72 0.09 250)",
    "oklch(0.7 0.02 260)",
    "oklch(0.76 0.1 155)",
    "oklch(0.84 0.13 84)",
  ],
  background: [
    "oklch(0.7 0.14 28 / 0.14)",
    "oklch(0.72 0.09 250 / 0.14)",
    "oklch(0.7 0.02 260 / 0.12)",
    "oklch(0.76 0.1 155 / 0.14)",
    "oklch(0.84 0.13 84 / 0.16)",
  ],
  border: [
    "oklch(0.7 0.14 28 / 0.28)",
    "oklch(0.72 0.09 250 / 0.28)",
    "oklch(0.7 0.02 260 / 0.24)",
    "oklch(0.76 0.1 155 / 0.28)",
    "oklch(0.84 0.13 84 / 0.32)",
  ],
};

const MIDNIGHT_LIGHT: RawTokens = {
  background: "oklch(0.972 0.006 250)",
  foreground: "oklch(0.215 0.031 268)",
  card: "oklch(0.995 0.002 250)",
  cardForeground: "oklch(0.215 0.031 268)",
  primary: "oklch(0.215 0.031 268)",
  primaryForeground: "oklch(0.985 0.004 250)",
  secondary: "oklch(0.944 0.006 250)",
  secondaryForeground: "oklch(0.215 0.031 268)",
  muted: "oklch(0.944 0.006 250)",
  mutedForeground: "oklch(0.455 0.022 260)",
  accent: "oklch(0.46 0.1 78)",
  accentForeground: "oklch(0.995 0.002 250)",
  destructive: "oklch(0.52 0.16 27)",
  destructiveForeground: "oklch(0.995 0.002 250)",
  border: "oklch(0.895 0.008 255)",
  input: "oklch(0.885 0.008 255)",
  ring: "oklch(0.46 0.1 78)",
};

const MIDNIGHT_DARK: RawTokens = {
  background: "oklch(0.155 0.028 268)",
  foreground: "oklch(0.945 0.012 88)",
  card: "oklch(0.198 0.028 268)",
  cardForeground: "oklch(0.945 0.012 88)",
  primary: "oklch(0.945 0.012 88)",
  primaryForeground: "oklch(0.155 0.028 268)",
  secondary: "oklch(0.238 0.026 268)",
  secondaryForeground: "oklch(0.945 0.012 88)",
  muted: "oklch(0.238 0.026 268)",
  mutedForeground: "oklch(0.7 0.02 258)",
  accent: "oklch(0.835 0.115 84)",
  accentForeground: "oklch(0.155 0.028 268)",
  destructive: "oklch(0.68 0.15 28)",
  destructiveForeground: "oklch(0.155 0.028 268)",
  border: "oklch(0.305 0.024 268)",
  input: "oklch(0.315 0.024 268)",
  ring: "oklch(0.835 0.115 84)",
};

const AURORA_LIGHT: RawTokens = {
  ...MIDNIGHT_LIGHT,
  background: "oklch(0.972 0.008 180)",
  foreground: "oklch(0.21 0.03 190)",
  card: "oklch(0.995 0.004 180)",
  cardForeground: "oklch(0.21 0.03 190)",
  primary: "oklch(0.21 0.03 190)",
  primaryForeground: "oklch(0.985 0.004 180)",
  secondary: "oklch(0.944 0.01 180)",
  secondaryForeground: "oklch(0.21 0.03 190)",
  muted: "oklch(0.944 0.01 180)",
  mutedForeground: "oklch(0.455 0.025 185)",
  accent: "oklch(0.45 0.09 165)",
  accentForeground: "oklch(0.995 0.004 180)",
  border: "oklch(0.895 0.012 180)",
  input: "oklch(0.885 0.012 180)",
  ring: "oklch(0.45 0.09 165)",
};

const AURORA_DARK: RawTokens = {
  ...MIDNIGHT_DARK,
  background: "oklch(0.15 0.03 190)",
  foreground: "oklch(0.94 0.015 160)",
  card: "oklch(0.195 0.03 190)",
  cardForeground: "oklch(0.94 0.015 160)",
  primary: "oklch(0.94 0.015 160)",
  primaryForeground: "oklch(0.15 0.03 190)",
  secondary: "oklch(0.235 0.028 190)",
  secondaryForeground: "oklch(0.94 0.015 160)",
  muted: "oklch(0.235 0.028 190)",
  mutedForeground: "oklch(0.7 0.022 175)",
  accent: "oklch(0.84 0.12 165)",
  accentForeground: "oklch(0.15 0.03 190)",
  border: "oklch(0.3 0.026 190)",
  input: "oklch(0.31 0.026 190)",
  ring: "oklch(0.84 0.12 165)",
};

const EMBER_LIGHT: RawTokens = {
  ...MIDNIGHT_LIGHT,
  background: "oklch(0.974 0.007 72)",
  foreground: "oklch(0.225 0.028 50)",
  card: "oklch(0.995 0.003 72)",
  cardForeground: "oklch(0.225 0.028 50)",
  primary: "oklch(0.225 0.028 50)",
  primaryForeground: "oklch(0.985 0.004 72)",
  secondary: "oklch(0.946 0.009 72)",
  secondaryForeground: "oklch(0.225 0.028 50)",
  muted: "oklch(0.946 0.009 72)",
  mutedForeground: "oklch(0.465 0.022 55)",
  accent: "oklch(0.47 0.12 55)",
  accentForeground: "oklch(0.995 0.003 72)",
  border: "oklch(0.897 0.01 72)",
  input: "oklch(0.887 0.01 72)",
  ring: "oklch(0.47 0.12 55)",
};

const EMBER_DARK: RawTokens = {
  ...MIDNIGHT_DARK,
  background: "oklch(0.16 0.018 45)",
  foreground: "oklch(0.945 0.012 85)",
  card: "oklch(0.205 0.02 45)",
  cardForeground: "oklch(0.945 0.012 85)",
  primary: "oklch(0.945 0.012 85)",
  primaryForeground: "oklch(0.16 0.018 45)",
  secondary: "oklch(0.242 0.02 45)",
  secondaryForeground: "oklch(0.945 0.012 85)",
  muted: "oklch(0.242 0.02 45)",
  mutedForeground: "oklch(0.7 0.018 70)",
  accent: "oklch(0.82 0.13 70)",
  accentForeground: "oklch(0.16 0.018 45)",
  border: "oklch(0.305 0.018 45)",
  input: "oklch(0.315 0.018 45)",
  ring: "oklch(0.82 0.13 70)",
};

const LUNAR_LIGHT: RawTokens = {
  ...MIDNIGHT_LIGHT,
  background: "oklch(0.974 0.004 240)",
  foreground: "oklch(0.22 0.015 250)",
  card: "oklch(0.996 0.002 240)",
  cardForeground: "oklch(0.22 0.015 250)",
  primary: "oklch(0.22 0.015 250)",
  primaryForeground: "oklch(0.986 0.003 240)",
  secondary: "oklch(0.944 0.005 240)",
  secondaryForeground: "oklch(0.22 0.015 250)",
  muted: "oklch(0.944 0.005 240)",
  mutedForeground: "oklch(0.46 0.015 248)",
  accent: "oklch(0.45 0.08 250)",
  accentForeground: "oklch(0.996 0.002 240)",
  border: "oklch(0.895 0.006 245)",
  input: "oklch(0.885 0.006 245)",
  ring: "oklch(0.45 0.08 250)",
};

const LUNAR_DARK: RawTokens = {
  ...MIDNIGHT_DARK,
  background: "oklch(0.168 0.01 250)",
  foreground: "oklch(0.94 0.006 240)",
  card: "oklch(0.21 0.012 250)",
  cardForeground: "oklch(0.94 0.006 240)",
  primary: "oklch(0.94 0.006 240)",
  primaryForeground: "oklch(0.168 0.01 250)",
  secondary: "oklch(0.248 0.012 250)",
  secondaryForeground: "oklch(0.94 0.006 240)",
  muted: "oklch(0.248 0.012 250)",
  mutedForeground: "oklch(0.7 0.01 245)",
  accent: "oklch(0.8 0.08 245)",
  accentForeground: "oklch(0.168 0.01 250)",
  border: "oklch(0.31 0.012 250)",
  input: "oklch(0.32 0.012 250)",
  ring: "oklch(0.8 0.08 245)",
};

const DUSK_LIGHT: RawTokens = {
  ...MIDNIGHT_LIGHT,
  background: "oklch(0.974 0.007 330)",
  foreground: "oklch(0.23 0.03 330)",
  card: "oklch(0.996 0.003 330)",
  cardForeground: "oklch(0.23 0.03 330)",
  primary: "oklch(0.23 0.03 330)",
  primaryForeground: "oklch(0.986 0.003 330)",
  secondary: "oklch(0.946 0.009 330)",
  secondaryForeground: "oklch(0.23 0.03 330)",
  muted: "oklch(0.946 0.009 330)",
  mutedForeground: "oklch(0.465 0.025 330)",
  accent: "oklch(0.47 0.11 345)",
  accentForeground: "oklch(0.996 0.003 330)",
  border: "oklch(0.897 0.01 330)",
  input: "oklch(0.887 0.01 330)",
  ring: "oklch(0.47 0.11 345)",
};

const DUSK_DARK: RawTokens = {
  ...MIDNIGHT_DARK,
  background: "oklch(0.16 0.025 320)",
  foreground: "oklch(0.945 0.012 330)",
  card: "oklch(0.205 0.025 320)",
  cardForeground: "oklch(0.945 0.012 330)",
  primary: "oklch(0.945 0.012 330)",
  primaryForeground: "oklch(0.16 0.025 320)",
  secondary: "oklch(0.242 0.024 320)",
  secondaryForeground: "oklch(0.945 0.012 330)",
  muted: "oklch(0.242 0.024 320)",
  mutedForeground: "oklch(0.7 0.02 325)",
  accent: "oklch(0.8 0.1 350)",
  accentForeground: "oklch(0.16 0.025 320)",
  border: "oklch(0.305 0.024 320)",
  input: "oklch(0.315 0.024 320)",
  ring: "oklch(0.8 0.1 350)",
};

const RAW_PALETTES: Record<PaletteId, Record<ThemeMode, RawTokens>> = {
  midnight: { light: MIDNIGHT_LIGHT, dark: MIDNIGHT_DARK },
  aurora: { light: AURORA_LIGHT, dark: AURORA_DARK },
  ember: { light: EMBER_LIGHT, dark: EMBER_DARK },
  lunar: { light: LUNAR_LIGHT, dark: LUNAR_DARK },
  dusk: { light: DUSK_LIGHT, dark: DUSK_DARK },
};

/** Accent overrides mirror `[data-accent]`; only accent + ring change. */
const RAW_ACCENTS: Record<
  Exclude<AccentId, "custom">,
  Record<ThemeMode, string>
> = {
  gold: { light: "oklch(0.46 0.1 78)", dark: "oklch(0.835 0.115 84)" },
  azure: { light: "oklch(0.45 0.1 235)", dark: "oklch(0.8 0.1 235)" },
  sage: { light: "oklch(0.45 0.09 160)", dark: "oklch(0.82 0.1 160)" },
  ember: { light: "oklch(0.5 0.15 32)", dark: "oklch(0.78 0.14 35)" },
  rose: { light: "oklch(0.49 0.12 350)", dark: "oklch(0.82 0.1 350)" },
  violet: { light: "oklch(0.46 0.11 295)", dark: "oklch(0.8 0.1 295)" },
};

export interface MoodTokens {
  solid: string;
  background: string;
  border: string;
}

export interface ThemeTokens {
  mode: ThemeMode;
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  destructive: string;
  destructiveForeground: string;
  border: string;
  input: string;
  ring: string;
  mood: Record<1 | 2 | 3 | 4 | 5, MoodTokens>;
}

/** Resolves a sky + accent pair into concrete RN colours. */
export function resolveAppearanceTheme(
  paletteId: PaletteId,
  accentId: AccentId,
  mode: ThemeMode,
  accentHue = 78,
): ThemeTokens {
  const raw = RAW_PALETTES[paletteId][mode];
  const accent =
    accentId === "custom"
      ? oklch(
          mode === "dark"
            ? `oklch(0.835 0.115 ${accentHue})`
            : `oklch(0.46 0.1 ${accentHue})`,
        )
      : oklch(RAW_ACCENTS[accentId][mode]);
  const moods = [1, 2, 3, 4, 5] as const;
  const rawMood = mode === "dark" ? MOOD_DARK : MOOD_LIGHT;
  return {
    mode,
    background: oklch(raw.background),
    foreground: oklch(raw.foreground),
    card: oklch(raw.card),
    cardForeground: oklch(raw.cardForeground),
    primary: oklch(raw.primary),
    primaryForeground: oklch(raw.primaryForeground),
    secondary: oklch(raw.secondary),
    secondaryForeground: oklch(raw.secondaryForeground),
    muted: oklch(raw.muted),
    mutedForeground: oklch(raw.mutedForeground),
    accent,
    accentForeground: oklch(raw.accentForeground),
    destructive: oklch(raw.destructive),
    destructiveForeground: oklch(raw.destructiveForeground),
    border: oklch(raw.border),
    input: oklch(raw.input),
    ring: accent,
    mood: Object.fromEntries(
      moods.map((level, index) => [
        level,
        {
          solid: oklch(rawMood.solid[index]!),
          background: oklch(rawMood.background[index]!),
          border: oklch(rawMood.border[index]!),
        },
      ]),
    ) as ThemeTokens["mood"],
  };
}

/** The editor's six-colour theme, derived from the semantic tokens. */
export function editorThemeFromTokens(tokens: ThemeTokens) {
  return {
    text: tokens.foreground,
    background: tokens.background,
    muted: tokens.mutedForeground,
    accent: tokens.accent,
    border: tokens.border,
    codeBackground: tokens.muted,
  };
}
