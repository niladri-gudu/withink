import type { Metadata } from "next";
import { cookies } from "next/headers";
import dynamic from "next/dynamic";
import { notFound, redirect } from "next/navigation";

import { LOCAL_FIRST_ENABLED } from "@/config/local-first";
import { ROUTES } from "@/constants/routes";
import {
  getRequestEncryptionSettings,
  getRequestSession,
} from "@/lib/request-cache";
import { backfillWindowStart, isDateString } from "@/lib/utils/date";
import { getViewerToday } from "@/lib/viewer-today";
import { EntitlementsService } from "@/features/billing/services/entitlements-service";
import { EncryptedEntryGate } from "@/features/journal/components/encrypted-entry-gate";
import { EditorSkeleton } from "@/features/journal/components/editor-skeleton";
import { EntrySealedScreen } from "@/features/journal/components/entry-sealed-screen";
import {
  JournalService,
  type DecryptedEntry,
} from "@/features/journal/services/journal-service";
import { NotebookRepository } from "@/features/notebooks/repositories/notebook-repository";
import {
  NotebooksService,
  type NotebookSummary,
} from "@/features/notebooks/services/notebook-service";

export const metadata: Metadata = {
  title: "Journal Entry",
  description: "Reflect on this day in your private digital diary.",
};

// The Tiptap editor is the largest client graph on this route. Load it lazily
// so the route shell streams immediately and the grace-period firewall branch
// (future/expired dates, which never render the editor) doesn't pull the
// editor chunk into the route's client bundle.
const JournalEditorShell = dynamic(
  () =>
    import("@/features/journal/components/journal-editor-shell").then((m) => ({
      default: m.JournalEditorShell,
    })),
  { loading: () => <EditorSkeleton />, ssr: true },
);

interface EntryPageProps {
  params: Promise<{
    date: string;
  }>;
  searchParams: Promise<{
    today?: string;
    /** Filing target for a not-yet-written day (from the notebooks UI). */
    notebook?: string;
    /** Where the reader came from, so the back arrow returns there. */
    from?: string;
  }>;
}

export default async function EntryPage({
  params,
  searchParams,
}: EntryPageProps) {
  const { date } = await params;
  const {
    today: searchParamsToday,
    notebook: notebookParam,
    from: fromParam,
  } = await searchParams;

  // Where the back arrow returns to. Only known internal destinations are
  // accepted, so a crafted `from` can never send the reader off-site.
  const backContext =
    fromParam === "entries" || fromParam === "notebooks"
      ? {
          href: ROUTES.APP.ENTRIES,
          label: "Back to entries",
          origin: fromParam as "entries" | "notebooks",
        }
      : {
          href: ROUTES.APP.DASHBOARD,
          label: "Back to dashboard",
          origin: undefined,
        };

  // A malformed slug is a bad link, not a dashboard visit: surface the 404
  // page instead of bouncing home with no explanation.
  if (!isDateString(date)) {
    notFound();
  }

  const session = await getRequestSession();
  if (!session) {
    redirect(ROUTES.AUTH.LOGIN);
  }

  // 1. Determine local today (explicit search param, then timezone cookie)
  const today = isDateString(searchParamsToday)
    ? searchParamsToday
    : await getViewerToday();

  // Encrypted accounts render the editor from the device cache: no entry,
  // plan or notebook server read sits on the navigation path. Legacy accounts
  // keep the server read and the server-side grace-period firewall.
  const zkHint = !!(await cookies()).get("withink-zk")?.value;
  const accountEncrypted = zkHint
    ? true
    : !!(await getRequestEncryptionSettings(session.user.id))
        ?.isClientEncrypted;
  const useLocalFirst = accountEncrypted && LOCAL_FIRST_ENABLED;

  let entry: DecryptedEntry | null = null;
  let entitlements: Awaited<
    ReturnType<typeof EntitlementsService.getEntitlements>
  > | null = null;
  let notebooks: NotebookSummary[] = [];

  if (!useLocalFirst) {
    [entry, entitlements, notebooks] = await Promise.all([
      JournalService.getEntryForDate(session.user.id, date, today),
      EntitlementsService.getEntitlements(session.user.id),
      NotebooksService.listNotebooks(session.user.id),
    ]);
  }

  // Grace period firewall (server path) — the window is the viewer's plan's
  // backfill entitlement (Free 14d · Plus 90d · Pro unlimited). Existing
  // entries are always viewable/editable; the wall only blocks creation.
  if (!useLocalFirst && entitlements) {
    const windowStart = backfillWindowStart(today, entitlements.backfillDays);
    const isFuture = date > today;
    const isExpired = windowStart !== null && date < windowStart;
    if (isFuture || (isExpired && !entry)) {
      return <EntrySealedScreen isFuture={isFuture} today={today} />;
    }
  }

  // Resolve the filing target server-side for legacy accounts (never trust a
  // client id). Encrypted accounts validate the requested notebook on save and
  // fall back to their cached default; the editor fills that in client-side.
  let filingNotebookId = entry?.notebookId ?? null;
  if (!useLocalFirst && !filingNotebookId) {
    const requested =
      notebookParam && /^[a-f\d]{24}$/i.test(notebookParam)
        ? await NotebookRepository.getById(session.user.id, notebookParam)
        : null;
    filingNotebookId = requested
      ? requested.id
      : (notebooks.find((n) => n.isDefault)?.id ?? notebooks[0]?.id ?? null);
  } else if (useLocalFirst && notebookParam && /^[a-f\d]{24}$/i.test(notebookParam)) {
    filingNotebookId = notebookParam;
  }

  const editor = (
    <JournalEditorShell
      key={date}
      date={date}
      today={today}
      initialTitle={entry?.title ?? ""}
      initialContent={entry?.contentJson ?? ""}
      initialMood={entry?.mood ?? null}
      initialNotebookId={filingNotebookId}
      backHref={backContext.href}
      backLabel={backContext.label}
      origin={backContext.origin}
      // Encrypted accounts resolve the window from the cached plan inside the
      // shell; legacy accounts have it exactly, server-side.
      backfillDays={useLocalFirst ? undefined : entitlements?.backfillDays}
      notebooks={notebooks.map((notebook) => ({
        id: notebook.id,
        name: notebook.name,
      }))}
    />
  );

  return useLocalFirst ? (
    <EncryptedEntryGate date={date} today={today}>
      {editor}
    </EncryptedEntryGate>
  ) : (
    editor
  );
}
