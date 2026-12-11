import { Suspense } from "react";
import { cookies } from "next/headers";

import {
  getRequestEncryptionSettings,
  getRequestSession,
} from "@/lib/request-cache";
import { getServerToday } from "@/lib/viewer-today";
import { AppShell } from "@/features/app-shell/components/app-shell";
import { AppShellSkeleton } from "@/features/app-shell/components/app-shell-skeleton";
import { LocalAppShell } from "@/features/app-shell/components/local-app-shell";
import {
  parseSidebarCollapsed,
  SIDEBAR_COOKIE_NAME,
} from "@/features/app-shell/lib/sidebar-preference";
import { ProfileSeeder } from "@/features/profile/profile-seeder";

interface AppLayoutProps {
  children: React.ReactNode;
}

interface EncryptionSeed {
  isClientEncrypted: boolean;
  encryptionSalt: string;
  verificationCiphertext: string;
  kdfIterations?: number;
  recoverySalt?: string;
  recoveryCiphertext?: string;
  recoveryCreatedAt?: string | null;
}

/**
 * The layout itself is synchronous, so the shell fallback paints immediately.
 *
 * Session/encryption resolution happens in `AppGate` behind Suspense. That
 * removes the single blocking await that previously sat above every `(app)`
 * route (see `internal-docs/LOCAL_FIRST_PLAN.md` §3): `AppGate` still renders
 * `children` only after the session is resolved, so an anonymous request never
 * receives page content.
 */
export default async function AppLayout({ children }: AppLayoutProps) {
  // Non-sensitive hint, set on-device by ProfileSeeder for ZK accounts. It is
  // safe to skip the server gate only because ZK RSC content is ciphertext;
  // anything without the hint (legacy plaintext, first visit) keeps the gate.
  const cookieStore = await cookies();
  const zkHint = cookieStore.get("withink-zk")?.value;

  // The rail preference is a cookie so the server can paint the right width
  // on the first frame. `null` means "no choice yet" — the shell adopts the
  // legacy localStorage value once after mount.
  const railCookie = cookieStore.get(SIDEBAR_COOKIE_NAME)?.value;
  const initialSidebarCollapsed =
    railCookie === undefined ? null : parseSidebarCollapsed(railCookie);

  // The hint is account-scoped. A different account signing in on the same
  // browser leaves the previous account's hint behind; trusting it would keep
  // rendering the outgoing profile and never seed the new account. Only take
  // the local-first shell when the hint still matches the real session.
  if (zkHint) {
    const session = await getRequestSession();
    if (session?.user?.id === zkHint) {
      return (
        <LocalAppShell initialSidebarCollapsed={initialSidebarCollapsed}>
          {children}
        </LocalAppShell>
      );
    }
  }

  return (
    <Suspense
      fallback={
        <AppShellSkeleton collapsed={initialSidebarCollapsed ?? false} />
      }
    >
      <AppGate initialSidebarCollapsed={initialSidebarCollapsed}>
        {children}
      </AppGate>
    </Suspense>
  );
}

async function AppGate({
  children,
  initialSidebarCollapsed,
}: AppLayoutProps & { initialSidebarCollapsed: boolean | null }) {
  const session = await getRequestSession();

  let encryptionSettings: EncryptionSeed | null = null;
  if (session?.user) {
    const encryption = await getRequestEncryptionSettings(session.user.id);

    // Never hand the raw settings doc to a client component: it also carries
    // recoveryCodeHash (an auth credential) and timestamps. Seed only what the
    // shell and the locked recovery screen actually need.
    encryptionSettings = encryption
      ? {
          isClientEncrypted: encryption.isClientEncrypted,
          encryptionSalt: encryption.encryptionSalt,
          verificationCiphertext: encryption.verificationCiphertext,
          kdfIterations: encryption.kdfIterations,
          recoverySalt: encryption.recoverySalt,
          recoveryCiphertext: encryption.recoveryCiphertext,
          recoveryCreatedAt: encryption.recoveryCreatedAt
            ? encryption.recoveryCreatedAt.toISOString()
            : null,
        }
      : null;
  }

  // Cache the authoritative settings on-device for the next boot. E4b will
  // read this profile (plus the withink-zk hint cookie) to gate the shell
  // without a server round-trip; nothing here changes the current gate.
  const profileEncryption = {
    isClientEncrypted: encryptionSettings?.isClientEncrypted ?? false,
    encryptionSalt: encryptionSettings?.encryptionSalt ?? "",
    verificationCiphertext: encryptionSettings?.verificationCiphertext ?? "",
    kdfIterations: encryptionSettings?.kdfIterations ?? 0,
    recoverySalt: encryptionSettings?.recoverySalt ?? "",
    recoveryCiphertext: encryptionSettings?.recoveryCiphertext ?? "",
    recoveryCreatedAt: encryptionSettings?.recoveryCreatedAt ?? null,
  };
  const profileUser = session?.user
    ? {
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
        image: session.user.image ?? null,
      }
    : null;

  return (
    <AppShell
      user={session?.user || null}
      initialEncryptionSettings={encryptionSettings}
      serverToday={getServerToday()}
      initialSidebarCollapsed={initialSidebarCollapsed}
    >
      <ProfileSeeder
        accountId={session?.user.id ?? null}
        user={profileUser}
        encryption={profileEncryption}
      />
      {children}
    </AppShell>
  );
}
