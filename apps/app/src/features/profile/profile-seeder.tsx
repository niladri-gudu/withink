"use client";

import * as React from "react";

import type { EncryptionSettings, LocalUserHint } from "@withink/core";

import { seedLocalProfile, setZkHintCookie } from "./local-profile";

interface ProfileSeederProps {
  accountId: string | null;
  user: LocalUserHint | null;
  encryption: EncryptionSettings;
}

/**
 * Caches the authoritative server settings into the local profile and sets the
 * zero-knowledge hint cookie for the next boot. Renders nothing and never
 * gates the UI; the server gate remains in charge until E4b.
 */
export function ProfileSeeder({
  accountId,
  user,
  encryption,
}: ProfileSeederProps) {
  React.useEffect(() => {
    void seedLocalProfile({ accountId, user, encryption }).then(() => {
      if (encryption.isClientEncrypted && accountId) {
        setZkHintCookie(accountId);
        // The service worker keys its offline shell cache by account id.
        // Browsers may hide the Cookie header from FetchEvent, so announce it.
        if ("serviceWorker" in navigator) {
          void navigator.serviceWorker.ready
            .then((registration) =>
              registration.active?.postMessage({
                type: "SET_ACTIVE_ACCOUNT",
                accountId,
              }),
            )
            .catch(() => {});
        }
      } else if ("serviceWorker" in navigator) {
        // A legacy account's server HTML may contain plaintext; never leave a
        // zero-knowledge shell cache armed for it.
        void navigator.serviceWorker.ready
          .then((registration) =>
            registration.active?.postMessage({
              type: "SET_ACTIVE_ACCOUNT",
              accountId: null,
            }),
          )
          .catch(() => {});
      }
    });
  }, [accountId, user, encryption]);

  return null;
}
