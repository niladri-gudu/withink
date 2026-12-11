"use client";

import { useEditorState, type Editor } from "@tiptap/react";
import { computeWritingStats } from "@withink/editor";
import { Popover, PopoverContent, PopoverTrigger } from "@withink/ui/popover";

/**
 * Words / characters / minutes read for the page. Its own subscription so a
 * change in the count never re-renders the title, mood or toolbar.
 */
export function useWritingStats(editor: Editor | null) {
  return useEditorState<WritingStatsView>({
    editor: editor ?? (undefined as unknown as Editor),
    selector: (ctx): WritingStatsView => {
      const live = ctx?.editor;
      if (!live || live.isDestroyed) {
        return { words: 0, characters: 0, paragraphs: 0, minutes: 0 };
      }
      try {
        const stats = computeWritingStats({
          text: live.getText({ blockSeparator: "\n" }),
          wordCount: live.storage.characterCount?.words() ?? 0,
        });
        return {
          words: stats.wordCount,
          characters: stats.characters,
          paragraphs: stats.paragraphs,
          minutes: stats.readingMinutes,
        };
      } catch (err) {
        console.error("Tiptap writing-stats selector error:", err);
        return { words: 0, characters: 0, paragraphs: 0, minutes: 0 };
      }
    },
  });
}

export interface WritingStatsView {
  words: number;
  characters: number;
  paragraphs: number;
  minutes: number;
}

/** The quiet inline count in the top row ("1,204 words"); tap for detail. */
export function WritingStats({
  stats,
  hidden,
}: {
  stats: WritingStatsView;
  hidden: boolean;
}) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`${stats.words} words. Show writing statistics`}
        tabIndex={hidden ? -1 : 0}
        className="text-readout text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex h-9 cursor-pointer items-center rounded-md px-2 tabular-nums transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        <span aria-hidden="true">{stats.words.toLocaleString("en-US")}</span>
        <span aria-hidden="true" className="text-muted-foreground ml-1">
          {stats.words === 1 ? "word" : "words"}
        </span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-60 p-0"
        aria-label="Writing statistics"
      >
        <div className="border-border flex items-center justify-between gap-2 border-b px-4 py-2.5">
          <span className="text-readout text-muted-foreground">This page</span>
          <span className="text-readout text-tick">Live</span>
        </div>
        <dl className="grid grid-cols-3 px-4 py-3">
          <Stat label="Words" value={stats.words} />
          <Stat label="Characters" value={stats.characters} />
          <Stat label="Min read" value={stats.minutes} />
        </dl>
        <p className="text-helper text-muted-foreground/80 border-border border-t px-4 py-2.5">
          {stats.paragraphs === 0
            ? "Characters exclude spaces and line breaks."
            : `${stats.paragraphs} ${
                stats.paragraphs === 1 ? "paragraph" : "paragraphs"
              } · characters exclude spaces and line breaks.`}
        </p>
      </PopoverContent>
    </Popover>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-readout text-muted-foreground">{label}</dt>
      <dd className="text-foreground font-mono text-[1.0625rem] leading-none font-medium tabular-nums">
        {value.toLocaleString("en-US")}
      </dd>
    </div>
  );
}
