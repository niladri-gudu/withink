import { createHash, timingSafeEqual } from "node:crypto";

export const MASTER_KEY_PROOF_HEX = /^[0-9a-fA-F]{64}$/;

/**
 * Hashes a master-key proof (client-derived HKDF subkey hex) with SHA-256.
 * The server only ever stores this hash — never the proof itself.
 */
export function hashMasterKeyProof(proof: string): string {
  return createHash("sha256").update(proof, "utf8").digest("hex");
}

/**
 * Verifies a submitted master-key proof against its stored SHA-256 hash.
 * Timing-safe to prevent byte-by-byte recovery of the hash.
 */
export function verifyMasterKeyProofHash(
  proof: string,
  storedHash: string,
): boolean {
  if (!storedHash) return false;
  try {
    const expected = Buffer.from(storedHash, "hex");
    const actual = Buffer.from(hashMasterKeyProof(proof), "hex");
    if (expected.length !== actual.length) return false;
    return timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}
