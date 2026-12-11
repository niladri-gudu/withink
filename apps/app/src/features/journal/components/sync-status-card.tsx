"use client";

import * as React from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@withink/ui/button";
import { toast } from "sonner";

import { getLocalDateString } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";
import { getActiveDeviceCountAction } from "@/features/billing/actions/billing-actions";
import {
  ENTITLEMENTS,
  type ResolvedPlan,
} from "@/features/billing/config/plans";

import { useJournalSyncSummary } from "../hooks/use-sync-status";
import { diaryCacheService } from "../services/diary-cache-service";
import { journalSyncService } from "../services/journal-sync-service";

const PLAN_NAMES: Record<ResolvedPlan, string> = {
  free: "Free",
  plus: "Plus",
  pro: "Pro",
};

function deviceSummary(plan: ResolvedPlan, activeCount: number | null): string {
  const cap = ENTITLEMENTS[plan].maxConcurrentSessions;
  if (plan === "free") {
    return "Encrypted backup · one signed-in session";
  }
  if (!Number.isFinite(cap)) {
    return activeCount === null
      ? "Synced across unlimited sessions"
      : `Synced · ${activeCount} signed-in session${activeCount === 1 ? "" : "s"}`;
  }
  return activeCount === null
    ? `Synced across up to ${cap} sessions`
    : `Synced · ${activeCount} of ${cap} sessions`;
}

function relativeTime(timestamp: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/**
 * Settings "Sync & backup" card. Shows the account-wide sync state and runs
 * the same push/pull engine as the background sync on demand.
 */
export function SyncStatusCard({ plan = "free" }: { plan?: ResolvedPlan }) {
  const { isClientEncrypted, masterKey } = useEncryption();
  const { pendingCount, blockedCount, lastSyncedAt, queueUnknown } =
    useJournalSyncSummary();
  const queryClient = useQueryClient();
  const [busy, setBusy] = React.useState(false);
  const [online, setOnline] = React.useState(true);
  const [now, setNow] = React.useState(() => Date.now());
  const [activeDevices, setActiveDevices] = React.useState<number | null>(null);

  React.useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    const tick = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.clearInterval(tick);
    };
  }, []);

  // Device count is a server read but never blocks the card: it fills in
  // behind the already-painted local sync state.
  React.useEffect(() => {
    let cancelled = false;
    getActiveDeviceCountAction()
      .then((result) => {
        if (!cancelled && result.success && typeof result.count === "number") {
          setActiveDevices(result.count);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const isLocal = isClientEncrypted && !!masterKey;

  const handleSync = async () => {
    if (!masterKey) {
      toast.error("Unlock your diary to sync.");
      return;
    }
    if (!online) {
      toast.error("You're offline. Sync will resume when you reconnect.");
      return;
    }

    setBusy(true);
    const today = getLocalDateString();
    try {
      // "Sync now" is an explicit retry: lift terminal holds for this run.
      journalSyncService.clearBlocked();
      const push = await diaryCacheService.flushOfflineSyncQueue(
        masterKey,
        today,
      );
      const pulled = await diaryCacheService.syncDiaryCache(masterKey, today);

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["entries"] }),
        queryClient.invalidateQueries({ queryKey: ["local-journal"] }),
      ]);

      if (
        push.failed.length === 0 &&
        push.rejected.length === 0 &&
        push.conflicted.length === 0 &&
        pulled
      ) {
        journalSyncService.markSynced();
        setNow(Date.now());
        toast.success("Journal synced.");
      } else if (push.rejected.length > 0) {
        toast.error(
          "Some pages were rejected by the cloud. They're safe on this device.",
        );
      } else {
        toast.error("Some changes couldn't sync. We'll keep retrying.");
      }
    } catch {
      toast.error("Sync failed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const status = !isClientEncrypted
    ? "This account saves directly to the cloud."
    : !masterKey
      ? "Unlock your diary to sync."
      : !online
        ? "Offline — changes stay safe on this device."
        : blockedCount > 0
          ? `${blockedCount} change${blockedCount === 1 ? "" : "s"} not saved to the cloud. They stay safe on this device until you retry.`
          : queueUnknown
            ? "Your local sync queue couldn't be read. Your writing stays safe on this device; try again in a moment."
            : pendingCount > 0
              ? `${pendingCount} change${pendingCount === 1 ? "" : "s"} waiting to sync.`
              : lastSyncedAt
                ? `Synced ${relativeTime(lastSyncedAt, now)}.`
                : "Not synced yet.";

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-readout text-muted-foreground">
            {PLAN_NAMES[plan]} plan
          </span>
          <span aria-hidden className="bg-border h-3 w-px" />
          <span className="text-caption text-muted-foreground">
            {deviceSummary(plan, activeDevices)}
          </span>
        </div>
        <p
          className="text-foreground font-serif text-sm"
          role="status"
          aria-live="polite"
        >
          {status}
        </p>
        <p className="text-muted-foreground text-xs">
          Your journal stays encrypted on this device; an encrypted backup is
          kept in the cloud.
        </p>
        {plan === "free" && (
          <Link
            href="#billing"
            className="text-caption text-accent-text inline-block underline-offset-4 hover:underline"
          >
            Upgrade to sync across multiple devices
          </Link>
        )}
      </div>
      <Button
        type="button"
        variant="outline"
        className="shrink-0"
        onClick={handleSync}
        disabled={busy || !isLocal || !online}
      >
        {busy ? "Syncing…" : "Sync now"}
      </Button>
    </div>
  );
}
