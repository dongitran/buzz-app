/** Buzz never loads a picture from wherever a message's author points: it
 * would tell them who read it, and when. OpenUI components take pictures as
 * props and as markdown, so both are taken out before a component sees them. */
import type { Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";

/** Props that hold the address of a picture, such as `src` or `bgImageSrc`. */
const PICTURE_PROP = /(src|image|avatar|logo|thumbnail|poster)$/i;

/** Where each picture in `markdown` starts, last first. The parser is the one
 * OpenUI draws markdown with, so code that only looks like a picture is kept. */
function pictureStarts(markdown: string): number[] {
  if (!markdown.includes("![")) return [];
  const starts: number[] = [];
  const nodes: Nodes[] = [fromMarkdown(markdown)];
  for (let node = nodes.pop(); node; node = nodes.pop()) {
    const start = node.position?.start.offset;
    const picture = node.type === "image" || node.type === "imageReference";
    if (picture && start !== undefined) starts.push(start);
    if ("children" in node) nodes.push(...node.children);
  }
  return starts.sort((first, second) => second - first);
}

/** `markdown` with each picture turned into a link to it. */
function withoutMarkdownPictures(markdown: string): string {
  let text = markdown;
  let starts = pictureStarts(text);
  while (starts.length) {
    // Last first, so that the earlier offsets stay true.
    for (const start of starts) {
      // The whole run of "!", or the one before would make a picture again.
      let from = start;
      while (text[from - 1] === "!") from--;
      text = text.slice(0, from) + text.slice(start + 1);
    }
    starts = pictureStarts(text);
  }
  return text;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  Object.getPrototypeOf(value) === Object.prototype;

/** `value` without pictures, and `value` itself when it had none: the runtime
 * tells its own objects apart by identity. */
function clean(value: unknown, key: string): unknown {
  if (PICTURE_PROP.test(key) && value) return undefined;
  // Code is shown as written, never drawn as markdown.
  if (key === "codeString") return value;
  if (typeof value === "string") return withoutMarkdownPictures(value);
  if (Array.isArray(value)) {
    const items = value.map((item) => clean(item, ""));
    return items.every((item, index) => item === value[index]) ? value : items;
  }
  return isPlainObject(value) ? withoutPictures(value) : value;
}

export function withoutPictures(
  props: Record<string, unknown>,
): Record<string, unknown> {
  const entries = Object.entries(props).map(
    ([key, value]) => [key, clean(value, key), value] as const,
  );
  return entries.every(([, cleaned, value]) => cleaned === value)
    ? props
    : Object.fromEntries(entries.map(([key, cleaned]) => [key, cleaned]));
}
