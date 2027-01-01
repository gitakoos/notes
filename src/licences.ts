/** A program that is part of the app on some system. */
export interface Part {
  name: string;
  version: string;
  licence: string;
  /** The places of its texts in `texts`. */
  texts: number[];
  /** The program it is a part of, when that is not the app itself. */
  within?: string;
}

/** What `scripts/licences.ts` writes; `own` is the text of this app's licence. */
export interface Licences {
  own: number;
  parts: Part[];
  texts: string[];
}

/** The parts with every word of the search in their name or licence. */
export function findParts(parts: readonly Part[], query: string): Part[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return parts.filter(({ name, licence }) => words.every((word) => `${name} ${licence}`.toLowerCase().includes(word)));
}

/** A line at least this long was broken only because it was full. */
const FULL_LINE = 55;

/** A licence without the line breaks and indents of its file, so that it fits any width. */
export const flowing = (text: string): string =>
  text
    .split("\n")
    .map((line) => line.trim())
    .reduce((all, line, at, lines) => all + (at === 0 ? "" : line && (lines[at - 1]?.length ?? 0) >= FULL_LINE ? " " : "\n") + line, "");
