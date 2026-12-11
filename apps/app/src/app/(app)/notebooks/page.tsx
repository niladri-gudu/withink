import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { LOCAL_FIRST_ENABLED } from "@/config/local-first";
import { ROUTES } from "@/constants/routes";
import { EntitlementsService } from "@/features/billing/services/entitlements-service";
import {
  NotebooksService,
  type NotebookSummary,
} from "@/features/notebooks/services/notebook-service";
import { NotebooksShell } from "@/features/notebooks/components/notebooks-shell";
import {
  getRequestEncryptionSettings,
  getRequestSession,
} from "@/lib/request-cache";
import { getViewerToday } from "@/lib/viewer-today";

export const metadata: Metadata = {
  title: "Notebooks",
  description: "Keep each part of your life in its own notebook.",
};

export default async function NotebooksPage() {
  const session = await getRequestSession();
  if (!session) {
    redirect(ROUTES.AUTH.LOGIN);
  }

  const today = await getViewerToday();

  // The on-device `withink-zk` hint lets a known ZK browser skip the Redis
  // settings read, so navigation never waits on it.
  const zkHint = !!(await cookies()).get("withink-zk")?.value;
  const accountEncrypted = zkHint
    ? true
    : !!(await getRequestEncryptionSettings(session.user.id))
        ?.isClientEncrypted;
  const useLocalFirst = accountEncrypted && LOCAL_FIRST_ENABLED;

  // Encrypted accounts paint from the IndexedDB notebook store and refresh in
  // the background, so the shelf never waits on a server read. Legacy accounts
  // keep the server bootstrap (first visit creates the default notebook).
  let notebooks: NotebookSummary[] = [];
  let entitlements: Awaited<
    ReturnType<typeof EntitlementsService.getEntitlements>
  > | null = null;
  if (!useLocalFirst) {
    [notebooks, entitlements] = await Promise.all([
      NotebooksService.listNotebooks(session.user.id),
      EntitlementsService.getEntitlements(session.user.id),
    ]);
  }

  return (
    <NotebooksShell
      initialNotebooks={notebooks}
      limit={entitlements?.notebookLimit}
      plan={entitlements?.plan}
      accountEncrypted={useLocalFirst}
      today={today}
    />
  );
}
