import { typedAddress } from "./address";

/**
 * The markdown a note can carry, kept as plain characters in its text: ==highlight==, **bold**, *italic*, ~~strike~~,
 * <u>underline</u>, `code`, ``` fenced code ```, "> quote", "- list", "- [ ] task", "# heading", | tables |, [[links]] to
 * notes, ![[pictures]], [words](address), an address by itself or in <>, @2027-01-05 14:30 for a reminder,
 * a line of "---", and indentation.
 */

export type InlineKind = "bold" | "italic" | "strike" | "underline" | "mark";
export type MarkKind = InlineKind | "code" | "link" | "image" | "web" | "reminder";
export type Format = InlineKind | "code" | "codeblock" | "quote" | "list" | "task" | "heading";

/** One mark in the text, with its signs from `from` to `to` and without them from `innerFrom` to `innerTo`. */
export interface Mark {
  kind: MarkKind;
  from: number;
  to: number;
  innerFrom: number;
  innerTo: number;
  /** What a link goes to: a note's title, a file's name or an address. Of a reminder its time, as "2027-01-05 14:30". */
  target?: string;
}

/** What a line of the text is. "fence" is the ``` line before or after "code", "columns" the line of dashes under the head of a table. */
export type LineKind = "text" | "fence" | "code" | "quote" | "bullet" | "number" | "task" | "heading" | "rule" | "row" | "columns";

/** A cell of a table: its words from `from` to `to`, and all between its two lines from `start` to `end`. */
export interface Cell {
  from: number;
  to: number;
  start: number;
  end: number;
}

/** A row of a table. */
export interface Row {
  isHead: boolean;
  isLast: boolean;
  cells: Cell[];
  /** How wide each column of the table is beside the others, from the longest words in it. */
  widths: readonly number[];
}

export interface Line {
  kind: LineKind;
  from: number;
  to: number;
  /** Where the content starts, after a list, heading or quote sign. */
  contentFrom: number;
  /** How deep a list item is, from 0; of a heading its level, from 1. */
  indent: number;
  /** Where the letter of a task is that says whether it is done. */
  boxAt?: number;
  isDone?: boolean;
  row?: Row;
}

const MARKS: { open: string; close: string; kind: MarkKind; isWord?: boolean }[] = [
  { open: "==", close: "==", kind: "mark" },
  { open: "**", close: "**", kind: "bold" },
  { open: "~~", close: "~~", kind: "strike" },
  { open: "<u>", close: "</u>", kind: "underline" },
  { open: "`", close: "`", kind: "code" },
  { open: "*", close: "*", kind: "italic" },
  { open: "__", close: "__", kind: "bold", isWord: true },
  { open: "_", close: "_", kind: "italic", isWord: true },
];

const NOTE_LINK = /(!?)\[\[([^[\]|\n]+)(?:\|([^[\]\n]*))?\]\]/y;
const WEB_LINK = /!?\[([^[\]\n]+)\]\(\s*<?((?:[^()<>\s]|\([^()<>\s]*\))+)>?(?:\s+"[^"\n]*")?\s*\)/y;
const LINK_START = /[[!<hw]/i;

/** The link that starts at a place of the text, if there is one. */
function linkAt(src: string, at: number, to: number): Mark | null {
  NOTE_LINK.lastIndex = WEB_LINK.lastIndex = at;
  const note = NOTE_LINK.exec(src);
  if (note) {
    const [whole, bang, name, words] = note;
    const end = at + whole.length;
    const innerFrom = end - 2 - (words || name!).length - (words === "" ? 1 : 0);
    return { kind: bang ? "image" : "link", from: at, to: end, innerFrom, innerTo: innerFrom + (words || name!).length, target: name!.replace(/\\$/, "").trim() };
  }
  const web = WEB_LINK.exec(src);
  return web ? { kind: "web", from: at, to: at + web[0].length, innerFrom: at + web[0].indexOf("[") + 1, innerTo: at + web[0].indexOf("[") + 1 + web[1]!.length, target: web[2] } : addressAt(src, at, to);
}

/** The address that stands by itself at a place of the text, or between < and >. */
function addressAt(src: string, at: number, to: number): Mark | null {
  const innerFrom = src[at] === "<" ? at + 1 : at;
  const address = typedAddress(src, innerFrom, to);
  const innerTo = innerFrom + address.length;
  if (!address || (innerFrom > at && src[innerTo] !== ">")) return null;
  return { kind: "web", from: at, to: innerTo + innerFrom - at, innerFrom, innerTo, target: /^www\./i.test(address) ? `https://${address}` : address };
}

const REMINDER = /@(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)(?![\d:])/y;

/** The reminder that starts at a place of the text, if there is one and its day exists. */
function reminderAt(src: string, at: number): Mark | null {
  REMINDER.lastIndex = at;
  const found = isWordSign(src[at - 1]) ? null : REMINDER.exec(src);
  if (!found) return null;
  const [year, month, day, hour, minute] = found.slice(1).map(Number) as [number, number, number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || hour > 23 || minute > 59) return null;
  const to = at + found[0].length;
  return { kind: "reminder", from: at, to, innerFrom: at + 1, innerTo: to, target: found[0].slice(1) };
}

const isWordSign = (sign: string | undefined): boolean => sign !== undefined && /[\p{L}\p{N}_/]/u.test(sign);

/** The marks of src[from, to), an outer one before the ones in it. A mark that is not closed is plain text. */
export function parseMarks(src: string, from: number, to: number, out: Mark[] = []): Mark[] {
  let i = from;
  while (i < to) {
    const link = src[i] === "@" ? reminderAt(src, i) : LINK_START.test(src[i]!) ? linkAt(src, i, to) : null;
    if (link && link.to <= to) {
      out.push(link);
      if (link.kind === "web" && link.innerFrom > link.from) out.push(...parseMarks(src, link.innerFrom, link.innerTo).filter(({ kind }) => kind !== "web"));
      i = link.to;
      continue;
    }
    const sign = MARKS.find((m) => src.startsWith(m.open, i) && !(m.isWord && isWordSign(src[i - 1])));
    if (!sign) {
      i++;
      continue;
    }
    const innerFrom = i + sign.open.length;
    let close = src.indexOf(sign.close, innerFrom);
    if (sign.kind === "italic") {
      while (close !== -1 && src[close + 1] === "*") close = src.indexOf("*", close + 2);
    }
    // (snake_case and the lines of a path are words, not marks)
    if (sign.isWord) while (close !== -1 && isWordSign(src[close + sign.close.length])) close = src.indexOf(sign.close, close + 1);
    const loose = (sign.kind === "mark" || sign.isWord) && (/\s/.test(src[innerFrom] ?? " ") || /\s/.test(src[close - 1] ?? " "));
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
const LIST_ITEM = /^(\s*)([-*+]|\d+\.)\s+/;
const TASK = /^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])\](?:\s+|$)/;
const HEADING = /^(#{1,6})\s+/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const COLUMNS = /^\s*\|?(?:\s*:?-+:?\s*\|)+(?:\s*:?-+:?\s*)?$/;
const QUOTE = /^>\s?/;
const isFence = (text: string): boolean => text.trimStart().startsWith("```");

/** The cells of a table's row. A `|` after a backslash is a part of the words. */
function cellsOf(text: string, from: number): Cell[] {
  const cells: Cell[] = [];
  const end = text.trimEnd().length;
  let start = text.length - text.trimStart().length;
  if (text[start] === "|") start++;
  for (let at = start; at <= end; at++) {
    const isEnd = at === end;
    if (!isEnd && (text[at] !== "|" || text[at - 1] === "\\")) continue;
    if (isEnd && start === end) break;
    const words = text.slice(start, at);
    const lead = words.trim() ? words.length - words.trimStart().length : Math.min(1, words.length);
    cells.push({ from: from + start + lead, to: from + start + Math.max(lead, words.trimEnd().length), start: from + start, end: from + at });
    start = at + 1;
  }
  return cells;
}

const MIN_COLUMN = 4;
const MAX_COLUMN = 40;

/** Turns the lines of a table, from its head to its last row, into rows. */
function toRows(lines: Line[], first: number, last: number, src: string): void {
  const rows = lines.slice(first, last + 1).map((line) => cellsOf(src.slice(line.from, line.to), line.from));
  const columns = rows[0]!.length;
  const widths = Array.from({ length: columns }, (_, column) => Math.min(MAX_COLUMN, Math.max(MIN_COLUMN, ...rows.map((cells, index) => (index === 1 || !cells[column] ? 0 : cells[column].to - cells[column].from)))));
  rows.forEach((cells, index) => {
    const line = lines[first + index]!;
    lines[first + index] = index === 1 ? { ...line, kind: "columns" } : { ...line, kind: "row", contentFrom: line.from, indent: 0, row: { isHead: index === 0, isLast: first + index === last, cells, widths } };
  });
}

/** Makes tables of the lines that are one: a head, a line of dashes for as many columns, and what follows with a `|` in it. */
function findTables(lines: Line[], src: string): Line[] {
  const textOf = (line: Line | undefined): string => (line ? src.slice(line.from, line.to) : "");
  for (let index = 0; index + 1 < lines.length; index++) {
    const [head, under] = [lines[index]!, lines[index + 1]!];
    if (head.kind !== "text" || under.kind === "code" || under.kind === "fence" || !textOf(head).includes("|") || !COLUMNS.test(textOf(under))) continue;
    if (cellsOf(textOf(head), 0).length !== cellsOf(textOf(under), 0).length) continue;
    let last = index + 1;
    while (lines[last + 1]?.kind === "text" && textOf(lines[last + 1]).includes("|")) last++;
    toRows(lines, index, last, src);
    index = last;
  }
  return lines;
}

function lineOf(text: string, from: number): Line {
  const line: Line = { kind: "text", from, to: from + text.length, contentFrom: from, indent: 0 };
  const quote = QUOTE.exec(text);
  if (quote) return { ...line, kind: "quote", contentFrom: from + quote[0].length };
  const heading = HEADING.exec(text);
  if (heading) return { ...line, kind: "heading", contentFrom: from + heading[0].length, indent: heading[1]!.length };
  if (RULE.test(text)) return { ...line, kind: "rule" };
  const item = LIST_ITEM.exec(text);
  if (!item) return line;
  const indent = Math.min(MAX_INDENT, Math.floor(item[1]!.replaceAll("\t", "  ").length / 2));
  const task = TASK.exec(text);
  if (task) return { ...line, kind: "task", contentFrom: from + task[0].length, indent, boxAt: from + task[1]!.length, isDone: task[2] !== " " };
  return { ...line, kind: /\d/.test(item[2]!) ? "number" : "bullet", contentFrom: from + item[0].length, indent };
}

/** The lines of a note's text and what each of them is. */
export function parseLines(src: string): Line[] {
  let from = 0;
  let inCode = false;
  const lines = src.split("\n").map((text): Line => {
    const line = lineOf(text, from);
    from = line.to + 1;
    const plain = { from: line.from, to: line.to, contentFrom: line.from, indent: 0 };
    if (isFence(text)) {
      inCode = !inCode;
      return { ...plain, kind: "fence" };
    }
    return inCode ? { ...plain, kind: "code" } : line;
  });
  return findTables(lines, src);
}

/** What a new line after this one starts with: the next sign of a list or a quote. An item left empty ends its list. */
export function nextLineSign(line: string): { sign: string; ends: boolean } {
  const lead = TASK.exec(line)?.[0] ?? LIST_ITEM.exec(line)?.[0] ?? QUOTE.exec(line)?.[0] ?? "";
  if (lead && !line.slice(lead.length).trim()) return { sign: "", ends: true };
  return { sign: lead.replace(/\d+/, (number) => String(Number(number) + 1)).replace(/\[[xX]\]/, "[ ]"), ends: false };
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

const WRAP: Record<InlineKind | "code", [string, string]> = {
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

const LINE_LEAD = /^(?:\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?|#{1,6}\s+|>\s?|\s+)/;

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

const isInline = (format: Format): format is InlineKind | "code" => format in WRAP;

/** The signs of a line that say what it is; another one takes their place. */
const LINE_SIGN = /^(\s*)(?:(?:[-*+]|\d+\.)\s+(?:\[[ xX]\](?:\s+|$))?|#{1,6}\s+|>\s?)?/;
type LineFormat = "quote" | "list" | "task" | "heading";
const SIGNS: Record<LineFormat, (line: string) => boolean> = {
  quote: (line) => QUOTE.test(line),
  heading: (line) => HEADING.test(line),
  task: (line) => TASK.test(line),
  list: (line) => /^\s*[-*+]\s/.test(line) && !TASK.test(line),
};
const SIGN: Record<Exclude<LineFormat, "heading">, string> = { quote: "> ", list: "- ", task: "- [ ] " };
const MAX_HEADING = 3;

/** A line with the sign of a format in the place of the one it has, or without a sign when `isOff`. A heading gets smaller each time, then it is text again. */
function signed(line: string, format: LineFormat, isOff: boolean): string {
  const [old, space] = LINE_SIGN.exec(line)!;
  const words = line.slice(old.length);
  const keepsSpace = format === "list" || format === "task" ? space! : "";
  if (format !== "heading") return keepsSpace + (isOff ? "" : SIGN[format]) + words;
  const level = (HEADING.exec(line)?.[1]!.length ?? 0) + 1;
  return level > MAX_HEADING ? words : `${"#".repeat(level)} ${words}`;
}

/** Applies a mark to the selected range of a text, or takes it off when the range already has it. */
export function toggleFormat(text: string, start: number, end: number, format: Format): Edit {
  if (!text.slice(start, end).trim()) return { text, start, end };
  if (isInline(format)) {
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
  const lines = block.split("\n");
  const all = lines.every((line) => SIGNS[format](line) || !line.trim());
  const next = lines.map((line) => (line.trim() ? signed(line, format, all) : line)).join("\n");
  return { text: text.slice(0, from) + next + text.slice(stop), start: from, end: from + next.length };
}

/** The word a place in a text is in or beside. */
function wordAt(text: string, at: number): [number, number] {
  const before = /[\p{L}\p{N}_]*$/u.exec(text.slice(0, at))![0].length;
  const after = /^[\p{L}\p{N}_]*/u.exec(text.slice(at))![0].length;
  return [at - before, at + after];
}

/** Gives the line of a place the sign of a list, a heading or a quote, or takes the same one off. */
function signLine(text: string, at: number, line: Line, format: LineFormat): Edit {
  const words = text.slice(line.from, line.to);
  const next = signed(words, format, SIGNS[format](words));
  const cursor = Math.max(line.from + LINE_SIGN.exec(next)![0].length, at + next.length - words.length);
  return { text: text.slice(0, line.from) + next + text.slice(line.to), start: cursor, end: cursor };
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
  if (format === "codeblock") return toggleCodeAt(text, cursor, lines, line);
  if (!isInline(format)) return signLine(text, cursor, line, format);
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

/** Words of a text without their signs, highlighted or not. */
export interface Words {
  text: string;
  isMarked: boolean;
}

/** A part of the text without the signs of its marks, and without its pictures. */
function wordsIn(src: string, from: number, to: number): Words[] {
  const marks = parseMarks(src, from, to);
  const signs = marks.flatMap((mark) => (mark.kind === "image" ? [[mark.from, mark.to]] : [[mark.from, mark.innerFrom], [mark.innerTo, mark.to]]));
  const isMarked = (at: number): boolean => marks.some(({ kind, innerFrom, innerTo }) => kind === "mark" && innerFrom <= at && at < innerTo);
  const out: Words[] = [];
  let at = from;
  for (const [start, end] of [...signs.sort((a, b) => a[0]! - b[0]!), [to, to]]) {
    if (start! > at) out.push({ text: src.slice(at, start), isMarked: isMarked(at) });
    at = Math.max(at, end!);
  }
  return out;
}

const withoutSigns = (src: string, from: number, to: number): string => wordsIn(src, from, to).map(({ text }) => text).join("");

const hasWords = ({ kind }: Line): boolean => kind !== "fence" && kind !== "rule" && kind !== "columns";

/** The words of one line without its marks. */
export function lineWords(src: string, line: Line): string {
  if (!hasWords(line)) return "";
  if (line.kind === "code") return src.slice(line.from, line.to);
  if (line.row) return line.row.cells.map(({ from, to }) => withoutSigns(src, from, to)).join("\t");
  return withoutSigns(src, line.contentFrom, line.to);
}

/** The text of a note without its marks. */
export const plainText = (src: string): string =>
  parseLines(src)
    .filter(hasWords)
    .map((line) => lineWords(src, line))
    .join("\n");

/** A line of the start of a note; a task has its box. */
export interface PreviewLine {
  words: Words[];
  box?: "open" | "done";
}

/** More of a text than this is never seen in a list. */
const PREVIEW_CHARS = 600;

/** The first lines of a note that have words in them. */
export function previewOf(src: string, max: number): PreviewLine[] {
  const start = src.slice(0, PREVIEW_CHARS);
  return parseLines(start)
    .filter(({ kind }) => kind !== "fence" && kind !== "rule" && kind !== "columns")
    .map(({ kind, from, to, contentFrom, row, isDone }): PreviewLine => ({
      words: kind === "code" ? [{ text: start.slice(from, to), isMarked: false }] : (row?.cells ?? [{ from: contentFrom, to }]).flatMap((part, at) => [...(at ? [{ text: " ", isMarked: false }] : []), ...wordsIn(start, part.from, part.to)]),
      ...(kind === "task" ? { box: isDone ? "done" : "open" } : {}),
    }))
    .filter(({ words }) => words.some(({ text }) => text.trim()))
    .slice(0, max);
}
