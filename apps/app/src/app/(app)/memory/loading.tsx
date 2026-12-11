import { Skeleton } from "@withink/ui/skeleton";

import { PageHeaderSkeleton } from "@/features/app-shell/components/page-loading";

/**
 * Route skeleton for Memory. Mirrors the loaded header, the tab rail and the
 * evidence list so the page settles without a jump.
 */
export default function MemoryLoading() {
  return (
    <div className="w-full space-y-8" aria-busy="true">
      <PageHeaderSkeleton
        runningHead="Memory"
        title="Memory"
        accent="instrument"
        description="A private index of your own history. Every result is a dated, verbatim excerpt from an entry you wrote."
        note="Computed on this device from your decrypted journal. Nothing is sent anywhere."
      />

      <div aria-hidden="true" className="max-w-3xl space-y-6">
        <div className="border-border/70 flex gap-6 border-b pb-2.5">
          {["Threads", "Evolution", "Decisions", "Resurface"].map((label) => (
            <Skeleton key={label} className="h-4 w-16 rounded-sm" />
          ))}
        </div>
        <Skeleton className="h-2.5 w-64 rounded-sm" />
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="space-y-3">
            <Skeleton className="h-5 w-40 rounded-sm" />
            <Skeleton className="h-2.5 w-32 rounded-sm" />
            <Skeleton className="h-3.5 w-full rounded-sm" />
            <Skeleton className="h-3.5 w-4/5 rounded-sm" />
          </div>
        ))}
      </div>
    </div>
  );
}
