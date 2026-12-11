import { Skeleton } from "@withink/ui/skeleton";

/**
 * First-paint fallback for the app shell. It mirrors the inset meridian rail,
 * masthead, content measure and mobile dock so opening the app never starts
 * from a blank or shifting screen. `collapsed` comes from the rail cookie, so
 * the fallback and the real shell agree from the first frame.
 */
export function AppShellSkeleton({
  collapsed = false,
}: {
  collapsed?: boolean;
}) {
  return (
    <div
      className="bg-background mx-auto flex h-dvh w-full max-w-[1600px] overflow-hidden"
      aria-busy="true"
      aria-label="Opening Withink"
    >
      <a
        href="#main-content"
        className="focus:bg-background focus:text-foreground focus:border-border focus:ring-ring sr-only text-sm font-medium focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-9999 focus:rounded-md focus:border focus:px-4 focus:py-2 focus:shadow-lg focus:ring-2 focus:ring-offset-2 focus:outline-none"
      >
        Skip to main content
      </a>

      {/* The register: an edge-hung margin with one hairline, exactly like
          the real rail, so the first frame does not shift when it arrives. */}
      <aside
        className="border-border/70 hidden h-full shrink-0 flex-col border-r md:flex"
        style={{ width: collapsed ? "64px" : "232px" }}
      >
        <div
          className={
            collapsed
              ? "flex flex-col items-center pt-10"
              : "flex items-start justify-between px-7 pt-10"
          }
        >
          <Skeleton className={collapsed ? "h-6 w-6" : "h-6 w-24"} />
          {!collapsed && <Skeleton className="h-7 w-7 rounded-md" />}
        </div>

        {!collapsed && (
          <div className="px-7 pt-3">
            <Skeleton className="h-3 w-20" />
          </div>
        )}

        <div className={collapsed ? "mt-6 flex justify-center" : "px-7 pt-7"}>
          <Skeleton
            className={collapsed ? "h-10 w-10 rounded-md" : "h-8 w-full"}
          />
        </div>

        <div
          className={
            collapsed
              ? "mt-5 flex flex-col items-center gap-1.5"
              : "mt-8 space-y-1 px-7"
          }
        >
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton
              key={index}
              className={collapsed ? "h-10 w-10 rounded-md" : "h-9 w-full"}
            />
          ))}
        </div>

        {!collapsed && (
          <div className="px-7 pt-6 pb-2">
            <Skeleton className="h-3 w-14" />
          </div>
        )}

        <div
          className={
            collapsed
              ? "mt-3 flex flex-col items-center gap-1.5"
              : "space-y-1 px-7"
          }
        >
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton
              key={index}
              className={collapsed ? "h-10 w-10 rounded-md" : "h-9 w-full"}
            />
          ))}
        </div>

        <div
          className={
            collapsed
              ? "border-border/70 mt-auto flex flex-col items-center gap-2 border-t pt-3 pb-4"
              : "border-border/70 mt-auto border-t px-7 pt-3 pb-5"
          }
        >
          <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
          {!collapsed && (
            <div className="mt-1 space-y-1.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-2.5 w-28" />
            </div>
          )}
        </div>
      </aside>

      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="border-border/80 flex h-14 items-center justify-between border-b px-4 md:hidden">
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-8 w-8 rounded-md" />
        </div>

        <main
          id="main-content"
          tabIndex={-1}
          className="no-scrollbar flex flex-1 flex-col overflow-y-auto focus:outline-none"
        >
          <div className="mx-auto w-full max-w-5xl flex-1 px-5 pt-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-6 md:py-10 lg:px-10">
            <div className="space-y-8">
              <div className="space-y-3 border-b pb-6">
                <Skeleton className="h-9 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </div>
              <div className="flex items-center gap-3">
                <Skeleton className="h-px w-7" />
                <Skeleton className="h-3 w-40" />
              </div>
              <Skeleton className="h-64 w-full rounded-lg" />
              <div className="grid gap-4 md:grid-cols-2">
                {Array.from({ length: 2 }).map((_, index) => (
                  <Skeleton key={index} className="h-20 rounded-lg" />
                ))}
              </div>
            </div>
          </div>
        </main>

        <div className="border-border/80 bg-background/95 fixed inset-x-0 bottom-0 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden">
          <div className="grid h-16 grid-cols-5 items-end px-1">
            {Array.from({ length: 2 }).map((_, index) => (
              <div
                key={index}
                className="flex h-16 items-center justify-center"
              >
                <Skeleton className="h-9 w-10" />
              </div>
            ))}
            <div className="flex h-16 items-end justify-center">
              <Skeleton className="-mb-5 h-14 w-14 rounded-full" />
            </div>
            {Array.from({ length: 2 }).map((_, index) => (
              <div
                key={index}
                className="flex h-16 items-center justify-center"
              >
                <Skeleton className="h-9 w-10" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
