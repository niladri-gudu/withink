import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ROUTES } from "@/constants/routes";
import {
  getRequestCalendarEntries,
  getRequestEncryptionSettings,
  getRequestSession,
} from "@/lib/request-cache";
import { addDays, isDateString } from "@/lib/utils/date";
import { getViewerToday } from "@/lib/viewer-today";
import { logger } from "@/server/logger";
import { FlashbackView } from "@/features/flashbacks/components/flashback-view";
import { FlashbackViewLocal } from "@/features/flashbacks/components/flashback-view-local";
import { FlashbackService } from "@/features/flashbacks/services/flashback-service";
import { JournalService } from "@/features/journal/services/journal-service";

export const metadata: Metadata = {
  title: "Flashbacks",
  description: "Rediscover your meaningful memories from the past.",
};

interface FlashbacksPageProps {
  searchParams: Promise<{
    /** Deep link to a specific past day (`/flashbacks?date=YYYY-MM-DD`). */
    date?: string;
  }>;
}

export default async function FlashbacksPage({
  searchParams,
}: FlashbacksPageProps) {
  const session = await getRequestSession();
  if (!session) {
    redirect(ROUTES.AUTH.LOGIN);
  }

  const today = await getViewerToday();
  const { date: dateParam } = await searchParams;
  // A flashback is a past day: reject today, the future and malformed input.
  const requestedDate =
    typeof dateParam === "string" &&
    isDateString(dateParam) &&
    dateParam <= addDays(today, -1)
      ? dateParam
      : null;

  // 2. Zero-knowledge accounts pick the memory from their decrypted local
  //    timeline, so the server selection read is skipped. Legacy accounts
  //    keep the server-chosen flashback.
  const zkHint = !!(await cookies()).get("withink-zk")?.value;
  const accountEncrypted = zkHint
    ? true
    : !!(await getRequestEncryptionSettings(session.user.id))
        ?.isClientEncrypted;
  if (accountEncrypted) {
    return (
      <FlashbackViewLocal localToday={today} initialDate={requestedDate} />
    );
  }

  // The read can fail (cache/db hiccup). The page itself must still render, so
  // the failure becomes a visible, retryable error state — logged, never
  // swallowed.
  let flashback: Awaited<
    ReturnType<typeof FlashbackService.getFlashbackForToday>
  > = null;
  let loadError = false;

  // A deep link selects the requested past day when it has a page; otherwise
  // fall through to today's normal anniversary-first selection.
  if (requestedDate) {
    try {
      const requestedEntry = await JournalService.getEntryForDate(
        session.user.id,
        requestedDate,
        today,
      );
      if (requestedEntry) {
        flashback = {
          entry: requestedEntry,
          label: "A day you chose to revisit",
        };
      }
    } catch (error) {
      logger.error("Failed to load the requested flashback", error as Error, {
        userId: session.user.id,
      });
    }
  }

  if (!flashback) {
    try {
      flashback = await FlashbackService.getFlashbackForToday(
        session.user.id,
        today,
      );
    } catch (error) {
      loadError = true;
      logger.error("Failed to load today's flashback", error as Error, {
        userId: session.user.id,
      });
    }
  }

  // Legacy accounts need the page dates client-side to know whether the
  // previous day has a page (encrypted accounts already hold the timeline).
  const knownDates = (await getRequestCalendarEntries(session.user.id)).map(
    (entry) => entry.date,
  );

  return (
    <FlashbackView
      initialEntry={flashback ? flashback.entry : null}
      initialLabel={flashback ? flashback.label : ""}
      localToday={today}
      initialError={loadError}
      knownDates={knownDates}
    />
  );
}
