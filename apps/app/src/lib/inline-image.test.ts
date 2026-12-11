import { describe, expect, it } from "vitest";

import {
  decideInlineImageFallback,
  MAX_ENCRYPTED_INLINE_IMAGE_BYTES,
  MAX_PLAIN_INLINE_IMAGE_BYTES,
  maxInlineImageBytes,
} from "./inline-image";

/**
 * CORE-09: an encrypted document is hex-ciphered after base64, so a fallback
 * embed must stay well under the server-action body limit. This policy is the
 * single decision point both editor upload paths use.
 */
describe("decideInlineImageFallback", () => {
  it("allows an encrypted fallback at the cap", () => {
    expect(
      decideInlineImageFallback({
        isClientEncrypted: true,
        bytes: MAX_ENCRYPTED_INLINE_IMAGE_BYTES,
      }),
    ).toEqual({
      allowed: true,
      maxBytes: MAX_ENCRYPTED_INLINE_IMAGE_BYTES,
    });
  });

  it("refuses an encrypted fallback above the cap", () => {
    expect(
      decideInlineImageFallback({
        isClientEncrypted: true,
        bytes: MAX_ENCRYPTED_INLINE_IMAGE_BYTES + 1,
      }),
    ).toEqual({
      allowed: false,
      maxBytes: MAX_ENCRYPTED_INLINE_IMAGE_BYTES,
      reason: "too_large",
    });
  });

  it("gives plaintext legacy accounts a larger but still bounded cap", () => {
    expect(maxInlineImageBytes(false)).toBe(MAX_PLAIN_INLINE_IMAGE_BYTES);
    expect(
      decideInlineImageFallback({
        isClientEncrypted: false,
        bytes: MAX_PLAIN_INLINE_IMAGE_BYTES,
      }).allowed,
    ).toBe(true);
    expect(
      decideInlineImageFallback({
        isClientEncrypted: false,
        bytes: MAX_PLAIN_INLINE_IMAGE_BYTES + 1,
      }).allowed,
    ).toBe(false);
  });

  it("refuses non-finite sizes rather than embedding an unknown payload", () => {
    expect(
      decideInlineImageFallback({
        isClientEncrypted: true,
        bytes: Number.NaN,
      }).allowed,
    ).toBe(false);
  });
});
