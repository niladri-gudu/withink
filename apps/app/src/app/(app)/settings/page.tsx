import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { LOCAL_FIRST_ENABLED } from "@/config/local-first";
import { ROUTES } from "@/constants/routes";
import {
  getRequestEncryptionSettings,
  getRequestSession,
} from "@/lib/request-cache";
import { isDateString } from "@/lib/utils/date";
import { PageHeader } from "@/features/app-shell/components/page-header";
import { BillingReturnBanner } from "@/features/billing/components/billing-return-banner";
import { EntitlementsService } from "@/features/billing/services/entitlements-service";
import { SettingsShell } from "@/features/settings/components/settings-shell";

export const metadata: Metadata = {
  title: "Settings",
  description:
    "Your profile, privacy and Diary Lock, reminders, appearance, data, and plan.",
};

export default async function SettingsPage() {
  const session = await getRequestSession();

  if (!session) {
    redirect(ROUTES.AUTH.LOGIN);
  }

  const settingsUser = {
    id: session.user.id,
    name: session.user.name || "Writer",
    email: session.user.email,
    image: session.user.image,
  };

  const cookieStore = await cookies();
  const cookieToday = cookieStore.get("withink-local-date")?.value;
  const today = isDateString(cookieToday) ? cookieToday : undefined;

  // Resolved plan drives appearance gating (curated palettes/fonts/accents).
  // Encrypted accounts render from the cached plan and refresh in the
  // background, so settings no longer waits on the entitlements read.
  // The on-device `withink-zk` hint lets a known ZK browser skip the Redis
  // settings read, so navigation never waits on it.
  const zkHint = !!cookieStore.get("withink-zk")?.value;
  const accountEncrypted = zkHint
    ? true
    : !!(await getRequestEncryptionSettings(session.user.id))
        ?.isClientEncrypted;
  const useLocalFirst = accountEncrypted && LOCAL_FIRST_ENABLED;
  const entitlements = useLocalFirst
    ? null
    : await EntitlementsService.getEntitlements(session.user.id);

  return (
    <div className="w-full space-y-8">
      {" "}
      <PageHeader
        runningHead="Settings"
        note="tune the desk to suit the writer"
        title="Your private"
        accent="settings."
        description="Profile, privacy, reminders, appearance, and the data you own — everything in one place."
        today={today}
      />
      {/* Post-checkout feedback (Dodo return_url lands here) */}
      <Suspense fallback={null}>
        <BillingReturnBanner />
      </Suspense>
      <SettingsShell initialUser={settingsUser} plan={entitlements?.plan} />
    </div>
  );
}
