/**
 * Desktop rail preference. The cookie is the boot-time source of truth: the
 * server layout reads it and paints the correct width on the first frame, so a
 * writer who collapsed the rail never sees it snap open after hydration.
 *
 * The legacy localStorage key is kept only to adopt an existing preference
 * once (see `AppShell`); new writes go to both.
 */
export const SIDEBAR_COOKIE_NAME = "withink_rail";
export const SIDEBAR_STORAGE_KEY = "withink_sidebar_collapsed";
export const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function parseSidebarCollapsed(value: string | undefined): boolean {
  return value === "collapsed";
}

export function serializeSidebarCollapsed(collapsed: boolean): string {
  return collapsed ? "collapsed" : "expanded";
}

/** Client-only: persist the choice for the next server render. */
export function writeSidebarPreference(collapsed: boolean): void {
  if (typeof document === "undefined") return;
  document.cookie = `${SIDEBAR_COOKIE_NAME}=${serializeSidebarCollapsed(
    collapsed,
  )}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}; SameSite=Lax`;
}
