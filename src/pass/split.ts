import { bytesOf, MAX_ITEM_BYTES, MAX_NAME, MAX_TEXT, weightOf } from "./lengths";
import { linkName } from "./links";
import { parseLines, plainText, type Line } from "./markdown";
import { cleanTitle } from "./title";

/** What becomes of a note that is too long: as few notes as it takes, one for each heading, or it stays as it is. */
export type Split = "parts" | "headings" | "whole";

export interface Piece {
  title: string;
  text: string;
}

/** A part gets less than a note can have, so that something can still be written into it. */
const MAX_PART_CHARS = 20_000;
const MAX_PART_BYTES = 32_000;

const isSmall = (text: string): boolean => text.length <= MAX_PART_CHARS && bytesOf(text) <= MAX_PART_BYTES;

const cutAt = (text: string, places: readonly number[]): string[] => [0, ...places].map((from, index) => text.slice(from, places[index] ?? text.length)).filter(Boolean);

/** A text cut before each of its highest headings, but not at its start; null when there is none to cut at. */
function sectionsOf(text: string): string[] | null {
  const headings = parseLines(text).filter(({ kind, from }) => kind === "heading" && from > 0);
  if (!headings.length) return null;
  const highest = Math.min(...headings.map(({ indent }) => indent));
  return cutAt(text, headings.filter(({ indent }) => indent === highest).map(({ from }) => from));
}

/** A text cut after its empty lines outside of code; null when there is none to cut at. */
function paragraphsOf(text: string): string[] | null {
  const lines = parseLines(text);
  const starts = lines.flatMap((line, index) => (index > 0 && isEmpty(text, lines[index - 1]!) && !isEmpty(text, line) && line.kind !== "code" ? [line.from] : []));
  return starts.length ? cutAt(text, starts) : null;
}

const isEmpty = (text: string, { kind, from, to }: Line): boolean => kind === "text" && !text.slice(from, to).trim();

/** A long line in pieces, cut at a space where there is one. */
function wordsOf(line: string): string[] {
  const out: string[] = [];
  let rest = line;
  while (!isSmall(rest)) {
    const end = Math.floor(MAX_PART_BYTES / 4);
    const space = rest.lastIndexOf(" ", end);
    const cut = space > end / 2 ? space + 1 : /[\uD800-\uDBFF]/.test(rest[end - 1]!) ? end - 1 : end;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return [...out, rest];
}

/** One paragraph by its lines. A block of code that is cut is closed, and opened again in the next part. */
function linesOf(text: string): string[] {
  const out: string[] = [];
  let part = "";
  let fence = "";
  for (const { kind, from, to } of parseLines(text)) {
    const line = text.slice(from, Math.min(to + 1, text.length));
    const isEnd = kind === "fence" && fence !== "";
    if (kind === "fence") fence = isEnd ? "" : line.trimEnd();
    for (const piece of wordsOf(line)) {
      if (part && !isEnd && !isSmall(part + piece)) {
        const isCut = kind === "code";
        out.push(isCut ? `${part.replace(/\n?$/, "\n")}${closing(fence)}\n` : part);
        part = isCut ? `${fence}\n` : "";
      }
      part += piece;
    }
  }
  return part ? [...out, part] : out;
}

const closing = (fence: string): string => /^\s*(`+|~+)/.exec(fence)?.[1] ?? "```";

/** A text in parts that are each small enough: at its headings, else between its paragraphs, else between its lines. */
function partsOf(text: string): string[] {
  if (isSmall(text)) return [text];
  const cut = sectionsOf(text) ?? paragraphsOf(text);
  return cut ? joined(cut.flatMap(partsOf)) : linesOf(text);
}

/** Neighbours together as long as they are small enough. */
function joined(parts: readonly string[]): string[] {
  const out: string[] = [];
  for (const part of parts) {
    const last = out.at(-1);
    if (last !== undefined && isSmall(last + part)) out[out.length - 1] = last + part;
    else out.push(part);
  }
  return out;
}

/** Whether a text begins with a heading like the ones it is cut at, not with an introduction or the title over them. */
function startsWithSection(text: string): boolean {
  const [first, ...rest] = parseLines(text).filter(({ kind, from }, index) => index === 0 || (kind === "heading" && from > 0));
  return first?.kind === "heading" && first.indent === Math.min(...rest.map(({ indent }) => indent));
}

/** The words of the heading a part begins with. */
function headingOf(text: string): string {
  const [first] = parseLines(text);
  return first?.kind === "heading" ? plainText(text.slice(first.contentFrom, first.to)).trim() : "";
}

/** A long note as more notes. The first one keeps the title and lists the others at its end. */
export function splitNote(title: string, text: string, split: Exclude<Split, "whole">): Piece[] {
  const cut = split === "headings" ? (sectionsOf(text) ?? [text]).flatMap(partsOf) : partsOf(text);
  if (cut.length < 2) return [{ title, text }];
  const list = (rest: readonly Piece[]): string => rest.map((piece) => `- [[${linkName(piece.title)}]]`).join("\n");
  const base = cleanTitle(title);
  const named = (parts: readonly string[]): Piece[] =>
    parts.map((part, index) => {
      const heading = headingOf(part).slice(0, MAX_NAME / 2);
      const ending = ` (${index + 2})${heading && `: ${heading}`}`;
      return { title: cleanTitle(base.slice(0, MAX_NAME - ending.length) + ending), text: part.trimEnd() };
    });
  const [first = "", ...rest] = cut;
  const isOwnPart = split === "headings" && rest.some((part) => headingOf(part)) && startsWithSection(text);
  const others = named(isOwnPart ? cut : rest);
  const head = isOwnPart ? "" : first.trimEnd();
  const whole = [head, list(others)].filter(Boolean).join("\n\n");
  if (whole.length <= MAX_TEXT && weightOf({ title, text: whole }) <= MAX_ITEM_BYTES) return [{ title, text: whole }, ...others];
  const all = named(cut);
  if (split === "headings" && !isSmall(list(all))) return splitNote(title, text, "parts");
  return [{ title, text: list(all) }, ...all];
}
