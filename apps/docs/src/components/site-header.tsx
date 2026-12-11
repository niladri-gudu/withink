"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Menu, X } from "lucide-react";

import { Button } from "@withink/ui/button";
import { IconButton } from "@withink/ui/icon-button";
import { ThemeToggle } from "@withink/ui/theme-toggle";
import { cn } from "@withink/utils";

import { Wordmark } from "@/components/brand-mark";
import { PRIMARY_NAV } from "@/config/site";

const desktopLink =
  "text-muted-foreground hover:text-foreground focus-visible:ring-ring relative inline-flex min-h-11 items-center px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none";
const drawerLink =
  "hover:bg-secondary focus-visible:ring-ring flex min-h-12 items-center justify-between gap-4 rounded-md px-3 text-base font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none";

interface SiteHeaderProps {
  /** Where the primary CTA goes (register, or the app when signed in). */
  ctaHref: string;
  /**
   * When true the visitor already has a session; the header keeps the same
   * label and destination target either way, so this is only a hint.
   */
  hasSession?: boolean;
}

/**
 * The sticky observatory header: wordmark, a hairline-ruled nav that marks the
 * current destination with a gold tick, the theme toggle, and the primary CTA.
 * Below the lg breakpoint the nav folds into a keyboard-usable drawer.
 */
export function SiteHeader({ ctaHref }: SiteHeaderProps) {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const panelId = React.useId();
  const toggleRef = React.useRef<HTMLButtonElement>(null);

  // Close the drawer whenever the route changes. Adjusting state during
  // render on a changed prop is React's recommended pattern (no effect pass).
  const [openedAt, setOpenedAt] = React.useState(pathname);
  if (pathname !== openedAt) {
    setOpenedAt(pathname);
    setOpen(false);
  }

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  // Both paths land in the journal; the wording stays constant so the header
  // never swaps labels underneath a visitor (avoiding any layout shift).
  const ctaLabel = "Open your journal";

  return (
    <header className="border-border/80 bg-background/85 supports-[backdrop-filter]:bg-background/70 sticky top-0 z-40 border-b pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="/"
          aria-label="withink. home"
          className="focus-visible:ring-ring rounded-sm focus-visible:ring-2 focus-visible:ring-offset-4 focus-visible:outline-none"
        >
          <Wordmark />
        </Link>

        <div className="flex items-center gap-1 sm:gap-2">
          <nav aria-label="Primary" className="hidden lg:block">
            <ul className="flex items-center gap-0.5">
              {PRIMARY_NAV.map((item) => {
                const active = isActive(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(desktopLink, active && "text-foreground")}
                    >
                      {item.label}
                      <span
                        aria-hidden="true"
                        className={cn(
                          "bg-accent absolute inset-x-3 -bottom-px h-0.5 rounded-full transition-opacity",
                          active ? "opacity-100" : "opacity-0",
                        )}
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <span
            aria-hidden="true"
            className="bg-border mx-1 hidden h-5 w-px lg:block"
          />

          <ThemeToggle />

          <Button
            asChild
            className="bg-accent text-accent-foreground hover:bg-accent/90 hidden h-11 sm:inline-flex"
          >
            <a href={ctaHref}>
              {ctaLabel}
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </a>
          </Button>

          <IconButton
            ref={toggleRef}
            type="button"
            variant="ghost"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((value) => !value)}
            className="lg:hidden"
          >
            {open ? (
              <X aria-hidden="true" className="h-5 w-5" />
            ) : (
              <Menu aria-hidden="true" className="h-5 w-5" />
            )}
          </IconButton>
        </div>
      </div>

      <div
        id={panelId}
        className={cn(
          "border-border/80 bg-background lg:hidden",
          open ? "block border-t" : "hidden",
        )}
      >
        <nav aria-label="Primary menu" className="px-3 py-3">
          <ul className="flex flex-col gap-0.5">
            {PRIMARY_NAV.map((item) => {
              const active = isActive(item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={cn(drawerLink, active && "bg-secondary")}
                  >
                    {item.label}
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="bg-accent h-1.5 w-1.5 rounded-full"
                      />
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
          <Button asChild className="bg-accent text-accent-foreground hover:bg-accent/90 mt-3 h-12 w-full sm:hidden">
            <a href={ctaHref} onClick={() => setOpen(false)}>
              {ctaLabel}
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </a>
          </Button>
        </nav>
      </div>
    </header>
  );
}
