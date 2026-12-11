import { describe, expect, it } from "vitest";

import { PALETTES } from "./catalog";
import {
  readableInk,
  relativeLuminance,
  resolveStoredPalette,
  themeMetaContents,
} from "./theme-color";

describe("theme meta colours", () => {
  it("keeps the OS-swapped pair while the theme follows the system", () => {
    const lunar = PALETTES.find((p) => p.id === "lunar")!;
    expect(themeMetaContents("lunar", "light", true)).toEqual({
      light: lunar.metaLight,
      dark: lunar.metaDark,
    });
    expect(themeMetaContents("lunar", "dark", true)).toEqual({
      light: lunar.metaLight,
      dark: lunar.metaDark,
    });
  });

  it("forces both media metas to the explicit colour", () => {
    const ember = PALETTES.find((p) => p.id === "ember")!;
    expect(themeMetaContents("ember", "dark", false)).toEqual({
      light: ember.metaDark,
      dark: ember.metaDark,
    });
    expect(themeMetaContents("ember", "light", false)).toEqual({
      light: ember.metaLight,
      dark: ember.metaLight,
    });
  });

  it("falls back to the house sky for an unknown id", () => {
    const midnight = PALETTES.find((p) => p.id === "midnight")!;
    expect(themeMetaContents("manila" as never, "light", false)).toEqual({
      light: midnight.metaLight,
      dark: midnight.metaLight,
    });
  });
});

describe("preview ink", () => {
  it("measures relative luminance", () => {
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
    expect(relativeLuminance("#000000")).toBe(0);
  });

  it("picks dark ink on light skies and light ink on dark skies", () => {
    for (const palette of PALETTES) {
      expect(readableInk(palette.swatchLight)).toBe("#1b1e2d");
      expect(readableInk(palette.swatchDark)).toBe("#f0eee6");
    }
  });
});

describe("stored palette", () => {
  it("accepts a known id", () => {
    expect(resolveStoredPalette(() => "dusk")).toBe("dusk");
  });

  it("falls back to midnight for junk", () => {
    expect(resolveStoredPalette(() => "chartreuse")).toBe("midnight");
    expect(resolveStoredPalette(() => null)).toBe("midnight");
  });
});
