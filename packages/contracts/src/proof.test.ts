import { describe, expect, it } from "vitest";

import { masterKeyProofSchema } from "./proof";

describe("masterKeyProofSchema", () => {
  it("accepts a 64-character hex proof", () => {
    expect(masterKeyProofSchema.safeParse("a".repeat(64)).success).toBe(true);
    expect(masterKeyProofSchema.safeParse("A0".repeat(32)).success).toBe(true);
  });

  it("rejects wrong length and non-hex values", () => {
    expect(masterKeyProofSchema.safeParse("a".repeat(63)).success).toBe(false);
    expect(masterKeyProofSchema.safeParse("a".repeat(65)).success).toBe(false);
    expect(masterKeyProofSchema.safeParse("z".repeat(64)).success).toBe(false);
    expect(masterKeyProofSchema.safeParse("").success).toBe(false);
  });
});
