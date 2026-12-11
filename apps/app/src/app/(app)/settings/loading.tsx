import { Skeleton } from "@withink/ui/skeleton";

import {
  PageLoadingHeader,
  PageLoadingShell,
} from "@/features/app-shell/components/page-loading";

/**
 * One settings section, ruled rather than carded to mirror the real page:
 * heading + description, a hairline, then body rows.
 */
function SectionSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="border-border border-t pt-6">
      <div className="flex items-start gap-4">
        <Skeleton className="h-9 w-9 shrink-0 rounded-lg" />
        <div className="space-y-2 pt-0.5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
      </div>
      <div className="mt-5 space-y-3">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-11 w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
}

export default function SettingsLoading() {
  return (
    <PageLoadingShell>
      <PageLoadingHeader
        runningHead="Settings"
        eyebrow="tune the desk to suit the writer"
        title="Your private"
        accent="settings."
        description="Profile, privacy, reminders, appearance, and the data you own — everything in one place."
      />

      <div className="w-full space-y-8">
        <SectionSkeleton rows={2} />
        <SectionSkeleton rows={1} />
        <SectionSkeleton rows={2} />
        <SectionSkeleton rows={2} />
        <SectionSkeleton rows={1} />
      </div>
    </PageLoadingShell>
  );
}
