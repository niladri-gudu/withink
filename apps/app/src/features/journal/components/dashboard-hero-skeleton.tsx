import { Skeleton } from "@withink/ui/skeleton";

/**
 * Hero placeholder shared by the server hero and the local-first hero. Mirrors
 * the observation plate and the readout row so the real content settles into
 * an identical footprint.
 *
 * It lives outside `dashboard-hero.tsx` because that module imports the
 * server-only `JournalService`; client components (the local hero) cannot
 * import from it without pulling server code into the browser bundle.
 */
export function DashboardHeroSkeleton() {
  return (
    <>
      {/* Yesterday note is data-dependent: no placeholder, so its absence
          streams in without a reserved box. */}
      <div
        className="border-border bg-card space-y-4 rounded-lg border p-[var(--surface-pad)]"
        aria-hidden="true"
      >
        <div className="flex items-center justify-between">
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-3 w-16" />
        </div>
        <Skeleton className="mt-6 h-8 w-1/2 max-w-sm" />
        <div className="space-y-2.5 pt-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-[92%]" />
          <Skeleton className="h-4 w-[64%]" />
        </div>
        <div className="border-border border-t pt-4">
          <div className="flex items-center justify-between">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-9 w-32" />
          </div>
        </div>
      </div>

      <div
        className="border-border bg-card space-y-5 rounded-lg border p-[var(--surface-pad)]"
        aria-hidden="true"
      >
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
        <div className="grid grid-cols-7 gap-2">
          {Array.from({ length: 7 }).map((_, index) => (
            <Skeleton key={index} className="mx-auto h-2.5 w-2.5 rounded-full" />
          ))}
        </div>
        <div className="grid grid-cols-3">
          {[0, 1, 2].map((index) => (
            <div key={index} className="space-y-2 py-2">
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-7 w-16" />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
