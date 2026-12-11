import { Skeleton } from "@withink/ui/skeleton";

/**
 * Lightweight placeholder shown while the editor shell/route streams in.
 * Mirrors the fullscreen `/entries/[date]` observation page — quiet top row
 * (back · date · save state · count · focus), title, mood row, a short rule,
 * body at reading measure, floating toolbar silhouette — so the fallback
 * occupies the same footprint as the loaded editor and never lurches.
 */
export function EditorSkeleton() {
  return (
    <div className="relative flex min-h-full w-full flex-col">
      {/* Quiet top row */}
      <div className="bg-background/92 sticky top-0 z-20 w-full backdrop-blur-md">
        <div className="border-border/50 mx-auto flex h-12 w-full max-w-[calc(var(--reading-width)+11rem)] items-center gap-2 border-b px-3 sm:px-5">
          <Skeleton className="h-9 w-9 shrink-0 rounded-md" />
          <Skeleton className="h-11 w-11 shrink-0 rounded-md md:h-9 md:w-9" />
          <Skeleton className="h-2.5 w-10" />
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-11 w-11 shrink-0 rounded-md md:h-9 md:w-9" />
          <div className="flex-1" />
          <Skeleton className="h-2.5 w-20" />
          <Skeleton className="h-9 w-9 shrink-0 rounded-md" />
        </div>
      </div>

      <main
        className="mx-auto w-full flex-grow px-5 pt-8 pb-[32vh] sm:px-8 sm:pt-12"
        style={{ maxWidth: "calc(var(--reading-width) + 4rem)" }}
      >
        {/* Title */}
        <Skeleton className="mb-4 h-9 w-2/3 max-w-sm sm:h-11" />

        {/* Mood row (44px targets) */}
        <div className="mb-3 flex items-center gap-0.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-11 w-11 rounded-md" />
          ))}
        </div>

        <div className="bg-border h-px w-8" aria-hidden="true" />

        {/* Writing body at reading rhythm */}
        <div className="mt-10 space-y-[calc(var(--journal-size)*0.7)]">
          {[100, 94, 97, 88, 100, 92, 96, 70].map((w, i) => (
            <Skeleton key={i} className="h-4" style={{ width: `${w}%` }} />
          ))}
        </div>
      </main>

      {/* Toolbar silhouette — vanishes the moment real chrome mounts */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-2 sm:px-4">
        <div className="border-border/80 bg-card/92 flex h-12 items-center gap-1 rounded-xl border px-2 backdrop-blur-md">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-6 w-6 rounded-md" />
          ))}
        </div>
      </div>
    </div>
  );
}
