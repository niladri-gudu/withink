/** Hex <-> bytes helpers shared by the web/native crypto adapters. */

const HEX_CHARS = "0123456789abcdef";

function nibble(code: number): number {
  // 0-9 → 0-9, A-F/a-f → 10-15. Callers validate before invoking.
  return code <= 57 ? code - 48 : (code | 32) - 87;
}

function isHexCode(code: number): boolean {
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 70) || // A-F
    (code >= 97 && code <= 102) // a-f
  );
}

/**
 * Decodes hex. The previous implementation used `substring` + `parseInt` per
 * byte, which dominated large-payload decrypt time (the index blob is ~10 MB);
 * this version reads char codes directly and validates inline.
 */
export function hexToBytes(hex: string): Uint8Array {
  if (!hex) return new Uint8Array(0);
  if (hex.length % 2 !== 0) {
    throw new Error("Invalid hex string");
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0, j = 0; i < hex.length; i += 2, j += 1) {
    const hi = hex.charCodeAt(i);
    const lo = hex.charCodeAt(i + 1);
    if (!isHexCode(hi) || !isHexCode(lo)) {
      throw new Error("Invalid hex string");
    }
    bytes[j] = (nibble(hi) << 4) | nibble(lo);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i]!;
    out += HEX_CHARS[byte >> 4]! + HEX_CHARS[byte & 15]!;
  }
  return out;
}
