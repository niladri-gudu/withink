"use client";

import * as React from "react";

import { backfillWindowStart } from "@/lib/utils/date";
import { useLocalPlan } from "@/features/profile/use-local-plan";

import { useLocalJournal } from "../hooks/use-local-journal";
import { EditorSkeleton } from "./editor-skeleton";
import { EntrySealedScreen } from "./entry-sealed-screen";
import { LocalDaysProvider, type KnownLocalDays } from "./local-days-context";

interface EncryptedEntryGateProps {
  date: string;
  today: string;
  children: React.ReactNode;
}

/**
 * Client-side grace-period firewall for encrypted accounts.
 *
 * Their entry route no longer reads the plan or the entry on the server, so
 * the window is computed from the cached plan and existence is checked against
 * the local timeline. While the local cache is still warming we show the
 * editor skeleton rather than risk blocking a day that does exist. A locked or
 * keyless session is allowed through: existence is unknown, and the server
 * still enforces the window on save.
 */
export function EncryptedEntryGate({
  date,
  today,
  children,
}: EncryptedEntryGateProps) {
  const plan = useLocalPlan();
  const local = useLocalJournal(today);

  const known = local.isLocal;
  const windowStart = backfillWindowStart(today, plan.backfillDays);
  const isExpired = windowStart !== null && date < windowStart;
  const exists =
    known && local.timeline.some((entry) => entry.date === date);

  // Hand the editor what this gate already resolved: the plan window and the
  // dates that exist locally. The shell must not start a second sync for it.
  const knownDays = React.useMemo<KnownLocalDays>(
    () => ({
      windowStart,
      dates: new Set(local.timeline.map((entry) => entry.date)),
      known,
    }),
    [windowStart, local.timeline, known],
  );

  const isFuture = date > today;
  if (isFuture) {
    return <EntrySealedScreen isFuture today={today} />;
  }

  if (known && local.isWarming) {
    return <EditorSkeleton />;
  }

  if (isExpired && known && !exists) {
    return <EntrySealedScreen isFuture={false} today={today} />;
  }

  return <LocalDaysProvider value={knownDays}>{children}</LocalDaysProvider>;
}
