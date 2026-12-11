"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ROUTES } from "@/constants/routes";
import { clearSessionCookies, signOut } from "@/lib/auth-client";
import { diaryCacheDB } from "@/lib/diary-cache-db";
import { clearSwCaches } from "@/lib/sw-cache";
import { getLocalDateString } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";
import { diaryCacheService } from "@/features/journal/services/diary-cache-service";
import { safeStorage } from "@/lib/safe-storage";
import { clearZkHintCookie } from "@/features/profile/local-profile";
import { clearAppearanceStorage } from "@/features/settings/appearance/use-appearance";

/**
 * Sign out and tear the session down in order: auth cookie, then the
 * in-memory master key / decrypted caches, then the service-worker caches.
 *
 * No router.refresh() after signOut — the current route's session is gone
 * and a refresh would fire a server re-render that can race with the
 * navigation to the login page.
 */
export function useSignOut() {
  const router = useRouter();
  const { lock, masterKey } = useEncryption();

  return React.useCallback(async () => {
    try {
      // Save edits still waiting for the cloud BEFORE tearing the local store
      // down. Sign-out used to delete the encrypted sync queue silently, so a
      // user who signed out offline lost anything that had not synced yet.
      const pending = await diaryCacheDB.getAllSyncItems().catch(() => []);
      if (pending.length > 0) {
        if (!masterKey) {
          toast.error(
            "Unlock your diary to save pending edits before signing out.",
          );
          return;
        }
        const { failed, conflicted } = await diaryCacheService
          .flushOfflineSyncQueue(masterKey, getLocalDateString())
          .catch(() => ({
            succeeded: [] as string[],
            failed: pending.map((item) => item.key),
            conflicted: [] as string[],
          }));
        if (conflicted.length > 0) {
          toast.error(
            "Resolve the editing conflicts on this device before signing out — both versions are saved until you choose.",
          );
          return;
        }
        if (failed.length > 0) {
          toast.error(
            "Some edits haven't reached the cloud yet. Reconnect and try again before signing out.",
          );
          return;
        }
      }

      const res = await signOut();
      if (res?.error) {
        toast.error(res.error.message || "Failed to sign out.");
        return;
      }
      clearSessionCookies();
      lock();
      // Drop the local-first profile + journal cache too, so a different
      // account signing in on this browser can never see this one's data.
      clearZkHintCookie();
      // Clear only this account's local data; another account's preserved
      // (encrypted) rows on the same browser must survive a switch.
      await Promise.all([clearSwCaches(), diaryCacheDB.clearCurrentAccount()]);
      // Curated appearance is per-account personalization, not machine state:
      // the next writer on this browser starts from the defaults.
      clearAppearanceStorage();
      // The signup "check your inbox" card is session-scoped; leaving another
      // account's pending email behind confuses the next writer on this tab.
      safeStorage.removeSessionItem("withink.pendingVerificationEmail");
      toast.success("Logged out of your diary.");
      router.push(ROUTES.AUTH.LOGIN);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "An unexpected error occurred during logout.";
      toast.error(message);
    }
  }, [lock, masterKey, router]);
}
