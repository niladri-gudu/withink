import { describe, expect, it } from "vitest";
import {
  ACCENTS,
  FONTS,
  PALETTES,
  UI_FONTS,
  isAccentUnlocked,
  isFontUnlocked,
  isPaletteId,
  isPaletteUnlocked,
  isUiFontId,
  isUiFontUnlocked,
  oklch,
  resolveAppearanceTheme,
  type AccentId,
  type PaletteId,
} from "@withink/tokens/native";

const PALETTE_IDS = PALETTES.map((palette) => palette.id) as PaletteId[];
const ACCENT_IDS = ACCENTS.map((accent) => accent.id) as AccentId[];

describe("shared appearance tokens", () => {
  it("converts OKLCH endpoints to pure black and white", () => {
    expect(oklch("oklch(1 0 0)")).toBe("#ffffff");
    expect(oklch("oklch(0 0 0)")).toBe("#000000");
  });

  it("keeps alpha in the rgba form", () => {
    expect(oklch("oklch(0 0 0 / 0.5)")).toBe("rgba(0, 0, 0, 0.5)");
  });

  it("resolves every palette and accent pair to concrete colours", () => {
    for (const palette of PALETTE_IDS) {
      for (const accent of ACCENT_IDS) {
        for (const mode of ["light", "dark"] as const) {
          const tokens = resolveAppearanceTheme(palette, accent, mode);
          for (const value of [
            tokens.background,
            tokens.foreground,
            tokens.card,
            tokens.muted,
            tokens.accent,
            tokens.border,
            tokens.destructive,
          ]) {
            expect(value).toMatch(/^#[0-9a-f]{6}$/i);
          }
          for (const level of [1, 2, 3, 4, 5] as const) {
            expect(tokens.mood[level].solid).toMatch(/^#[0-9a-f]{6}$/i);
            expect(tokens.mood[level].background).toMatch(/^rgba\(/);
            expect(tokens.mood[level].border).toMatch(/^rgba\(/);
          }
        }
      }
    }
  });

  it("only changes the accent trio when the accent variant changes", () => {
    const gold = resolveAppearanceTheme("midnight", "gold", "light");
    const azure = resolveAppearanceTheme("midnight", "azure", "light");
    expect(azure.background).toBe(gold.background);
    expect(azure.foreground).toBe(gold.foreground);
    expect(azure.mood[3].solid).toBe(gold.mood[3].solid);
    expect(azure.accent).not.toBe(gold.accent);
    expect(azure.ring).toBe(azure.accent);
  });

  it("derives the custom accent from the hue", () => {
    const warm = resolveAppearanceTheme("midnight", "custom", "light", 78);
    const cool = resolveAppearanceTheme("midnight", "custom", "light", 240);
    expect(warm.accent).toBe(resolveAppearanceTheme("midnight", "gold", "light").accent);
    expect(cool.accent).not.toBe(warm.accent);
    expect(resolveAppearanceTheme("midnight", "custom", "light").accent).toBe(
      warm.accent,
    );
  });

  it("keeps the light and dark worlds distinct", () => {
    const light = resolveAppearanceTheme("midnight", "gold", "light");
    const dark = resolveAppearanceTheme("midnight", "gold", "dark");
    expect(light.background).not.toBe(dark.background);
    expect(light.foreground).not.toBe(dark.foreground);
  });

  it("gates the catalogue by plan", () => {
    expect(isPaletteUnlocked("midnight", "free")).toBe(true);
    expect(isPaletteUnlocked("aurora", "free")).toBe(false);
    expect(isPaletteUnlocked("aurora", "plus")).toBe(true);
    expect(isPaletteUnlocked("dusk", "plus")).toBe(false);
    expect(isPaletteUnlocked("dusk", "pro")).toBe(true);
    expect(isFontUnlocked("literata", "free")).toBe(true);
    expect(isFontUnlocked("spectral", "plus")).toBe(false);
    expect(isFontUnlocked("spectral", "pro")).toBe(true);
    expect(isUiFontUnlocked("schibsted", "free")).toBe(true);
    expect(isUiFontUnlocked("literata", "plus")).toBe(false);
    expect(isAccentUnlocked("gold", "free")).toBe(true);
    expect(isAccentUnlocked("violet", "plus")).toBe(false);
    expect(isAccentUnlocked("violet", "pro")).toBe(true);
    for (const font of FONTS) {
      expect(isFontUnlocked(font.id, "pro")).toBe(true);
    }
    for (const font of UI_FONTS) {
      expect(isUiFontUnlocked(font.id, "pro")).toBe(true);
    }
  });

  it("rejects unknown ids", () => {
    expect(isPaletteId("midnight")).toBe(true);
    expect(isPaletteId("desk")).toBe(false);
    expect(isUiFontId("schibsted")).toBe(true);
    expect(isUiFontId("papyrus")).toBe(false);
  });
});
