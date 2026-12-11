/**
 * First-run surface + prompt resolution.
 *
 * A brand-new (non-encrypted) account must see the privacy welcome once, then
 * the Diary Password setup. The "has the welcome been seen" flag lives only in
 * localStorage, so it is unknown during SSR and the first client render — it
 * arrives in a mount effect.
 *
 * `null` therefore does NOT mean "show setup". Rendering the setup surface
 * while the flag is unknown used to flash the interactive setup form, fire its
 * one-time migration-count server action, and then tear the form down the
 * moment the effect resolved `welcomeSeen` to `false` — a race that unmounted
 * `MandatoryDiarySetup` mid-interaction (the intermittent timeline-E2E stall)
 * and could run the preload twice. The decision is encoded here so the shell
 * can hold a neutral loading surface until the flag is actually known.
 */
export type FirstRunSurface = "loading" | "welcome" | "setup";

export function resolveFirstRunSurface(
  welcomeSeen: boolean | null,
): FirstRunSurface {
  if (welcomeSeen === null) return "loading";
  return welcomeSeen ? "setup" : "welcome";
}

/**
 * Legacy browser-wide welcome flag. Kept only so an existing account is not
 * shown the welcome a second time on the release that introduces per-account
 * flags; it is migrated to the scoped key and then removed.
 */
export const LEGACY_WELCOME_SEEN_KEY = "withink-welcome-seen";

/**
 * Welcome completion is per account, not per browser. A shared browser must
 * still explain the encryption model to the second person who creates a
 * diary — and a returning account must never be treated as brand new.
 */
export function welcomeSeenKeyForAccount(email: string): string {
  return `${LEGACY_WELCOME_SEEN_KEY}:${email.trim().toLowerCase()}`;
}
