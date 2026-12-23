/**
 * The few markdown marks a note can carry, kept as plain characters in its text:
 * ==highlight==, **bold**, *italic*, ~~strike~~, <u>underline</u>, `code`, ``` fenced code ```, "> quote", "- list" and indentation.
 */

export type InlineKind = "bold" | "italic" | "strike" | "underline" | "mark";
export type MarkKind = InlineKind | "code";
export type Format = MarkKind | "codeblock" | "quote" | "list";

/** One mark in the text, with its signs from `from` to `to` and without them from `innerFrom` to `innerTo`. */
export interface Mark {
  kind: MarkKind;
  from: number;
  to: number;
  innerFrom: number;
  innerTo: number;
}

/** What a line of the text is. "fence" is the ``` line before or after "code". */
export type LineKind = "text" | "fence" | "code" | "quote" | "bullet" | "number";

export interface Line {
  kind: LineKind;
  from: number;
  to: number;
  /** Where the content starts, after a list or quote sign. */
  contentFrom: number;
  /** How deep a list item is, from 0. */
  indent: number;
}

const MARKS: { open: string; close: string; kind: MarkKind }[] = [
  { open: "==", close: "==", kind: "mark" },
  { open: "**", close: "**", kind: "bold" },
  { open: "~~", close: "~~", kind: "strike" },
  { open: "<u>", close: "</u>", kind: "underline" },
  { open: "`", close: "`", kind: "code" },
  { open: "*", close: "*", kind: "italic" },
];

/** The marks of src[from, to), an outer one before the ones in it. A mark that is not closed is plain text. */
export function parseMarks(src: string, from: number, to: number, out: Mark[] = []): Mark[] {
  let i = from;
  while (i < to) {
    const sign = MARKS.find((m) => src.startsWith(m.open, i));
    if (!sign) {
      i++;
      continue;
    }
    const innerFrom = i + sign.open.length;
    let close = src.indexOf(sign.close, innerFrom);
    if (sign.kind === "italic") {
      while (close !== -1 && src[close + 1] === "*") close = src.indexOf("*", close + 2);
    }
    const loose = sign.kind === "mark" && (/\s/.test(src[innerFrom] ?? " ") || /\s/.test(src[close - 1] ?? " "));
    if (close <= innerFrom || close + sign.close.length > to || loose) {
      i = innerFrom;
      continue;
    }
    const end = close + sign.close.length;
    out.push({ kind: sign.kind, from: i, to: end, innerFrom, innerTo: close });
    if (sign.kind !== "code") parseMarks(src, innerFrom, close, out);
    i = end;
  }
  return out;
}

const MAX_INDENT = 4;
const LIST_ITEM = /^(\s*)([-*]|\d+\.)\s+/;
const QUOTE = /^>\s?/;
const isFence = (text: string): boolean => text.trimStart().startsWith("```");

/** The lines of a note's text and what each of them is. */
export function parseLines(src: string): Line[] {
  let from = 0;
  let inCode = false;
  return src.split("\n").map((text) => {
    const line: Line = { kind: "text", from, to: from + text.length, contentFrom: from, indent: 0 };
    from = line.to + 1;
    if (isFence(text)) {
      inCode = !inCode;
      return { ...line, kind: "fence" };
    }
    if (inCode) return { ...line, kind: "code" };
    const quote = QUOTE.exec(text);
    if (quote) return { ...line, kind: "quote", contentFrom: line.from + quote[0].length };
    const item = LIST_ITEM.exec(text);
    if (!item) return line;
    return { ...line, kind: /\d/.test(item[2]!) ? "number" : "bullet", contentFrom: line.from + item[0].length, indent: Math.min(MAX_INDENT, Math.floor(item[1]!.length / 2)) };
  });
}

/** What a new line after this one starts with: the next sign of a list or a quote. An item left empty ends its list. */
export function nextLineSign(line: string): { sign: string; ends: boolean } {
  const lead = LIST_ITEM.exec(line)?.[0] ?? QUOTE.exec(line)?.[0] ?? "";
  if (lead && !line.slice(lead.length).trim()) return { sign: "", ends: true };
  return { sign: lead.replace(/\d+/, (number) => String(Number(number) + 1)), ends: false };
}

/** Moves a selection that covers the whole content of a mark, with or without its hidden signs, onto that content. */
export function snapToMarks(src: string, start: number, end: number): [number, number] {
  const lineStart = src.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = src.indexOf("\n", start);
  for (const mark of parseMarks(src, lineStart, lineEnd === -1 ? src.length : lineEnd)) {
    if (start >= mark.from && start <= mark.innerFrom && end >= mark.innerTo && end <= mark.to) [start, end] = [mark.innerFrom, mark.innerTo];
  }
  return [start, end];
}

export interface Edit {
  text: string;
  start: number;
  end: number;
}

const WRAP: Record<MarkKind, [string, string]> = {
  bold: ["**", "**"],
  italic: ["*", "*"],
  strike: ["~~", "~~"],
  underline: ["<u>", "</u>"],
  mark: ["==", "=="],
  code: ["`", "`"],
};

function lineBounds(text: string, start: number, end: number): [number, number] {
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const stop = text.indexOf("\n", Math.max(end, start));
  return [from, stop === -1 ? text.length : stop];
}

const LINE_LEAD = /^(?:\s*(?:[-*]|\d+\.)\s+|>\s?|\s+)/;

/** Puts an inline mark on every line of a selection of more lines, or takes it off when all of them have it. */
function toggleLines(text: string, start: number, end: number, open: string, close: string): Edit {
  const parts = text
    .slice(start, end)
    .split("\n")
    .map((line) => {
      const lead = LINE_LEAD.exec(line)?.[0] ?? "";
      const body = line.slice(lead.length).trimEnd();
      return { lead, body, tail: line.slice(lead.length + body.length), has: body.length > open.length + close.length && body.startsWith(open) && body.endsWith(close) };
    });
  const all = parts.every((part) => part.has || !part.body);
  const next = parts
    .map(({ lead, body, tail, has }) => {
      if (!body) return lead + tail;
      if (all) return lead + body.slice(open.length, body.length - close.length) + tail;
      return lead + (has ? body : open + body + close) + tail;
    })
    .join("\n");
  return { text: text.slice(0, start) + next + text.slice(end), start, end: start + next.length };
}

/** Applies a mark to the selected range of a text, or takes it off when the range already has it. */
export function toggleFormat(text: string, start: number, end: number, format: Format): Edit {
  if (!text.slice(start, end).trim()) return { text, start, end };
  if (format !== "quote" && format !== "list" && format !== "codeblock") {
    const [open, close] = WRAP[format];
    while (/\s/.test(text[start]!)) start++;
    while (/\s/.test(text[end - 1]!)) end--;
    if (text.slice(start, end).includes("\n")) return toggleLines(text, start, end, open, close);
    const around = text.slice(Math.max(0, start - open.length), start) === open && text.slice(end, end + close.length) === close;
    if (around) return { text: text.slice(0, start - open.length) + text.slice(start, end) + text.slice(end + close.length), start: start - open.length, end: end - open.length };
    const inside = text.slice(start, end);
    if (inside.length > open.length + close.length && inside.startsWith(open) && inside.endsWith(close)) {
      const bare = inside.slice(open.length, inside.length - close.length);
      return { text: text.slice(0, start) + bare + text.slice(end), start, end: start + bare.length };
    }
    return { text: text.slice(0, start) + open + inside + close + text.slice(end), start: start + open.length, end: end + open.length };
  }
  const [from, stop] = lineBounds(text, start, end);
  const block = text.slice(from, stop);
  if (format === "codeblock") {
    const lines = block.split("\n");
    const fenced = lines.length >= 2 && lines[0]!.trim() === "```" && lines[lines.length - 1]!.trim() === "```";
    const next = fenced ? lines.slice(1, -1).join("\n") : "```\n" + block + "\n```";
    return { text: text.slice(0, from) + next + text.slice(stop), start: from, end: from + next.length };
  }
  const prefix = format === "quote" ? "> " : "- ";
  const lines = block.split("\n");
  const all = lines.every((l) => l.startsWith(prefix));
  const next = lines.map((l) => (all ? l.slice(prefix.length) : prefix + l)).join("\n");
  return { text: text.slice(0, from) + next + text.slice(stop), start: from, end: from + next.length };
}

/** The text of a note without its marks. */
export function plainText(src: string): string {
  return parseLines(src)
    .filter((line) => line.kind !== "fence")
    .map((line) => {
      if (line.kind === "code") return src.slice(line.from, line.to);
      const signs = parseMarks(src, line.contentFrom, line.to).flatMap((mark) => [
        [mark.from, mark.innerFrom],
        [mark.innerTo, mark.to],
      ]);
      let out = "";
      let at = line.contentFrom;
      for (const [from, to] of signs.sort((a, b) => a[0]! - b[0]!)) {
        out += src.slice(at, from);
        at = to!;
      }
      return out + src.slice(at, line.to);
    })
    .join("\n");
}
