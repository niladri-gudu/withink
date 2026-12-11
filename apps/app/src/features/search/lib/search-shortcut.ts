import { hasOpenModal, isEditableTarget } from "@/lib/keyboard";

type SearchChordEvent = Pick<
  KeyboardEvent,
  | "key"
  | "metaKey"
  | "ctrlKey"
  | "altKey"
  | "shiftKey"
  | "repeat"
  | "isComposing"
  | "defaultPrevented"
  | "target"
>;

/** The chord alone: Cmd/Ctrl+K (no other modifiers, one press, not an IME). */
export function isSearchChord(event: SearchChordEvent): boolean {
  if (!(event.metaKey || event.ctrlKey)) return false;
  if (event.altKey || event.shiftKey) return false;
  if (event.repeat || event.isComposing || event.defaultPrevented) return false;
  return event.key.toLowerCase() === "k";
}

/**
 * Whether the shortcut may open search right now. Typing always wins, and an
 * open dialog/sheet keeps the chord. The editor's own chords (Cmd+/ and
 * Cmd+.) are siblings with different keys, so there is no collision.
 */
export function canOpenGlobalSearch(event: SearchChordEvent): boolean {
  if (!isSearchChord(event)) return false;
  if (isEditableTarget(event.target)) return false;
  if (hasOpenModal()) return false;
  return true;
}
