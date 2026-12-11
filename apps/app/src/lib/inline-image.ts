/**
 * Policy for the base64 image fallback used when a pre-signed upload fails.
 *
 * An encrypted journal encrypts the whole document as one server-action field:
 * base64 expands bytes by ~1.33× and the client's hex ciphertext expands that
 * by 2× again, so a 128 KiB source image becomes roughly 340 KiB of ciphertext
 * in `contentHtml` and another ~340 KiB in `contentJson`. Both travel in the
 * same ~1 MiB server-action body, which is why the encrypted cap is deliberately
 * conservative. Larger images must use the normal R2 upload; if that fails the
 * editor removes the placeholder and says so instead of silently retrying.
 *
 * Plaintext (legacy) accounts skip encryption but still share the server-action
 * body limit, so their cap accounts for the two document copies too.
 */
export const MAX_ENCRYPTED_INLINE_IMAGE_BYTES = 128 * 1024;
export const MAX_PLAIN_INLINE_IMAGE_BYTES = 256 * 1024;

export type InlineImageFallbackDecision =
  | { allowed: true; maxBytes: number }
  | { allowed: false; maxBytes: number; reason: "too_large" };

export function maxInlineImageBytes(isClientEncrypted: boolean): number {
  return isClientEncrypted
    ? MAX_ENCRYPTED_INLINE_IMAGE_BYTES
    : MAX_PLAIN_INLINE_IMAGE_BYTES;
}

export function decideInlineImageFallback({
  isClientEncrypted,
  bytes,
}: {
  isClientEncrypted: boolean;
  bytes: number;
}): InlineImageFallbackDecision {
  const maxBytes = maxInlineImageBytes(isClientEncrypted);
  if (!Number.isFinite(bytes) || bytes > maxBytes) {
    return { allowed: false, maxBytes, reason: "too_large" };
  }
  return { allowed: true, maxBytes };
}
