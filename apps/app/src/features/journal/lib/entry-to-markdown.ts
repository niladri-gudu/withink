import { moodLabel } from "@/lib/moods";
import { formatDisplayDate } from "@/lib/utils/date";

/**
 * A single stored journal page serialized to Markdown.
 *
 * The serializer walks the ProseMirror tree (the document the editor actually
 * holds) rather than parsing stored HTML, so the plaintext copy matches what
 * the writer sees. It covers every node and mark the shared editor schema
 * enables (`@withink/editor`): headings 1–3, paragraphs, lists (bullet,
 * ordered, task), blockquotes, code blocks, horizontal rules, images, and the
 * bold / italic / underline / strike / code / highlight / link marks.
 */

interface Mark {
  type: string;
  attrs?: Record<string, unknown>;
}

interface ProseMirrorNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: ProseMirrorNode[];
  marks?: Mark[];
}

export interface EntryToMarkdownInput {
  date: string;
  title: string;
  mood?: number | null;
  /** ProseMirror JSON (the live editor document). */
  content: unknown;
}

const EMPTY = "";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isProseMirrorDocument(
  value: unknown,
): value is ProseMirrorNode & { content?: ProseMirrorNode[] } {
  return isRecord(value) && value.type === "doc";
}

/**
 * Escape the characters that would otherwise be read as Markdown syntax in
 * running text. Code spans use their own path instead.
 */
function escapeInlineText(text: string): string {
  return text.replace(/([\\`*_[\]])/g, "\\$1");
}

function renderCodeSpan(text: string): string {
  const fence = text.includes("`") ? "``" : "`";
  const padded = fence === "``" ? ` ${text} ` : text;
  return `${fence}${padded}${fence}`;
}

function hasMark(marks: Mark[] | undefined, type: string): boolean {
  return !!marks?.some((mark) => mark.type === type);
}

function findMark(marks: Mark[] | undefined, type: string): Mark | undefined {
  return marks?.find((mark) => mark.type === type);
}

function renderTextNode(node: ProseMirrorNode): string {
  const raw = node.text ?? EMPTY;
  if (raw.length === 0) return EMPTY;

  // Code spans carry the text verbatim; every other mark wraps escaped text.
  if (hasMark(node.marks, "code")) {
    let out = renderCodeSpan(raw);
    if (hasMark(node.marks, "link")) {
      const link = findMark(node.marks, "link");
      const href = link?.attrs?.href;
      if (typeof href === "string" && href.length > 0) {
        out = `[${out}](${href})`;
      }
    }
    return out;
  }

  let out = escapeInlineText(raw);
  if (hasMark(node.marks, "bold")) out = `**${out}**`;
  if (hasMark(node.marks, "italic")) out = `*${out}*`;
  if (hasMark(node.marks, "strike")) out = `~~${out}~~`;
  // Markdown has no standard underline/highlight marks; inline HTML keeps the
  // writer's formatting instead of silently dropping it.
  if (hasMark(node.marks, "underline")) out = `<u>${out}</u>`;
  if (hasMark(node.marks, "highlight")) out = `<mark>${out}</mark>`;

  const link = findMark(node.marks, "link");
  const href = link?.attrs?.href;
  if (typeof href === "string" && href.length > 0) {
    out = `[${out}](${href})`;
  }
  return out;
}

function renderImage(node: ProseMirrorNode): string {
  const attrs = node.attrs ?? {};
  const alt = typeof attrs.alt === "string" ? attrs.alt : "";
  const src = typeof attrs.src === "string" ? attrs.src : "";
  const title = typeof attrs.title === "string" ? attrs.title : "";
  if (src.length === 0) return EMPTY;
  const titlePart = title ? ` "${title}"` : "";
  return `![${alt}](${src}${titlePart})`;
}

function renderInline(nodes: ProseMirrorNode[] | undefined): string {
  if (!nodes || nodes.length === 0) return EMPTY;
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
          return renderTextNode(node);
        case "hardBreak":
          return "  \n";
        case "image":
          return renderImage(node);
        default:
          return renderInline(node.content);
      }
    })
    .join("");
}

function indentLines(value: string, width: number): string {
  const pad = " ".repeat(width);
  return value
    .split("\n")
    .map((line) => (line.length > 0 ? `${pad}${line}` : line))
    .join("\n");
}

function renderListItem(node: ProseMirrorNode, prefix: string): string {
  const children = node.content ?? [];
  if (children.length === 0) return prefix.trimEnd();

  const rendered = renderBlocks(children);
  if (rendered.length === 0) return prefix.trimEnd();

  const [first = "", ...rest] = rendered.split("\n\n");
  let out = `${prefix}${first.replace(/\n/g, `\n${" ".repeat(prefix.length)}`)}`;
  for (const chunk of rest) {
    out += `\n\n${indentLines(chunk, prefix.length)}`;
  }
  return out;
}

function renderList(
  node: ProseMirrorNode,
  prefixFor: (index: number, item: ProseMirrorNode) => string,
): string {
  const items = node.content ?? [];
  return items
    .map((item, index) => renderListItem(item, prefixFor(index, item)))
    .join("\n");
}

function renderCodeBlock(node: ProseMirrorNode): string {
  const attrs = node.attrs ?? {};
  const language = typeof attrs.language === "string" ? attrs.language : "";
  const text = (node.content ?? []).map((child) => child.text ?? "").join("");
  return `\`\`\`${language}\n${text}\n\`\`\``;
}

function renderBlock(node: ProseMirrorNode): string {
  switch (node.type) {
    case "paragraph":
      return renderInline(node.content);
    case "heading": {
      const level = Number(node.attrs?.level ?? 1);
      const clamped = Number.isFinite(level)
        ? Math.min(6, Math.max(1, Math.trunc(level)))
        : 1;
      return `${"#".repeat(clamped)} ${renderInline(node.content)}`;
    }
    case "blockquote": {
      const inner = renderBlocks(node.content ?? []);
      return inner
        .split("\n")
        .map((line) => (line.length > 0 ? `> ${line}` : ">"))
        .join("\n");
    }
    case "codeBlock":
      return renderCodeBlock(node);
    case "horizontalRule":
      return "---";
    case "bulletList":
      return renderList(node, () => "- ");
    case "orderedList":
      return renderList(node, (index) => `${index + 1}. `);
    case "taskList":
      return renderList(node, (_index, item) =>
        item.attrs?.checked === true ? "- [x] " : "- [ ] ",
      );
    case "image":
      return renderImage(node);
    default:
      return renderInline(node.content);
  }
}

function renderBlocks(nodes: ProseMirrorNode[]): string {
  return nodes
    .map(renderBlock)
    .filter((block) => block.length > 0)
    .join("\n\n");
}

/**
 * Serialize one page. The header carries the title, date and optional mood;
 * the body follows after one blank line. An empty page produces just the
 * header, never an empty file.
 */
export function entryToMarkdown(input: EntryToMarkdownInput): string {
  const title = (input.title || EMPTY).replace(/\s+/g, " ").trim();
  const heading = `# ${escapeInlineText(title || "Untitled page")}`;

  const meta = [
    formatDisplayDate(input.date),
    moodLabel(input.mood ?? null),
  ].filter((part): part is string => !!part);

  const lines = [heading];
  if (meta.length > 0) lines.push(`*${meta.join(" · ")}*`);

  const body = isProseMirrorDocument(input.content)
    ? renderBlocks(input.content.content ?? []).trim()
    : EMPTY;

  const header = lines.join("\n\n");
  return body.length > 0 ? `${header}\n\n${body}\n` : `${header}\n`;
}
