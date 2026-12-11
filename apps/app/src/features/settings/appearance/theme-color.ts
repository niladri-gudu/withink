import {
  APPEARANCE_KEYS,
  getPalette,
  isPaletteId,
  type PaletteId,
} from "./catalog";

/**
 * Browser `theme-color` is chosen from the active sky AND the user's explicit
 * light/dark choice — not only the OS preference. Before Batch 5 the metas
 * stayed media-gated to the OS, so a writer who picked Night on a light phone
 * still got a daylight browser chrome.
 *
 * The two `meta[name="theme-color"]` tags in `layout.tsx` keep their media
 * attributes so that, in System mode, the browser can swap them natively when
 * the OS changes. In explicit mode both metas carry the same colour, so the
 * browser's media query can no longer pick the wrong one.
 */
export interface ThemeMetaContents {
  light: string;
  dark: string;
}

export function themeMetaContents(
  palette: PaletteId,
  mode: "light" | "dark",
  system: boolean,
): ThemeMetaContents {
  const option = getPalette(palette) ?? getPalette("midnight");
  const light = option?.metaLight ?? "#F6F8FA";
  const dark = option?.metaDark ?? "#0E1120";

  if (system) return { light, dark };

  const active = mode === "dark" ? dark : light;
  return { light: active, dark: active };
}

/** Write the resolved sky colours onto every theme-color meta in `doc`. */
export function applyThemeColorMetas(
  palette: PaletteId,
  mode: "light" | "dark",
  system: boolean,
  doc: Document | undefined = typeof document === "undefined"
    ? undefined
    : document,
): void {
  if (!doc) return;
  const { light, dark } = themeMetaContents(palette, mode, system);
  for (const meta of doc.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]',
  )) {
    meta.setAttribute("content", meta.media.includes("dark") ? dark : light);
  }
}

/** Read the stored sky id, falling back to the house default. */
export function resolveStoredPalette(
  read: (key: string) => string | null,
): PaletteId {
  const stored = read(APPEARANCE_KEYS.palette);
  return stored && isPaletteId(stored) ? stored : "midnight";
}

function channelToLinear(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a `#RRGGBB` colour. */
export function relativeLuminance(hex: string): number {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return 0;
  const int = Number.parseInt(match[1] ?? "000000", 16);
  const r = channelToLinear((int >> 16) & 0xff);
  const g = channelToLinear((int >> 8) & 0xff);
  const b = channelToLinear(int & 0xff);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Pick the preview ink for a sky swatch from its own background instead of a
 * hardcoded pair. Dark ink on light skies, light ink on dark ones.
 */
export function readableInk(background: string): "#1b1e2d" | "#f0eee6" {
  return relativeLuminance(background) > 0.42 ? "#1b1e2d" : "#f0eee6";
}
