import { Button } from "@withink/ui/button";
import { Skeleton } from "@withink/ui/skeleton";
import { Plus } from "lucide-react";

import { PageHeaderSkeleton } from "@/features/app-shell/components/page-loading";

/**
 * Route skeleton for Letters. It matches the loaded page: the same header with
 * a (disabled) New-letter action and one ruled Sealed list, never a card wall.
 */
export default function LettersLoading() {
  return (
    <div className="w-full space-y-10" aria-busy="true">
      <PageHeaderSkeleton
        runningHead="Letters"
        title="Letters to"
        accent="future you."
        description="Write today what you want to read later. Each letter opens on the day you choose — never before."
        action={
          <Button className="h-11 shrink-0 gap-2" disabled>
            <Plus className="h-4 w-4" aria-hidden="true" /> New letter
          </Button>
        }
      />

      <section aria-hidden="true" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <Skeleton className="h-5 w-24 rounded-sm" />
          <Skeleton className="h-4 w-32 rounded-sm" />
        </div>
        <div className="border-border border-t" />
        <ul className="border-border divide-border divide-y border-b">
          {[0, 1, 2].map((index) => (
            <li key={index} className="flex items-center gap-4 py-4">
              <span className="border-border block size-9 shrink-0 rounded-md border" />
              <span className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-1/2 rounded-sm" />
                <Skeleton className="h-3 w-40 rounded-sm" />
              </span>
              <Skeleton className="h-3 w-16 shrink-0 rounded-sm" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
