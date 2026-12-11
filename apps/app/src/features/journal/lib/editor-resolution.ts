/**
 * Pure decisions about how a load resolution reaches the UI.
 *
 * The shell historically decided inline whether to mount a document, repaint
 * an already-mounted editor, or ignore a duplicate payload. Those branches are
 * the exact surface where stale or clobbering writes were possible, so they
 * are extracted here and tested without React.
 */

/** Stable signature of a payload, matching the shell's dedupe comparison. */
export function payloadSignature(value: unknown): string {
  return JSON.stringify(value);
}

export type ResolutionTarget = "mount" | "repaint" | "skip";

export interface ResolutionDecisionInput {
  /** A live editor instance exists (the document is already on screen). */
  hasLiveEditor: boolean;
  /** The payload is byte-identical to the last one committed to UI state. */
  duplicatePayload: boolean;
  /**
   * The live editor's document still equals the snapshot captured at mount
   * time. Once the writer types, this is false and user input wins.
   */
  documentUntouched: boolean;
}

/**
 * - No live editor: hand the payload to React to mount.
 * - Duplicate payload: nothing changed; skip to avoid identity churn.
 * - Live editor, untouched document: repaint with the newer resolution.
 * - Live editor, edited document: never overwrite the writer's work.
 */
export function decideResolutionTarget(
  input: ResolutionDecisionInput,
): ResolutionTarget {
  if (!input.hasLiveEditor) return "mount";
  if (input.duplicatePayload) return "skip";
  if (input.documentUntouched) return "repaint";
  return "skip";
}
