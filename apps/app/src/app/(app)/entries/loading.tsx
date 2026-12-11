import { Skeleton } from "@withink/ui/skeleton";

import { PageLoadingShell } from "@/features/app-shell/components/page-loading";

export default function EntriesLoading() {
  return (
    <PageLoadingShell>
      <header className="space-y-5" aria-busy="true">
        <div className="border-border flex flex-wrap items-end justify-between gap-4 border-b pb-6">
          <Skeleton className="h-9 w-64 sm:h-11" />
          <Skeleton className="h-10 w-28" />
        </div>
        <div className="flex items-center gap-3">
          <span className="bg-accent h-px w-7" aria-hidden="true" />
          <Skeleton className="h-3 w-64" />
        </div>
      </header>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] lg:gap-10">
        <div className="flex flex-col gap-6">
          <div className="border-border divide-border grid grid-cols-3 divide-x border-y">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-2 px-4 py-3">
                <Skeleton className="h-2.5 w-12" />
                <Skeleton className="h-6 w-10" />
              </div>
            ))}
          </div>
          <div>
            <Skeleton className="h-5 w-36" />
            <div className="border-border mt-3 grid grid-cols-7">
              {Array.from({ length: 42 }).map((_, i) => (
                <Skeleton
                  key={i}
                  className="border-border aspect-square border-b"
                />
              ))}
            </div>
          </div>
        </div>

        <div className="min-w-0">
          <div className="border-border flex items-center gap-2 border-b py-3">
            <Skeleton className="h-10 flex-1" />
            <Skeleton className="hidden h-10 w-32 sm:block" />
            <Skeleton className="hidden h-10 w-32 sm:block" />
          </div>
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="border-border grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-4 border-b py-5"
            >
              <div className="flex flex-col items-end gap-1.5 pt-0.5">
                <Skeleton className="h-7 w-7" />
                <Skeleton className="h-2.5 w-6" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-2.5 w-32" />
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-4 w-full" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </PageLoadingShell>
  );
}
