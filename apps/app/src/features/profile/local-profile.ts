import type {
  EncryptionSettings,
  LocalProfile,
  LocalUserHint,
} from "@withink/core";
import type { ResolvedPlan } from "@withink/core/plans";

import { diaryCacheDB, setAccountScope } from "@/lib/diary-cache-db";

const DEFAULT_PROFILE_ID = "local";
export const ZK_HINT_COOKIE = "withink-zk";

export async function readLocalProfile(): Promise<LocalProfile | null> {
  return await diaryCacheDB.getProfile();
}

/**
 * Activates the per-account namespace for all journal stores. Must run before
 * any entry read/write so this tab cannot see another account's cached data.
 * When the profile already belonged to this account (a build upgrade), legacy
 * unprefixed rows are adopted into the account namespace exactly once.
 */
export async function activateAccountScope(
  accountId: string | null,
  options?: { adoptLegacy?: boolean },
): Promise<void> {
  setAccountScope(accountId);
  if (accountId && options?.adoptLegacy) {
    await diaryCacheDB.adoptLegacyEntries(accountId).catch((err) => {
      console.warn("Legacy local-cache adoption failed:", err);
    });
  }
}

/**
 * Merges the authoritative server settings into the local profile. The server
 * remains the source of truth; this record is the on-device cache that lets a
 * future boot decide the encryption gate without a network read.
 */
export async function seedLocalProfile(input: {
  accountId: string | null;
  user: LocalUserHint | null;
  encryption: EncryptionSettings;
}): Promise<LocalProfile> {
  const existing = await diaryCacheDB.getProfile();
  const now = new Date().toISOString();

  // The local stores are now namespaced by account. A different account
  // signing in simply activates its own namespace: the outgoing account's
  // encrypted records and pending queue are left intact (never cleared here),
  // so returning to it restores its unsynced work. When the *same* account
  // boots after a build upgrade, it adopts its legacy unprefixed rows once.
  const accountChanged =
    !!existing?.accountId &&
    !!input.accountId &&
    existing.accountId !== input.accountId;

  if (input.accountId) {
    const adoptingLegacy = existing?.accountId === input.accountId;
    await activateAccountScope(input.accountId, {
      adoptLegacy: adoptingLegacy,
    });
  } else {
    setAccountScope(null);
  }

  const profile: LocalProfile = {
    id: existing?.id ?? DEFAULT_PROFILE_ID,
    accountId: input.accountId ?? existing?.accountId ?? null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    encryption: input.encryption,
    // Never carry another account's display identity across a switch.
    user: accountChanged
      ? (input.user ?? null)
      : (input.user ?? existing?.user ?? null),
    lastKnownPlan: accountChanged
      ? "free"
      : (existing?.lastKnownPlan ?? "free"),
    planCheckedAt: accountChanged ? null : (existing?.planCheckedAt ?? null),
  };

  await diaryCacheDB.putProfile(profile);
  return profile;
}

/**
 * Merges a partial encryption-settings update into the cached profile. Used
 * after a client-side rewrite (e.g. creating a recovery key) so the local-first
 * shell and a later cold boot see the new wrap without a server round-trip.
 */
export async function updateLocalEncryption(
  patch: Partial<EncryptionSettings>,
): Promise<boolean> {
  const existing = await diaryCacheDB.getProfile();
  if (!existing) return false;
  const now = new Date().toISOString();
  await diaryCacheDB.putProfile({
    ...existing,
    encryption: { ...existing.encryption, ...patch },
    updatedAt: now,
  });

  // `diaryCacheDB.putProfile` treats a write failure as non-fatal (the profile
  // is normally server-derived). For a rotated password wrap that is NOT
  // acceptable: a stale local wrap would fail the new, correct password on a
  // local-first boot. Verify the write landed so the caller can fall back to a
  // server-seeded boot instead of silently keeping stale encryption settings.
  if (patch.verificationCiphertext) {
    const reread = await diaryCacheDB.getProfile();
    return (
      reread?.encryption.verificationCiphertext === patch.verificationCiphertext
    );
  }
  return true;
}

/**
 * Persists the plan the client last saw from the server so a later boot can
 * render plan-gated UI (backfill window, notebook cap) from disk. UI-only —
 * never authoritative; the server still enforces every limit.
 */
export async function updateLocalPlan(plan: ResolvedPlan): Promise<void> {
  const existing = await diaryCacheDB.getProfile();
  if (!existing) return; // ProfileSeeder has not run yet for this account.
  if (existing.lastKnownPlan === plan && existing.planCheckedAt) return;

  const now = new Date().toISOString();
  await diaryCacheDB.putProfile({
    ...existing,
    lastKnownPlan: plan,
    planCheckedAt: now,
    updatedAt: now,
  });
}

/**
 * Non-sensitive hint the server layout can read (E4b) to know this browser
 * belongs to a zero-knowledge account whose streamed RSC content is
 * ciphertext. It is never used for authorization. The value is the account id
 * so a different account signing in on the same browser can detect the stale
 * hint and fall back to the server gate.
 */
export function setZkHintCookie(accountId: string): void {
  if (typeof document === "undefined") return;
  document.cookie = `${ZK_HINT_COOKIE}=${encodeURIComponent(accountId)}; path=/; max-age=31536000; samesite=lax`;
}

/** Reads the hint cookie value (account id), or null when absent. */
export function readZkHintCookie(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(
    new RegExp(`(?:^|;\\s*)${ZK_HINT_COOKIE}=([^;]*)`),
  );
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export function clearZkHintCookie(): void {
  if (typeof document === "undefined") return;
  document.cookie = `${ZK_HINT_COOKIE}=; path=/; max-age=0; samesite=lax`;
}
