import { Skeleton } from "@withink/ui/skeleton";

import { PageLoadingShell } from "@/features/app-shell/components/page-loading";
import { DashboardHeroSkeleton } from "@/features/journal/components/dashboard-hero-skeleton";
import { DashboardLowerGridSkeleton } from "@/features/journal/components/dashboard-lower-grid";

export default function DashboardLoading() {
  return (
    <PageLoadingShell>
      {/* Instrument header: the title leads, the readout sits below the rule */}
      <header className="space-y-5" aria-busy="true">
        <div className="border-border border-b pb-6">
          <Skeleton className="h-9 w-72 max-w-full sm:h-11" />
        </div>
        <div className="flex items-center gap-3">
          <span className="bg-accent h-px w-7" aria-hidden="true" />
          <Skeleton className="h-3 w-56" />
        </div>
      </header>

      <DashboardHeroSkeleton />
      <DashboardLowerGridSkeleton />
    </PageLoadingShell>
  );
}
