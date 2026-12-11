import { z } from "zod";

/**
 * Master-key proof.
 *
 * The client derives a 32-byte HKDF subkey of the diary master key and hashes
 * it. Presenting the proof authorizes privileged zero-knowledge operations
 * (changing the Diary Password, rotating the recovery key, binding the proof
 * to a new account). It is unrelated to any UI lock.
 */

export const masterKeyProofSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/, "Invalid master-key proof.");
