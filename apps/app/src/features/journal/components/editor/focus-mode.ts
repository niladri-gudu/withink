import type { Editor } from "@tiptap/react";

/** The live view of a mounted editor: what this module reads and touches. */
type EditorView = Editor["view"];

/**
 * Focus mode: the paragraph under the caret stays at full ink, the rest of
 * the page rests at a dimmed tone. Implemented by toggling
 * `data-focus-active` on the live ProseMirror DOM (never the document, so
 * snapshots stay byte-identical) and `data-focus-dim` on every textblock
 * except the current one. The dimming itself lives in an app stylesheet scope
 * the editor shell mounts (`.tiptap[data-focus-active]`).
 *
 * Idempotent: re-applying after every transaction is cheap. The active
 * paragraph is the selection head's ancestor, so a range selection spanning
 * several paragraphs keeps the one the writer is working from lit.
 */
export const FOCUS_DIM_ATTRIBUTE = "data-focus-dim";

export function syncFocusDimming(view: EditorView, enabled: boolean) {
  const { dom } = view;
  if (dom.getAttribute("data-focus-active") !== null && !enabled) {
    dom.removeAttribute("data-focus-active");
  }
  if (enabled && dom.getAttribute("data-focus-active") === null) {
    dom.setAttribute("data-focus-active", "");
  }

  const active = enabled ? activeBlock(view) : null;
  // ProseMirror's descendants walk: every child node with its doc position.
  view.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    const domNode = view.nodeDOM(pos);
    if (!(domNode instanceof HTMLElement)) return;
    if (active === domNode) {
      domNode.removeAttribute(FOCUS_DIM_ATTRIBUTE);
    } else if (!domNode.hasAttribute(FOCUS_DIM_ATTRIBUTE)) {
      domNode.setAttribute(FOCUS_DIM_ATTRIBUTE, "");
    }
  });
}

function activeBlock(view: EditorView): HTMLElement | null {
  const { $head } = view.state.selection;
  if ($head.parent.isTextblock) {
    const domNode = view.nodeDOM($head.before());
    if (domNode instanceof HTMLElement) return domNode;
  }
  // Atoms: images, rules — node selections land on a leaf node.
  const domNode = view.nodeDOM($head.pos);
  return domNode instanceof HTMLElement
    ? domNode.closest<HTMLElement>("p, h1, h2, h3, blockquote, pre, li")
    : null;
}
