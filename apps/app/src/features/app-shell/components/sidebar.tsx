"use client";

import * as React from "react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "@withink/ui/theme-toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@withink/ui/tooltip";
import { cn } from "@withink/utils";
import {
  BarChart2,
  Brain,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  History,
  Image,
  LogOut,
  Mail,
  MessageSquare,
  Notebook,
  Search,
  Settings,
  Sparkles,
  Sun,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { isApplePlatform } from "@/lib/keyboard";
import { formatDisplayDate, getLocalDateString } from "@/lib/utils/date";

import { useSignOut } from "../hooks/use-sign-out";
import { UserAvatar } from "./user-avatar";

interface SidebarProps {
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  /** Opens the one global search dialog (Cmd/Ctrl+K does the same). */
  onOpenSearch: () => void;
  user: {
    name: string;
    email: string;
    image?: string | null;
  } | null;
}

type Icon = React.ComponentType<{
  className?: string;
  "aria-hidden"?: boolean;
}>;

interface NavItem {
  label: string;
  /** The register number, set in Spline Mono and hung at the row's right. */
  index: string;
  href: Route;
  icon: Icon;
  active: boolean;
}

/**
 * One entry in the register. The label is the navigation; the number is a
 * quiet contents-page index. The current destination is carried by the
 * typography — full-strength ink, a heavier weight, a gold hairline under the
 * label — and never by a fill, a tick, or a coloured pill.
 */
function RegisterRow({
  item,
  collapsed,
}: {
  item: NavItem;
  collapsed: boolean;
}) {
  const IconComponent = item.icon;

  const link = (
    <Link
      href={item.href}
      aria-current={item.active ? "page" : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        "focus-visible:ring-sidebar-ring group relative flex rounded-md focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
        collapsed
          ? "h-10 w-10 items-center justify-center"
          : "min-h-9 items-baseline justify-between gap-3 py-1.5",
      )}
    >
      {collapsed ? (
        <>
          <IconComponent
            className={cn(
              "h-[1.125rem] w-[1.125rem] transition-colors",
              item.active
                ? "text-foreground"
                : "text-muted-foreground group-hover:text-foreground",
            )}
            aria-hidden={true}
          />
          <span
            aria-hidden="true"
            className={cn(
              "bg-accent absolute bottom-0.5 left-1/2 h-px w-3.5 -translate-x-1/2 transition-transform duration-150 ease-[var(--ease-standard)]",
              item.active ? "scale-x-100" : "scale-x-0",
            )}
          />
        </>
      ) : (
        <>
          <span
            className={cn(
              "relative text-[0.9375rem] leading-5 tracking-[-0.01em] transition-colors",
              item.active
                ? "text-foreground font-medium"
                : "text-muted-foreground group-hover:text-foreground",
            )}
          >
            {item.label}
            <span
              aria-hidden="true"
              className={cn(
                "absolute -bottom-1 left-0 h-px w-full origin-left transition-transform duration-150 ease-[var(--ease-standard)]",
                item.active
                  ? "bg-accent scale-x-100"
                  : "bg-muted-foreground/40 scale-x-0 group-hover:scale-x-100",
              )}
            />
          </span>
          <span
            aria-hidden="true"
            className={cn(
              "font-mono text-[0.625rem] tracking-[0.1em] tabular-nums transition-colors",
              item.active ? "text-accent-text" : "text-muted-foreground",
            )}
          >
            {item.index}
          </span>
        </>
      )}
    </Link>
  );

  if (!collapsed) return link;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  );
}

/** A secondary action in the rail's footer: quiet, smaller, still legible. */
function FooterRow({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const IconComponent = item.icon;

  const link = (
    <Link
      href={item.href}
      aria-current={item.active ? "page" : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        "focus-visible:ring-sidebar-ring group flex rounded-md transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
        collapsed
          ? "h-9 w-10 items-center justify-center"
          : "min-h-8 items-center gap-2.5 text-[0.8125rem]",
        item.active ? "text-foreground" : "text-muted-foreground",
        !collapsed && "hover:text-foreground",
      )}
    >
      <IconComponent
        className={cn(
          "h-4 w-4 shrink-0 transition-colors",
          item.active
            ? "text-accent-text"
            : "text-muted-foreground/60 group-hover:text-foreground",
        )}
        aria-hidden={true}
      />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </Link>
  );

  if (!collapsed) return link;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The register: the navigation is an editorial margin, not a panel. It sits on
 * the page's own paper, separated from the journal by one hairline instead of
 * a border box, and it shares the content column's top baseline. Destinations
 * are numbered like a contents page; the current one is set in full ink with a
 * gold hairline beneath its label.
 *
 * Collapses to a 64px instrument strip of icons. The width is seeded from a
 * cookie by the server, so the first paint is already correct.
 */
export function Sidebar({
  isCollapsed,
  onToggleCollapse,
  onOpenSearch,
  user,
}: SidebarProps) {
  const pathname = usePathname();
  const signOut = useSignOut();
  const [userMenuOpen, setUserMenuOpen] = React.useState(false);
  const userMenuRef = React.useRef<HTMLDivElement>(null);
  const userMenuId = React.useId();
  const triggerId = `${userMenuId}-trigger`;

  const closeUserMenu = React.useCallback(
    (refocus = false) => {
      setUserMenuOpen(false);
      if (refocus) {
        document.getElementById(triggerId)?.focus();
      }
    },
    [triggerId],
  );

  React.useEffect(() => {
    if (!userMenuOpen) return;

    function handleClickOutside(event: MouseEvent | TouchEvent) {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(event.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeUserMenu(true);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [userMenuOpen, closeUserMenu]);

  const primary: NavItem[] = [
    {
      label: "Today",
      index: "01",
      href: ROUTES.APP.DASHBOARD,
      icon: Sun,
      active: pathname === ROUTES.APP.DASHBOARD,
    },
    {
      label: "Entries",
      index: "02",
      href: ROUTES.APP.ENTRIES,
      icon: History,
      active: pathname.startsWith(ROUTES.APP.ENTRIES),
    },
    {
      label: "Flashbacks",
      index: "03",
      href: ROUTES.APP.FLASHBACKS,
      icon: Sparkles,
      active: pathname.startsWith(ROUTES.APP.FLASHBACKS),
    },
    {
      label: "Insights",
      index: "04",
      href: ROUTES.APP.INSIGHTS,
      icon: BarChart2,
      active: pathname.startsWith(ROUTES.APP.INSIGHTS),
    },
    {
      label: "Memory",
      index: "05",
      // Typed routes are generated from `.next/types`; the cast keeps the
      // navigation buildable before the next dev/build regeneration picks up
      // the newly added `/memory` route.
      href: ROUTES.APP.MEMORY as Route,
      icon: Brain,
      active: pathname.startsWith(ROUTES.APP.MEMORY),
    },
  ];

  const library: NavItem[] = [
    {
      label: "Notebooks",
      index: "06",
      href: ROUTES.APP.NOTEBOOKS,
      icon: Notebook,
      active: pathname.startsWith(ROUTES.APP.NOTEBOOKS),
    },
    {
      label: "Letters",
      index: "07",
      href: ROUTES.APP.LETTERS,
      icon: Mail,
      active: pathname.startsWith(ROUTES.APP.LETTERS),
    },
    {
      label: "Media",
      index: "08",
      href: ROUTES.APP.MEDIA,
      icon: Image,
      active: pathname.startsWith(ROUTES.APP.MEDIA),
    },
  ];

  const footer: NavItem[] = [
    {
      label: "Settings",
      index: "09",
      href: ROUTES.APP.SETTINGS,
      icon: Settings,
      active: pathname.startsWith(ROUTES.APP.SETTINGS),
    },
    {
      label: "Feedback",
      index: "10",
      href: ROUTES.APP.FEEDBACK,
      icon: MessageSquare,
      active: pathname.startsWith(ROUTES.APP.FEEDBACK),
    },
  ];

  const today = formatDisplayDate(getLocalDateString(), {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  const searchButton = (
    <button
      type="button"
      onClick={onOpenSearch}
      aria-label="Search entries"
      className={cn(
        "focus-visible:ring-sidebar-ring group cursor-pointer rounded-md transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
        isCollapsed
          ? "text-muted-foreground hover:text-foreground flex h-10 w-10 items-center justify-center"
          : "border-border hover:border-foreground/30 mt-7 flex w-full items-center gap-2.5 border-b pb-2.5 text-left",
      )}
    >
      <Search
        className={cn(
          "h-4 w-4 shrink-0 transition-colors",
          isCollapsed
            ? "text-muted-foreground group-hover:text-foreground"
            : "text-muted-foreground/70",
        )}
        aria-hidden="true"
      />
      {!isCollapsed && (
        <>
          <span className="text-muted-foreground group-hover:text-foreground flex-1 text-[0.875rem] transition-colors">
            Search
          </span>
          <kbd className="text-muted-foreground font-mono text-[0.625rem] tracking-[0.06em]">
            {isApplePlatform() ? "⌘K" : "Ctrl K"}
          </kbd>
        </>
      )}
    </button>
  );

  return (
    <TooltipProvider delayDuration={300}>
      <aside
        aria-label="Journal navigation"
        className="border-border/70 z-30 hidden h-full shrink-0 flex-col border-r transition-[width] duration-200 ease-[var(--ease-standard)] motion-reduce:transition-none md:flex"
        style={{ width: "var(--rail-w, 232px)" }}
      >
        <div
          className={cn(
            "flex shrink-0 pt-10",
            isCollapsed
              ? "flex-col items-center px-0"
              : "items-start justify-between gap-2 px-7",
          )}
        >
          <Link
            href={ROUTES.APP.DASHBOARD}
            className="focus-visible:ring-sidebar-ring rounded-md focus-visible:ring-2 focus-visible:ring-offset-4 focus-visible:outline-none"
            aria-label="withink. home"
          >
            <span
              className={cn(
                "text-foreground font-serif leading-none font-medium tracking-[-0.045em]",
                isCollapsed ? "text-xl" : "text-[1.375rem]",
              )}
            >
              {isCollapsed ? "w" : "withink"}
              <span className="text-accent">.</span>
            </span>
          </Link>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={
              isCollapsed ? "Expand navigation" : "Collapse navigation"
            }
            className={cn(
              "text-muted-foreground/60 hover:text-foreground focus-visible:ring-sidebar-ring inline-flex cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
              isCollapsed
                ? "mt-3 h-8 w-8"
                : "hover:bg-secondary/60 -mt-1 h-8 w-8",
            )}
          >
            {isCollapsed ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {!isCollapsed && (
          <div className="mt-3 flex items-center gap-2 px-7">
            <span aria-hidden="true" className="bg-tick/80 h-px w-4" />
            <time
              dateTime={getLocalDateString()}
              className="text-readout text-muted-foreground"
              suppressHydrationWarning
            >
              {today}
            </time>
          </div>
        )}

        <div className={cn(isCollapsed ? "mt-6 flex justify-center" : "px-7")}>
          {isCollapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>{searchButton}</TooltipTrigger>
              <TooltipContent side="right">Search</TooltipContent>
            </Tooltip>
          ) : (
            searchButton
          )}
        </div>

        <nav
          className={cn(
            "no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto",
            isCollapsed ? "mt-5 items-center" : "mt-8 px-7",
          )}
          aria-label="Sections"
        >
          <ul
            className={cn(
              "flex flex-col",
              isCollapsed ? "items-center gap-1.5" : "w-full gap-1",
            )}
          >
            {primary.map((item) => (
              <li
                key={item.label}
                className={isCollapsed ? undefined : "w-full"}
              >
                <RegisterRow item={item} collapsed={isCollapsed} />
              </li>
            ))}
          </ul>

          <span
            aria-hidden="true"
            className={cn(
              "bg-border block h-px",
              isCollapsed ? "my-3 w-5" : "my-6 w-6",
            )}
          />

          {!isCollapsed && (
            <p className="text-readout text-muted-foreground mb-1.5">Library</p>
          )}

          <ul
            className={cn(
              "flex flex-col",
              isCollapsed ? "items-center gap-1.5" : "w-full gap-1",
            )}
          >
            {library.map((item) => (
              <li
                key={item.label}
                className={isCollapsed ? undefined : "w-full"}
              >
                <RegisterRow item={item} collapsed={isCollapsed} />
              </li>
            ))}
          </ul>
        </nav>

        <div
          className={cn(
            "border-border/70 mt-auto shrink-0 border-t pt-3",
            isCollapsed ? "flex flex-col items-center px-0 pb-4" : "px-7 pb-5",
          )}
        >
          <ul
            className={cn(
              "flex flex-col",
              isCollapsed ? "items-center gap-0.5" : "w-full gap-0.5",
            )}
          >
            {footer.map((item) => (
              <li
                key={item.label}
                className={isCollapsed ? undefined : "w-full"}
              >
                <FooterRow item={item} collapsed={isCollapsed} />
              </li>
            ))}
          </ul>

          <div
            className={cn(
              "relative",
              isCollapsed ? "mt-2" : "border-border/70 mt-3 border-t pt-3",
            )}
            ref={userMenuRef}
          >
            <button
              id={triggerId}
              type="button"
              onClick={() => setUserMenuOpen((open) => !open)}
              aria-expanded={userMenuOpen}
              aria-haspopup="menu"
              aria-label={
                isCollapsed ? `${user?.name ?? "Account"} menu` : undefined
              }
              className={cn(
                "focus-visible:ring-sidebar-ring flex cursor-pointer rounded-md text-left transition-colors hover:bg-black/[0.03] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none dark:hover:bg-white/[0.04]",
                isCollapsed
                  ? "h-10 w-10 items-center justify-center"
                  : "w-full items-center gap-2.5 py-1.5",
              )}
            >
              <UserAvatar user={user} className="h-7 w-7 text-[0.625rem]" />
              {!isCollapsed && (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="text-foreground block truncate text-[0.8125rem] font-medium">
                      {user?.name ?? "Your account"}
                    </span>
                    <span className="text-muted-foreground block truncate text-[0.6875rem]">
                      {user?.email}
                    </span>
                  </span>
                  <ChevronDown
                    className={cn(
                      "text-muted-foreground/60 h-3.5 w-3.5 shrink-0 transition-transform duration-150",
                      userMenuOpen && "rotate-180",
                    )}
                    aria-hidden="true"
                  />
                </>
              )}
            </button>

            {userMenuOpen && (
              <div
                role="menu"
                aria-labelledby={triggerId}
                className={cn(
                  "border-border bg-popover text-popover-foreground surface-in absolute bottom-full z-50 mb-2 rounded-lg border p-1.5 shadow-lg",
                  isCollapsed ? "left-0 w-56" : "inset-x-0",
                )}
              >
                <Link
                  href={ROUTES.APP.SETTINGS}
                  role="menuitem"
                  onClick={() => closeUserMenu()}
                  className="hover:bg-secondary focus-visible:ring-ring flex min-h-10 items-center gap-2 rounded-md px-2.5 text-[0.8125rem] transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  <Settings className="h-4 w-4" aria-hidden="true" />
                  Settings
                </Link>
                <div className="hover:bg-secondary flex min-h-10 items-center justify-between gap-2 rounded-md px-2.5">
                  <span className="text-[0.8125rem]">Appearance</span>
                  <ThemeToggle />
                </div>
                <div className="bg-border my-1 h-px" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeUserMenu();
                    void signOut();
                  }}
                  className="text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-ring flex min-h-10 w-full items-center gap-2 rounded-md px-2.5 text-left text-[0.8125rem] transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>
    </TooltipProvider>
  );
}
