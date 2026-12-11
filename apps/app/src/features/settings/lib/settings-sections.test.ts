import { describe, expect, it } from "vitest";

import { normalizeSettingsHash, SETTINGS_SECTIONS } from "./settings-sections";

describe("settings section registry", () => {
  it("uses unique ids", () => {
    const ids = SETTINGS_SECTIONS.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("normalizeSettingsHash", () => {
  it("accepts known ids with or without the hash", () => {
    expect(normalizeSettingsHash("#billing")).toBe("billing");
    expect(normalizeSettingsHash("appearance")).toBe("appearance");
  });

  it("keeps legacy paywall and export links working", () => {
    expect(normalizeSettingsHash("#settings-plan")).toBe("billing");
    expect(normalizeSettingsHash("#data-export")).toBe("data");
  });

  it("rejects unknown or empty hashes", () => {
    expect(normalizeSettingsHash("")).toBeNull();
    expect(normalizeSettingsHash("#")).toBeNull();
    expect(normalizeSettingsHash("#not-a-section")).toBeNull();
  });
});
