/**
 * The calm prompt shown beneath a genuinely blank page. Pure: the time of day
 * picks the shelf and the date picks the card, so the same morning is not
 * always the same sentence.
 */

/** Time of day a fresh (undated) prompt settles on. */
const PROMPT_HOURS = [9, 14, 17, 21];

const PROMPTS = [
  {
    tag: "Morning",
    text: "What is the first thing you noticed today?",
  },
  {
    tag: "Morning",
    text: "What feeling is still lingering from your sleep?",
  },
  {
    tag: "Morning",
    text: "What matters most in the hours ahead?",
  },
  {
    tag: "Afternoon",
    text: "What has caught your attention today?",
  },
  {
    tag: "Afternoon",
    text: "What have you postponed, and is it worth returning to?",
  },
  {
    tag: "Afternoon",
    text: "Which small thing went better than you expected?",
  },
  {
    tag: "Evening",
    text: "What are you carrying from today into tomorrow?",
  },
  {
    tag: "Evening",
    text: "Who crossed your mind today, and why?",
  },
  {
    tag: "Evening",
    text: "What would you like to remember about this day?",
  },
  {
    tag: "Night",
    text: "What can you leave behind before you sleep?",
  },
  {
    tag: "Night",
    text: "What was today's quietest moment?",
  },
  {
    tag: "Night",
    text: "If today had a one-line title, what would it be?",
  },
];

export type EditorPrompt = (typeof PROMPTS)[number];

export function resolvePrompt(date: string, now: Date): EditorPrompt {
  const bucket = [...PROMPT_HOURS]
    .reverse()
    .findIndex((h) => now.getHours() >= h);
  const tod = bucket === -1 ? 0 : PROMPT_HOURS.length - 1 - bucket;
  const seed = (Number(date.replace(/\D/g, "")) + tod * 7) % 3;
  return PROMPTS[tod * 3 + seed] ?? PROMPTS[0]!;
}
