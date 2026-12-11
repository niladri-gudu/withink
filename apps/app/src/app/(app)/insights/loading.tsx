import { Skeleton } from "@withink/ui/skeleton";

import { PageHeaderSkeleton } from "@/features/app-shell/components/page-loading";

/**
 * Route skeleton for Insights. It mirrors the loaded composition exactly —
 * instrument header, one ruled four-stat readout, then three chart bands — so
 * nothing jumps when the real page settles.
 */
export default function InsightsLoading() {
  return (
    <div className="w-full space-y-10" aria-busy="true">
      <PageHeaderSkeleton
        runningHead="Insights"
        title="Private"
        accent="insights."
        description="A calm, private reading of your writing patterns and moods. These statistics remain entirely local to your account."
      />

      <div aria-hidden="true" className="space-y-10">
        <div className="border-border grid grid-cols-1 border-b md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="py-4 pl-4 sm:py-5 sm:pl-5">
              <Skeleton className="h-2.5 w-24 rounded-sm" />
              <Skeleton className="mt-3 h-7 w-16 rounded-sm" />
            </div>
          ))}
        </div>

        {[280, 220, 200].map((height, index) => (
          <div key={index} className="space-y-5">
            <div className="space-y-3">
              <Skeleton className="h-5 w-52 rounded-sm" />
              <Skeleton className="h-3.5 w-80 max-w-full rounded-sm" />
              <div className="bg-border h-px w-full" />
              <Skeleton className="h-2.5 w-48 rounded-sm" />
            </div>
            <Skeleton
              className="rounded-sm"
              style={{ height: `${height}px` }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
