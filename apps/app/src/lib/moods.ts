/**
 * Canonical mood vocabulary — ONE gentle five-point scale shared by the app and
 * the marketing site (Low · Quiet · Even · Good · Radiant).
 *
 * Stored values remain the integers 1–5; only the labels change, so existing
 * entries need no migration. Index is `value - 1`.
 */
export const MOOD_LABELS = ["Low", "Quiet", "Even", "Good", "Radiant"] as const;

export type MoodValue = 1 | 2 | 3 | 4 | 5;

export function moodLabel(value: number | null | undefined): string | null {
  if (!value || value < 1 || value > 5) return null;
  return MOOD_LABELS[value - 1] ?? null;
}
