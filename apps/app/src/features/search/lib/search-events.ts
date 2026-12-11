/**
 * A tiny decoupled signal so surfaces that do not receive AppShell callbacks
 * (the fullscreen editor's page-actions sheet) can still open the one global
 * search dialog. The shell owns the dialog and listens for this event.
 */
export const OPEN_GLOBAL_SEARCH_EVENT = "withink:open-global-search";

export function requestGlobalSearch(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(OPEN_GLOBAL_SEARCH_EVENT));
}
