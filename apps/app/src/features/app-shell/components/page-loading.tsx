/**
 * Standard page container used by every route skeleton, matching the real
 * pages' max-width, padding, and vertical rhythm so loading occupies the same
 * footprint as the loaded content.
 *
 * No entrance animation here: the route skeleton and the page underneath it
 * would otherwise fade twice, and the design allows one authored moment per
 * screen (see DESIGN.md → Motion).
 */
export function PageLoadingShell({ children }: { children: React.ReactNode }) {
  return <div className="w-full space-y-8">{children}</div>;
}

interface PageHeaderSkeletonProps {
  /** The section name, carried as a quiet trailing token in the readout. */
  runningHead: string;
  title: string;
  accent: string;
  description: string;
  /** A quiet italic line under the description, mirroring `PageHeader`. */
  note?: string;
  /** Optional action area, right of the title block. */
  action?: React.ReactNode;
  /**
   * When provided, real readout text replaces the placeholder bar — useful on
   * routes whose header copy is known at build time.
   */
  readout?: string;
}

/**
 * The route-level twin of `PageHeader`: same title/description/hairline
 * structure, but the date readout is a placeholder instead of `new Date()`.
 * Route skeletons prerender at build time, so they must not read wall-clock
 * time. Use this in `loading.tsx` files.
 */
export function PageHeaderSkeleton({
  runningHead,
  title,
  accent,
  description,
  note,
  action,
  readout,
}: PageHeaderSkeletonProps) {
  return (
    <header className="space-y-5">
      <div className="border-border flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b pb-6">
        <div className="min-w-0 space-y-2">
          <h1 className="text-h1 text-foreground">
            {title}{" "}
            <span className="text-accent-text font-normal italic">
              {accent}
            </span>
          </h1>
          <p className="text-body text-muted-foreground max-w-[62ch]">
            {description}
          </p>
          {note && <p className="text-hand text-muted-foreground">{note}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>

      <div className="text-readout text-muted-foreground flex items-center gap-3">
        <span aria-hidden="true" className="bg-accent h-px w-7" />
        {readout ? (
          <span className="truncate">{readout}</span>
        ) : (
          <>
            <span className="bg-muted h-3 w-56 rounded-sm" aria-hidden="true" />
            <span aria-hidden="true">/</span>
            <span>{runningHead}</span>
          </>
        )}
      </div>
    </header>
  );
}

/**
 * Renders a page's real title immediately (it needs no data), grounding the
 * skeleton with a genuine sense of place. Thin wrapper over
 * `PageHeaderSkeleton` so there is only one header markup to maintain.
 */
export function PageLoadingHeader({
  runningHead,
  eyebrow,
  title,
  accent,
  description,
  action,
}: {
  runningHead: string;
  eyebrow: string;
  title: string;
  accent: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <PageHeaderSkeleton
      runningHead={runningHead}
      title={title}
      accent={accent}
      description={description}
      note={eyebrow}
      action={action}
      readout={`${runningHead} / opening the page…`}
    />
  );
}
