import { cookies } from "next/headers";
import { Skeleton } from "@withink/ui/skeleton";

import { getRequestEncryptionSettings } from "@/lib/request-cache";
import { DashboardFlashbackLocal } from "@/features/flashbacks/components/dashboard-flashback-local";
import { DashboardFlashbackCard } from "@/features/flashbacks/components/flashback-card-content";
import { FlashbackService } from "@/features/flashbacks/services/flashback-service";
import { RecentReflectionsList } from "@/features/journal/components/recent-reflections-list";
import { JournalService } from "@/features/journal/services/journal-service";

interface DashboardLowerGridProps {
  userId: string;
  today: string;
}

/** Skeleton that mirrors the lower dashboard grid while it streams in. */
export function DashboardLowerGridSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
      {[0, 1].map((panel) => (
        <div
          key={panel}
          className="border-border bg-card space-y-4 rounded-lg border p-[var(--surface-pad)]"
          aria-hidden="true"
        >
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3 w-16" />
          </div>
          <div className="border-border border-t pt-4">
            <Skeleton className="h-6 w-4/5" />
            <div className="mt-4 space-y-2.5">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-[96%]" />
              <Skeleton className="h-4 w-[72%]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Server component that fetches the below-the-fold dashboard sections
 * (flashback + recent reflections) so the top of the page streams in first
 * while these resolve, instead of blocking the whole render.
 */
export default async function DashboardLowerGrid({
  userId,
  today,
}: DashboardLowerGridProps) {
  // The on-device `withink-zk` hint skips the Redis settings read for a known
  // ZK browser, so the lower grid streams without waiting on it.
  const zkHint = !!(await cookies()).get("withink-zk")?.value;
  const encrypted = zkHint
    ? true
    : !!(await getRequestEncryptionSettings(userId))?.isClientEncrypted;

  const [flashback, recentData] = encrypted
    ? ([null, null] as const)
    : await Promise.all([
        FlashbackService.getFlashbackForToday(userId, today),
        JournalService.getEntriesPage(userId, 1, 3, { today }),
      ]);

  const flashbackEntry = flashback ? flashback.entry : null;
  const flashbackLabel = flashback ? flashback.label : "";
  const recentEntries = recentData?.entries ?? [];

  return (
    <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
      {encrypted ? (
        <DashboardFlashbackLocal today={today} />
      ) : (
        <DashboardFlashbackCard
          entry={flashbackEntry}
          label={flashbackLabel}
          today={today}
        />
      )}

      <section
        aria-labelledby="recent-entries-title"
        className="border-border bg-card flex flex-col rounded-lg border px-[var(--surface-pad)] pt-[var(--surface-pad)] pb-3"
      >
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="recent-entries-title" className="text-title text-foreground">
            Recent entries
          </h2>
          <span className="text-readout text-muted-foreground">Latest 3</span>
        </div>
        <div className="border-border mt-3 border-t">
          <RecentReflectionsList
            initialEntries={recentEntries}
            today={today}
            encrypted={encrypted}
            local={encrypted}
          />
        </div>
      </section>
    </div>
  );
}
