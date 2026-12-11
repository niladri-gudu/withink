/**
 * The single, pure decision for whether encrypted journal content may render.
 *
 * Withink has two independent states that are easy to conflate:
 *
 *  1. Authenticated  — a Better Auth session exists.
 *  2. Diary unlocked — the AES master key is present in this tab's memory.
 *
 * Only state (2) decides whether ciphertext can be decrypted. A missing master
 * key means encrypted content is unavailable, full stop — regardless of the
 * auth session. This function encodes that rule once so AppShell, LocalAppShell
 * and any future surface cannot drift apart.
 */

/** Which unlock surface (if any) must be presented. */
export type DiaryGateState =
  /** No auth session: the authentication flow owns the screen. */
  | "unauthenticated"
  /** No gate: content may render (key present, or a non-ZK account). */
  | "allowed"
  /** The Diary Password screen (also offers recovery-key reset). */
  | "password";

export interface DiaryGateInput {
  /** A Better Auth session exists. */
  authenticated: boolean;
  /** The account uses zero-knowledge client-side encryption. */
  isClientEncrypted: boolean;
  /** The live AES master key is present in this tab. */
  hasMasterKey: boolean;
}

/**
 * Resolve the unlock surface. Note that the auth session cannot satisfy an
 * encrypted account's need for the master key.
 */
export function resolveDiaryGate({
  authenticated,
  isClientEncrypted,
  hasMasterKey,
}: DiaryGateInput): DiaryGateState {
  // Authentication always takes precedence: there is no diary to unlock for a
  // signed-out visitor, and the auth flow renders its own screens.
  if (!authenticated) return "unauthenticated";

  if (isClientEncrypted && !hasMasterKey) return "password";

  return "allowed";
}

/** True when `state` renders a full-screen unlock overlay. */
export function isDiaryGateActive(
  state: DiaryGateState,
): state is "password" {
  return state === "password";
}
