import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { Button } from "@withink/ui/button";

import { Wordmark } from "@/components/brand-mark";
import {
  FOOTER_COLUMNS,
  SOCIAL_LINKS,
  SUPPORT_EMAIL,
} from "@/config/site";

import { CurrentYear } from "./current-year";

const columnLink =
  "text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex min-h-11 items-center text-body-small transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none";

interface SiteFooterProps {
  /** Where "Open your journal" goes (register, or the app when signed in). */
  ctaHref: string;
  /**
   * Optional closure drawn at the top of the footer (the landing page's final
   * call to action). Interior pages omit it and close on the link columns.
   */
  finale?: ReactNode;
}

/**
 * The substantial observatory footer: the wordmark and a short statement, real
 * link columns, and a baseline readout of legal links and contact.
 */
export function SiteFooter({ ctaHref, finale }: SiteFooterProps) {
  return (
    <footer className="border-border relative border-t">
      <div
        aria-hidden="true"
        className="almanac-field pointer-events-none absolute inset-0 opacity-60"
      />

      {finale ? <div className="relative">{finale}</div> : null}

      <div className="relative mx-auto w-full max-w-6xl px-4 pt-14 sm:px-6">
        <div className="grid gap-10 pb-12 md:grid-cols-[1.4fr_repeat(3,minmax(0,0.7fr))]">
          <div className="space-y-4">
            <Link
              href="/"
              aria-label="withink. home"
              className="focus-visible:ring-ring inline-flex rounded-sm focus-visible:ring-2 focus-visible:ring-offset-4 focus-visible:outline-none"
            >
              <Wordmark />
            </Link>
            <p className="text-muted-foreground text-body-small max-w-[34ch]">
              A private journal for the days of your life — one entry a day,
              encrypted on your device.
            </p>
            <Button asChild className="bg-accent text-accent-foreground hover:bg-accent/90 h-11">
              <a href={ctaHref}>Open your journal</a>
            </Button>
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <nav key={column.title} aria-label={column.title}>
              <p
                aria-hidden="true"
                className="text-readout text-muted-foreground mb-2 block"
              >
                {column.title}
              </p>
              <ul className="flex flex-col">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className={columnLink}>
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="border-border flex flex-col gap-4 border-t py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-readout text-muted-foreground">
            ©{" "}
            <Suspense fallback="—">
              <CurrentYear />
            </Suspense>{" "}
            withink. All rights reserved.
          </p>

          <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className={columnLink}
            >
              {SUPPORT_EMAIL}
            </a>
            <span aria-hidden="true" className="text-tick px-1">
              /
            </span>
            <a
              href={SOCIAL_LINKS.x}
              target="_blank"
              rel="noopener noreferrer"
              className={columnLink}
            >
              X
              <ArrowUpRight aria-hidden="true" className="ml-0.5 h-3 w-3" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            <span aria-hidden="true" className="text-tick px-1">
              /
            </span>
            <a
              href={SOCIAL_LINKS.github}
              target="_blank"
              rel="noopener noreferrer"
              className={columnLink}
            >
              GitHub
              <ArrowUpRight aria-hidden="true" className="ml-0.5 h-3 w-3" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
