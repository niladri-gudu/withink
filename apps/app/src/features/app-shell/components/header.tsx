"use client";

import type { Route } from "next";
import Link from "next/link";
import { ThemeToggle } from "@withink/ui/theme-toggle";
import { Search } from "lucide-react";

import { ROUTES } from "@/constants/routes";

/**
 * Mobile masthead: the wordmark and the diary's search entry point. Writing
 * lives in the lifted dock action, so this header no longer duplicates it.
 */
export function Header() {
  return (
    <header className="border-border/80 bg-background/92 sticky top-0 z-20 flex h-14 items-center justify-between border-b px-4 backdrop-blur-md select-none sm:px-6 md:hidden">
      <span className="text-foreground font-serif text-xl font-medium tracking-[-0.04em]">
        withink<span className="text-accent">.</span>
      </span>

      <div className="flex items-center gap-1">
        <Link
          href={`${ROUTES.APP.ENTRIES}#entry-search` as Route}
          aria-label="Search entries"
          className="text-foreground hover:bg-secondary focus-visible:ring-ring inline-flex h-11 w-11 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <Search className="h-[1.15rem] w-[1.15rem]" aria-hidden="true" />
        </Link>
        <ThemeToggle />
      </div>
    </header>
  );
}
