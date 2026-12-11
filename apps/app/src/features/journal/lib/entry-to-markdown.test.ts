import { describe, expect, it } from "vitest";

import { entryToMarkdown } from "./entry-to-markdown";

const doc = (...content: unknown[]) => ({ type: "doc", content });
const paragraph = (...content: unknown[]) => ({ type: "paragraph", content });
const text = (value: string, marks?: unknown[]) => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});

describe("entryToMarkdown", () => {
  it("writes a title, date and mood header", () => {
    const output = entryToMarkdown({
      date: "2026-12-03",
      title: "A quiet morning",
      mood: 4,
      content: doc(paragraph(text("Hello."))),
    });

    expect(output).toContain("# A quiet morning");
    expect(output).toContain("December 3, 2026");
    expect(output).toContain("Good");
    expect(output).toContain("Hello.");
  });

  it("falls back to an untitled heading", () => {
    const output = entryToMarkdown({
      date: "2026-12-03",
      title: "   ",
      content: doc(paragraph()),
    });
    expect(output.startsWith("# Untitled page")).toBe(true);
  });

  it("serializes inline marks, links and code", () => {
    const output = entryToMarkdown({
      date: "2026-12-03",
      title: "Marks",
      content: doc(
        paragraph(
          text("bold", [{ type: "bold" }]),
          text(" "),
          text("italic", [{ type: "italic" }]),
          text(" "),
          text("under", [{ type: "underline" }]),
          text(" "),
          text("struck", [{ type: "strike" }]),
          text(" "),
          text("code", [{ type: "code" }]),
          text(" "),
          text("link", [{ type: "link", attrs: { href: "https://e.test" } }]),
        ),
      ),
    });

    expect(output).toContain("**bold**");
    expect(output).toContain("*italic*");
    expect(output).toContain("<u>under</u>");
    expect(output).toContain("~~struck~~");
    expect(output).toContain("`code`");
    expect(output).toContain("[link](https://e.test)");
  });

  it("escapes markdown characters in running text", () => {
    const output = entryToMarkdown({
      date: "2026-12-03",
      title: "Escapes",
      content: doc(paragraph(text("5 * 3 and _this_"))),
    });
    expect(output).toContain("5 \\* 3 and \\_this\\_");
  });

  it("serializes blocks, lists, tasks, quotes, code and rules", () => {
    const output = entryToMarkdown({
      date: "2026-12-03",
      title: "Blocks",
      content: doc(
        { type: "heading", attrs: { level: 2 }, content: [text("Section")] },
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [paragraph(text("one"))] },
            { type: "listItem", content: [paragraph(text("two"))] },
          ],
        },
        {
          type: "orderedList",
          content: [
            { type: "listItem", content: [paragraph(text("first"))] },
            { type: "listItem", content: [paragraph(text("second"))] },
          ],
        },
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: true },
              content: [paragraph(text("done"))],
            },
            {
              type: "taskItem",
              attrs: { checked: false },
              content: [paragraph(text("todo"))],
            },
          ],
        },
        { type: "blockquote", content: [paragraph(text("quoted"))] },
        {
          type: "codeBlock",
          attrs: { language: "ts" },
          content: [text("const x = 1;")],
        },
        { type: "horizontalRule" },
        {
          type: "image",
          attrs: { src: "https://e.test/a.png", alt: "Alt", title: "T" },
        },
      ),
    });

    expect(output).toContain("## Section");
    expect(output).toContain("- one");
    expect(output).toContain("1. first");
    expect(output).toContain("2. second");
    expect(output).toContain("- [x] done");
    expect(output).toContain("- [ ] todo");
    expect(output).toContain("> quoted");
    expect(output).toContain("```ts");
    expect(output).toContain("const x = 1;");
    expect(output).toContain("---");
    expect(output).toContain('![Alt](https://e.test/a.png "T")');
  });

  it("ignores a non-ProseMirror payload", () => {
    const output = entryToMarkdown({
      date: "2026-12-03",
      title: "Empty",
      content: "<p>not the editor model</p>",
    });
    expect(output).toBe("# Empty\n\n*Thu, December 3, 2026*\n");
  });
});
