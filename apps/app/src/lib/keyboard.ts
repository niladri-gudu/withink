/**
 * Shared keyboard guards for app-level shortcuts.
 *
 * Shortcuts must never fire while the writer is typing, and must never steal a
 * chord from an open modal. Both checks are deliberately conservative: when
 * unsure, the shortcut stands down and normal input wins.
 */

/** True when the event target is a text-entry surface. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return (
    target.isContentEditable || !!target.closest('[contenteditable="true"]')
  );
}

/** True when a modal dialog or sheet is open anywhere in the document. */
export function hasOpenModal(): boolean {
  if (typeof document === "undefined") return false;
  return !!document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
  );
}

/** Platform detection for showing ⌘ versus Ctrl in shortcut labels. */
export function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent);
}
