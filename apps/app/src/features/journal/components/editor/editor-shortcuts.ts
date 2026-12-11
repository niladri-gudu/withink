/**
 * The one registry of editor keyboard shortcuts.
 *
 * The help sheet renders from this list, so a shortcut can never be documented
 * that the editor does not honour (or vice versa). Formatting chords are bound
 * by ProseMirror/TipTap itself; the navigation and help chords are handled by
 * the editor shell.
 */
export type ShortcutGroup = "Navigation" | "Formatting" | "Reading";

export interface ShortcutDefinition {
  id: string;
  /** Platform-correct label, e.g. "⌘B" or "Ctrl+B". */
  keys: { mac: string; windows: string };
  label: string;
  group: ShortcutGroup;
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  "Navigation",
  "Formatting",
  "Reading",
];

export const EDITOR_SHORTCUTS: readonly ShortcutDefinition[] = [
  {
    id: "previous-day",
    keys: { mac: "⌥←", windows: "Alt+←" },
    label: "Previous day",
    group: "Navigation",
  },
  {
    id: "next-day",
    keys: { mac: "⌥→", windows: "Alt+→" },
    label: "Next day",
    group: "Navigation",
  },
  {
    id: "focus-mode",
    keys: { mac: "⌘.", windows: "Ctrl+." },
    label: "Toggle focus mode",
    group: "Navigation",
  },
  {
    id: "shortcut-help",
    keys: { mac: "⌘/", windows: "Ctrl+/" },
    label: "Keyboard shortcuts",
    group: "Navigation",
  },
  {
    id: "undo",
    keys: { mac: "⌘Z", windows: "Ctrl+Z" },
    label: "Undo",
    group: "Formatting",
  },
  {
    id: "redo",
    keys: { mac: "⇧⌘Z", windows: "Ctrl+Y" },
    label: "Redo",
    group: "Formatting",
  },
  {
    id: "bold",
    keys: { mac: "⌘B", windows: "Ctrl+B" },
    label: "Bold",
    group: "Formatting",
  },
  {
    id: "italic",
    keys: { mac: "⌘I", windows: "Ctrl+I" },
    label: "Italic",
    group: "Formatting",
  },
  {
    id: "underline",
    keys: { mac: "⌘U", windows: "Ctrl+U" },
    label: "Underline",
    group: "Formatting",
  },
  {
    id: "leave-focus",
    keys: { mac: "Esc", windows: "Esc" },
    label: "Leave focus mode",
    group: "Reading",
  },
];

export function shortcutKeyLabel(
  definition: ShortcutDefinition,
  apple: boolean,
): string {
  return apple ? definition.keys.mac : definition.keys.windows;
}
