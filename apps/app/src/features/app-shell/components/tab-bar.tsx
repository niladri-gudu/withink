"use client";

import * as React from "react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@withink/ui/sheet";
import { ThemeToggle } from "@withink/ui/theme-toggle";
import { cn } from "@withink/utils";
import {
  BarChart2,
  Brain,
  Ellipsis,
  History,
  Image as ImageIcon,
  LogOut,
  Mail as MailIcon,
  MessageSquare,
  Notebook as NotebookIcon,
  PenLine,
  Search,
  Settings,
  Sparkles,
  Sun,
  type LucideIcon,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { formatDisplayDate, getLocalDateString } from "@/lib/utils/date";
import { ConfirmDialog } from "@/components/confirm-dialog";

import { useSignOut } from "../hooks/use-sign-out";
import { UserAvatar } from "./user-avatar";

interface TabBarProps {
  user: {
    name: string;
    email: string;
    image?: string | null;
  } | null;
}

const tabs = [
  {
    label: "Today",
    href: ROUTES.APP.DASHBOARD,
    icon: Sun,
    isActive: (pathname: string) => pathname === ROUTES.APP.DASHBOARD,
  },
  {
    label: "Entries",
    href: ROUTES.APP.ENTRIES,
    icon: History,
    isActive: (pathname: string) => pathname.startsWith(ROUTES.APP.ENTRIES),
  },
  {
    label: "Insights",
    href: ROUTES.APP.INSIGHTS,
    icon: BarChart2,
    isActive: (pathname: string) => pathname.startsWith(ROUTES.APP.INSIGHTS),
  },
] as const;

interface MoreItem {
  label: string;
  href: Route;
  /** Route prefix used to mark the section active (Search uses Entries). */
  path: string;
  icon: LucideIcon;
  /** Search is an entry point, not a section of its own. */
  search?: boolean;
}

interface MoreGroup {
  title: string;
  items: MoreItem[];
}

const moreGroups: MoreGroup[] = [
  {
    title: "Library",
    items: [
      {
        label: "Notebooks",
        href: ROUTES.APP.NOTEBOOKS,
        path: ROUTES.APP.NOTEBOOKS,
        icon: NotebookIcon,
      },
      {
        label: "Letters",
        href: ROUTES.APP.LETTERS,
        path: ROUTES.APP.LETTERS,
        icon: MailIcon,
      },
      {
        label: "Media",
        href: ROUTES.APP.MEDIA,
        path: ROUTES.APP.MEDIA,
        icon: ImageIcon,
      },
    ],
  },
  {
    title: "Discover",
    items: [
      {
        label: "Flashbacks",
        href: ROUTES.APP.FLASHBACKS,
        path: ROUTES.APP.FLASHBACKS,
        icon: Sparkles,
      },
      {
        label: "Memory",
        href: ROUTES.APP.MEMORY as Route,
        path: ROUTES.APP.MEMORY,
        icon: Brain,
      },
      {
        label: "Search",
        href: `${ROUTES.APP.ENTRIES}#entry-search` as Route,
        path: ROUTES.APP.ENTRIES,
        icon: Search,
        search: true,
      },
    ],
  },
  {
    title: "Account",
    items: [
      {
        label: "Settings",
        href: ROUTES.APP.SETTINGS,
        path: ROUTES.APP.SETTINGS,
        icon: Settings,
      },
      {
        label: "Feedback",
        href: ROUTES.APP.FEEDBACK,
        path: ROUTES.APP.FEEDBACK,
        icon: MessageSquare,
      },
    ],
  },
];

/**
 * The mobile dock: four destinations and one lifted Write action. More opens
 * a bottom sheet so the bar never exceeds five targets; its sections are
 * grouped and the More tab lights up when you are inside one.
 */
export function TabBar({ user }: TabBarProps) {
  const pathname = usePathname();
  const signOut = useSignOut();
  const [moreOpen, setMoreOpen] = React.useState(false);
  // Signing out tears down the local master key. A misplaced thumb must not
  // do that in one tap, especially beside the theme toggle.
  const [signOutOpen, setSignOutOpen] = React.useState(false);
  const [signOutPending, setSignOutPending] = React.useState(false);
  const today = getLocalDateString();

  const confirmSignOut = async () => {
    setSignOutPending(true);
    try {
      await signOut();
    } finally {
      setSignOutPending(false);
      setSignOutOpen(false);
    }
  };

  const moreActive = moreGroups.some((group) =>
    group.items.some((item) => !item.search && pathname.startsWith(item.path)),
  );

  return (
    <>
      <nav
        aria-label="Journal navigation"
        className="border-border/80 bg-background/95 fixed inset-x-0 bottom-0 z-[60] border-t pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        <div className="grid h-16 grid-cols-5 items-end px-1">
          {tabs.slice(0, 2).map((tab) => {
            const active = tab.isActive(pathname);
            return (
              <Link
                key={tab.label}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-visible:ring-ring flex h-16 flex-col items-center justify-center gap-1 rounded-md text-[0.625rem] font-semibold tracking-[0.04em] transition-colors focus-visible:ring-2 focus-visible:outline-none",
                  active ? "text-foreground" : "text-muted-foreground",
                )}
              >
                <tab.icon
                  className={cn("h-5 w-5", active && "text-accent")}
                  aria-hidden="true"
                />
                {tab.label}
              </Link>
            );
          })}

          <div className="flex h-16 items-end justify-center">
            <Link
              href={ROUTES.APP.ENTRY(today) as Route}
              aria-label="Write today's entry"
              className="bg-accent text-accent-foreground ring-background focus-visible:ring-ring -mb-5 flex h-14 w-14 items-center justify-center rounded-full shadow-[0_10px_24px_-8px_rgba(0,0,0,0.45)] ring-4 transition-transform focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95"
            >
              <PenLine className="h-5 w-5" aria-hidden="true" />
            </Link>
          </div>

          {tabs.slice(2).map((tab) => {
            const active = tab.isActive(pathname);
            return (
              <Link
                key={tab.label}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-visible:ring-ring flex h-16 flex-col items-center justify-center gap-1 rounded-md text-[0.625rem] font-semibold tracking-[0.04em] transition-colors focus-visible:ring-2 focus-visible:outline-none",
                  active ? "text-foreground" : "text-muted-foreground",
                )}
              >
                <tab.icon
                  className={cn("h-5 w-5", active && "text-accent")}
                  aria-hidden="true"
                />
                {tab.label}
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            className={cn(
              "focus-visible:ring-ring flex h-16 flex-col items-center justify-center gap-1 rounded-md text-[0.625rem] font-semibold tracking-[0.04em] transition-colors focus-visible:ring-2 focus-visible:outline-none",
              moreActive ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <Ellipsis
              className={cn("h-5 w-5", moreActive && "text-accent")}
              aria-hidden="true"
            />
            More
          </button>
        </div>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="max-h-[86dvh]">
          <SheetHeader>
            <SheetTitle>More</SheetTitle>
            <SheetDescription>
              {formatDisplayDate(today, {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
            </SheetDescription>
          </SheetHeader>

          <nav className="mt-4 space-y-5" aria-label="More sections">
            {moreGroups.map((group) => (
              <section key={group.title} aria-label={group.title}>
                <h3 className="text-readout text-muted-foreground mb-2">
                  {group.title}
                </h3>
                <ul className="grid grid-cols-2 gap-2">
                  {group.items.map((item) => {
                    const active =
                      !item.search && pathname.startsWith(item.path);
                    return (
                      <li key={item.label}>
                        <Link
                          href={item.href}
                          onClick={() => setMoreOpen(false)}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "focus-visible:ring-ring flex min-h-14 items-center gap-2.5 rounded-lg border px-3 transition-colors focus-visible:ring-2 focus-visible:outline-none",
                            active
                              ? "border-accent/60 bg-accent-soft/40 text-foreground"
                              : "border-border hover:border-accent/60 hover:bg-accent-soft/40",
                          )}
                        >
                          <item.icon
                            className="text-accent-text h-4 w-4 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="text-body-small font-medium">
                            {item.label}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </nav>

          <div className="border-border mt-5 flex items-center justify-between gap-3 border-t pt-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <UserAvatar user={user} className="h-8 w-8 text-[0.65rem]" />
              <span className="min-w-0">
                <span className="block truncate text-[0.8125rem] font-medium">
                  {user?.name ?? "Your account"}
                </span>
                <span className="text-muted-foreground block truncate text-[0.6875rem]">
                  {user?.email}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-1">
              <ThemeToggle />
              <button
                type="button"
                onClick={() => setSignOutOpen(true)}
                aria-label="Sign out"
                className="text-muted-foreground hover:text-foreground hover:bg-secondary focus-visible:ring-ring inline-flex h-11 w-11 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        title="Sign out of your diary?"
        description="Your journal stays encrypted and backed up. You will need your sign-in password — and this device may ask for your Diary Password again — to return."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        pending={signOutPending}
        onConfirm={() => void confirmSignOut()}
      />
    </>
  );
}
