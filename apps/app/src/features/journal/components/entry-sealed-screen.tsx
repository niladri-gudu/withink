import Link from "next/link";
import { Button } from "@withink/ui/button";

import { ROUTES } from "@/constants/routes";

/**
 * The grace-period firewall's "can't write here" screen. Shared by the
 * server-side legacy branch and the client-side encrypted gate so both show
 * identical copy.
 */
export function EntrySealedScreen({
  isFuture,
  today,
}: {
  isFuture: boolean;
  today: string;
}) {
  return (
    <div className="mx-auto flex min-h-[75vh] max-w-md flex-1 flex-col items-center justify-center px-6 py-20 text-center select-none">
      <div className="space-y-4">
        <p className="text-muted-foreground/70 font-hand text-xl">
          {isFuture
            ? "this day hasn't arrived yet"
            : "the ink has dried on this page"}
        </p>
        <h1 className="text-foreground font-serif text-4xl leading-none font-bold tracking-tight sm:text-5xl">
          {isFuture ? "The Future is" : "The Archive is"} <br />
          <span className="text-accent-text font-normal">
            {isFuture ? "unwritten." : "sealed."}
          </span>
        </h1>
      </div>

      <div className="mt-8 space-y-8">
        <p className="text-muted-foreground font-serif text-sm leading-relaxed">
          {isFuture
            ? "This day hasn't arrived in your diary yet. Patience is a form of ink."
            : "The ink for this day has already dried. Historical creation protocol is disabled."}
        </p>

        <div className="space-y-4 pt-4">
          <Button asChild className="h-11 w-full cursor-pointer">
            <Link href={`${ROUTES.APP.ENTRY(today)}?today=${today}` as never}>
              Return to Present
            </Link>
          </Button>

          <Link
            href={ROUTES.APP.DASHBOARD}
            className="text-muted-foreground hover:text-foreground block cursor-pointer font-serif text-xs tracking-[0.15em] uppercase transition-colors"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
