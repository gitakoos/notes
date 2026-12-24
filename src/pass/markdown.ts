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
  const lineStart = src.slice(0, start).lastIndexOf("\n") + 1;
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
  const from = text.slice(0, start).lastIndexOf("\n") + 1;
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

/** The word a place in a text is in or beside. */
function wordAt(text: string, at: number): [number, number] {
  const before = /[\p{L}\p{N}_]*$/u.exec(text.slice(0, at))![0].length;
  const after = /^[\p{L}\p{N}_]*/u.exec(text.slice(at))![0].length;
  return [at - before, at + after];
}

/** Gives a line the sign of a list or a quote, in the place of another sign it has, or takes the same one off. */
function signLine(text: string, at: number, line: Line, format: "list" | "quote"): Edit {
  const words = text.slice(line.from, line.to);
  const item = LIST_ITEM.exec(words);
  const old = item?.[0] ?? QUOTE.exec(words)?.[0] ?? "";
  const has = format === "list" ? item !== null && !/\d/.test(item[2]!) : !item && old !== "";
  const start = line.from + (format === "list" ? (item?.[1]!.length ?? 0) : 0);
  const end = line.from + old.length;
  const sign = has ? "" : format === "list" ? "- " : "> ";
  const next = start + sign.length + Math.max(0, at - end);
  return { text: text.slice(0, start) + sign + text.slice(end), start: next, end: next };
}

/** Puts a line in a code block, or takes away the fences of the one it is in. */
function toggleCodeAt(text: string, at: number, lines: readonly Line[], line: Line): Edit {
  if (line.kind !== "code" && line.kind !== "fence") {
    const next = at + "```\n".length;
    return { text: `${text.slice(0, line.from)}\`\`\`\n${text.slice(line.from, line.to)}\n\`\`\`${text.slice(line.to)}`, start: next, end: next };
  }
  const fences = lines.filter(({ kind }) => kind === "fence");
  const before = fences.filter((fence) => fence.from <= line.from).length;
  const opening = before - (before % 2 || 2);
  const [first, last] = [fences[opening]!, fences[opening + 1]];
  const inside = text.slice(Math.min(first.to + 1, text.length), last ? Math.max(first.to + 1, last.from - 1) : text.length);
  const next = first.from + Math.min(inside.length, Math.max(0, at - first.to - 1));
  return { text: text.slice(0, first.from) + inside + (last ? text.slice(last.to) : ""), start: next, end: next };
}

/** Whether a mark was just opened at a place and has nothing in it yet. */
function isOpenedAt(text: string, at: number, open: string, close: string): boolean {
  if (text.slice(at - open.length, at) !== open || !text.startsWith(close, at)) return false;
  return open !== "*" || /\**$/.exec(text.slice(0, at))![0].length % 2 === 1;
}

/** Applies a mark where nothing is selected: to the word at the cursor, to its line, or opened there for what is typed next. The cursor stays at what it was in. */
export function formatAtCursor(text: string, cursor: number, format: Format): Edit {
  const lines = parseLines(text);
  const line = lines.find(({ to }) => cursor <= to)!;
  if (format === "quote" || format === "list") return signLine(text, cursor, line, format);
  if (format === "codeblock") return toggleCodeAt(text, cursor, lines, line);
  if (line.kind === "code" || line.kind === "fence") return { text, start: cursor, end: cursor };
  const at = Math.max(cursor, line.contentFrom);
  const [open, close] = WRAP[format];
  const around = parseMarks(text, line.contentFrom, line.to).find((mark) => mark.kind === format && mark.innerFrom <= at && at <= mark.innerTo);
  if (around || isOpenedAt(text, at, open, close)) {
    const [innerFrom, innerTo] = around ? [around.innerFrom, around.innerTo] : [at, at];
    return { text: text.slice(0, innerFrom - open.length) + text.slice(innerFrom, innerTo) + text.slice(innerTo + close.length), start: at - open.length, end: at - open.length };
  }
  const [start, end] = wordAt(text, at);
  return { text: text.slice(0, start) + open + text.slice(start, end) + close + text.slice(end), start: at + open.length, end: at + open.length };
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
