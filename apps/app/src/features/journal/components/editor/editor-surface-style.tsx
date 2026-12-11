/**
 * Meridian styling the shell owns for the live editor DOM — focus-mode
 * dimming, the placeholder at reading tone, a quiet blockquote. Kept here
 * (the editor's markup is rendered by TipTap inside the shell subtree) rather
 * than in the shared `.tiptap` block, which the tokens/globals owners maintain.
 *
 * Rendered as a plain <style> element instead of a document.head effect: it
 * unmounts with the editor and needs no imperative DOM work.
 */
const EDITOR_SURFACE_CSS = `
.tiptap p.is-editor-empty:first-child::before {
  font-style: normal;
  color: var(--muted-foreground);
}
.tiptap[data-focus-active] [data-focus-dim] {
  opacity: 0.5;
  transition: opacity 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.tiptap blockquote {
  background: none;
  font-style: normal;
  color: var(--foreground);
  padding-left: 1.25rem;
}
`;

export function EditorSurfaceStyle() {
  return <style dangerouslySetInnerHTML={{ __html: EDITOR_SURFACE_CSS }} />;
}
