import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ROUTES } from "@/constants/routes";
import { MemoryView } from "@/features/memory/components/memory-view";
import {
  getRequestEncryptionSettings,
  getRequestSession,
} from "@/lib/request-cache";
import { getViewerToday } from "@/lib/viewer-today";

export const metadata: Metadata = {
  title: "Memory",
  description:
    "A private, on-device instrument over your own journal history: threads, evolution, decisions, and resurfacing.",
};

/**
 * The Memory Instrument route. The page is a thin server shell; all data work
 * happens client-side against the encrypted local index, so nothing about the
 * journal crosses the network here.
 */
export default async function MemoryPage() {
  const session = await getRequestSession();
  if (!session) {
    redirect(ROUTES.AUTH.LOGIN);
  }

  const today = await getViewerToday();
  const zkHint = !!(await cookies()).get("withink-zk")?.value;
  const accountEncrypted = zkHint
    ? true
    : !!(await getRequestEncryptionSettings(session.user.id))
        ?.isClientEncrypted;

  return (
    <MemoryView
      localToday={today}
      userId={session.user.id}
      accountEncrypted={accountEncrypted}
    />
  );
}
