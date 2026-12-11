import { Skeleton } from "@withink/ui/skeleton";

import {
  PageHeaderSkeleton,
  PageLoadingShell,
} from "@/features/app-shell/components/page-loading";

export default function FlashbacksLoading() {
  return (
    <PageLoadingShell>
      <PageHeaderSkeleton
        runningHead="Flashbacks"
        title="The"
        accent="flashbacks."
        description="The same sky, returning. Past days resurface here — never as a notification, only when you look."
        action={
          <div className="flex gap-2">
            <Skeleton className="h-10 w-32" />
            <Skeleton className="h-10 w-20" />
          </div>
        }
      />

      <div className="border-border grid gap-8 border-t pt-8 lg:grid-cols-[9rem_minmax(0,1fr)] lg:gap-12">
        <div className="space-y-3">
          <Skeleton className="h-16 w-24" />
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-3 w-20" />
        </div>
        <div className="space-y-4">
          <Skeleton className="h-10 w-3/4" />
          {[100, 96, 90, 100, 84].map((w, i) => (
            <Skeleton key={i} className="h-5" style={{ width: `${w}%` }} />
          ))}
        </div>
      </div>
    </PageLoadingShell>
  );
}
