import { plainText } from "./markdown";
import { isSection, type Note } from "./model";
import { fieldsOf } from "./waiting";

/** Lower case without accents, so "arvizturo" finds "árvíztűrő". */
export function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const wordsOf = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean);

interface Folded {
  title: string;
  text: string;
}

const foldedNotes = new WeakMap<Note, Folded>();

function folded(note: Note): Folded {
  const known = foldedNotes.get(note);
  if (known) return known;
  const fields = fieldsOf(note).filter((field) => field.kind === "text").map((field) => `${field.name} ${field.value}`);
  const made = { title: fold(note.title), text: fold([note.text, ...fields].join("\n")) };
  foldedNotes.set(note, made);
  return made;
}

/** The notes whose title has every word of the query, and the others that have them in the title and the text together, both in the order given. */
export function findNotes(notes: readonly Note[], query: string): { inTitle: Note[]; inText: Note[] } {
  const words = wordsOf(query);
  const inTitle: Note[] = [];
  const inText: Note[] = [];
  if (words.length) {
    for (const note of notes) {
      const { title, text } = folded(note);
      if (words.every((word) => title.includes(word))) inTitle.push(note);
      else if (words.every((word) => title.includes(word) || text.includes(word))) inText.push(note);
    }
  }
  return { inTitle, inText };
}

/** The notes that have every word of the query in their text, whatever their title is. */
export function findInTexts(notes: readonly Note[], query: string): Note[] {
  const words = wordsOf(query);
  return words.length ? notes.filter((note) => words.every((word) => folded(note).text.includes(word))) : [];
}

const shownTexts = new WeakMap<Note, Folded>();

/** Where words stand in a text, whatever marks, capitals, accents and line breaks are between them; null when they are not there. */
export function findPassage(text: string, words: string): Range | null {
  const read = (from: string): { joined: string; at: number[] } => {
    let last = " ";
    const signs = [...from.matchAll(/[^]/gu)].flatMap(({ 0: sign, index }) => {
      if (/[*_=~`|\\]/.test(sign)) return [];
      const shown = /\s/.test(sign) ? " " : fold(sign);
      if (shown === " " && last === " ") return [];
      last = shown;
      return [{ sign: shown, at: index }];
    });
    return { joined: signs.map(({ sign }) => sign).join(""), at: signs.flatMap(({ sign, at }) => Array<number>(sign.length).fill(at)) };
  };
  const own = read(text);
  const wanted = read(words.trim());
  const from = wanted.joined ? own.joined.indexOf(wanted.joined) : -1;
  if (from < 0) return null;
  const end = own.at[from + wanted.joined.length - 1]!;
  return { from: own.at[from]!, to: end + String.fromCodePoint(text.codePointAt(end)!).length };
}

/** The notes that have any word of a query in their title or text, the ones with the most of them first. The fields are left out: this is for the assistant. */
export function rankNotes(notes: readonly Note[], query: string): Note[] {
  const words = [...new Set(wordsOf(query))];
  const ranked = notes.flatMap((note) => {
    const known = shownTexts.get(note) ?? { title: fold(note.title), text: fold(note.text) };
    shownTexts.set(note, known);
    const inTitle = words.filter((word) => known.title.includes(word)).length;
    const inText = words.filter((word) => !known.title.includes(word) && known.text.includes(word)).length;
    return inTitle + inText ? [{ note, rank: (inTitle + inText) * 10 + inTitle }] : [];
  });
  return ranked.sort((a, b) => b.rank - a.rank || (a.note.modified < b.note.modified ? 1 : -1)).map(({ note }) => note);
}

export interface Range {
  from: number;
  to: number;
}

/** Every place of a phrase in a text, whatever the case and the accents. */
export function findRanges(text: string, phrase: string): Range[] {
  const wanted = fold(phrase.trim());
  if (!wanted) return [];
  let plain = "";
  const starts: number[] = [];
  let at = 0;
  for (const char of text) {
    const part = fold(char);
    for (let i = 0; i < part.length; i++) starts.push(at);
    plain += part;
    at += char.length;
  }
  starts.push(at);
  const ranges: Range[] = [];
  for (let found = plain.indexOf(wanted); found >= 0; found = plain.indexOf(wanted, found + wanted.length)) ranges.push({ from: starts[found]!, to: starts[found + wanted.length]! });
  return ranges;
}

/** A piece of text with the part that was looked for. */
export interface Snippet {
  before: string;
  hit: string;
  after: string;
}

const BEFORE = 32;
const AFTER = 120;

function cut(line: string, { from, to }: Range): Snippet {
  const start = from > BEFORE ? line.lastIndexOf(" ", from - BEFORE / 2) + 1 : 0;
  return { before: `${start ? "…" : ""}${line.slice(start, from).trimStart()}`, hit: line.slice(from, to), after: line.slice(to, to + AFTER) };
}

/** The text of a note and of its sections, as they stand under each other. */
export const wholeText = (note: Note): string => [note.text, ...fieldsOf(note).filter((field) => isSection(field, note)).map(({ value }) => value)].join("\n");

/** The first line of a note that has a word of the query. */
export function snippetOf(note: Note, query: string): Snippet | null {
  const lines = plainText(wholeText(note)).split("\n");
  for (const phrase of [fold(query.trim()), ...wordsOf(query)]) {
    const line = lines.find((l) => fold(l).includes(phrase));
    const range = line === undefined ? undefined : findRanges(line, phrase)[0];
    if (range) return cut(line!, range);
  }
  return null;
}

/** The first places of a phrase in one note's text, at most `max`, with the line it is in. The range is in the text with its marks. */
export function findInNote(text: string, phrase: string, max: number): (Range & { snippet: Snippet })[] {
  return findRanges(text, phrase).slice(0, max).map((range) => {
    const lineFrom = text.lastIndexOf("\n", range.from - 1) + 1;
    const lineTo = text.indexOf("\n", range.to);
    return { ...range, snippet: cut(text.slice(lineFrom, lineTo < 0 ? undefined : lineTo), { from: range.from - lineFrom, to: range.to - lineFrom }) };
  });
}
