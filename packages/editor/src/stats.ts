import { INACTIVE_FORMAT_STATE } from "./format-state";
import type { EditorFormatState, WritingStats } from "./types";

/**
 * Writing statistics for the stats readout. Pure and editor-free so the web
 * shell, tests and (later) the native host share one definition.
 *
 * `characters` is the document length without whitespace — characterCount's
 * `characters()` counts spaces and newlines. Reading time uses the common
 * 220 words-per-minute reading pace and never reports less than a minute for
 * a page that has words.
 */
export const READING_WORDS_PER_MINUTE = 220;

export interface WritingStatsInput {
  text: string;
  wordCount?: number;
}

export function computeWritingStats(input: WritingStatsInput): WritingStats {
  const text = input.text ?? "";
  const wordCount =
    typeof input.wordCount === "number"
      ? Math.max(0, input.wordCount)
      : countWords(text);
  const characters = text.replace(/\s/g, "").length;
  const paragraphs = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0).length;
  const readingMinutes =
    wordCount === 0
      ? 0
      : Math.max(1, Math.ceil(wordCount / READING_WORDS_PER_MINUTE));
  return { wordCount, characters, readingMinutes, paragraphs };
}

/**
 * Scripts that do not separate words with spaces (Bengali and other Indic
 * scripts, Thai, Chinese, Japanese, Korean): each letter counts as a word,
 * matching keystone's keystroke budget for a product that journals in them.
 * South/Southeast Asian scripts stop before the Arabic-joining block that
 * chained into Latin. An astral class bridges the supplementary ideographs.
 */
const CJK =
  /[ঀ-໿ᄀ-ᇿ぀-ヿ㄰-㆏㐀-䶿一-鿿가-힯\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

/** Mirrors characterCount's default splitter (ASCII words, CJK per character). */
function countWords(text: string): number {
  const cjk = text.match(CJK);
  const latin = text.replace(CJK, " ");
  return (cjk?.length ?? 0) + (latin.match(/\S+/g)?.length ?? 0);
}

/**
 * The state a fresh editor reports before TipTap's local state listener has
 * bound. Both suites (parity fixtures in jsdom, WebView boot) expect a
 * snapshot at creation, so `createEditorInstance` emits this one synchronously.
 * Embedders without a bridge drop it by ignoring `type: "state"` messages.
 */
export const INITIAL_EDITOR_STATE: EditorFormatState = {
  kind: "state",
  state: INACTIVE_FORMAT_STATE,
};
