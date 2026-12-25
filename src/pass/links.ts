import { parseLines, parseMarks, type Mark } from "./markdown";
import type { Note } from "./model";

/** How titles are compared: a link cannot have `[`, `]` or `|` in it. */
const keyOf = (title: string): string => linkName(title).normalize("NFC").toLowerCase();

/** A title as it can stand in a link. */
export const linkName = (title: string): string =>
  title
    .replace(/[[\]|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The names a link can mean, the likeliest first: all of it, without its heading, and without the folders before it. */
function namesIn(target: string): string[] {
  const whole = target.replace(/\.md$/i, "");
  const plain = whole.split("#")[0]!.replace(/\.md$/i, "");
  return [whole, plain, plain.split("/").at(-1)!].map(keyOf).filter(Boolean);
}

/** A mark with the way another one is written in its place: in a table a `|` would end the cell. */
export interface PlacedMark extends Mark {
  written: (mark: string) => string;
}

const asIs = (mark: string): string => mark;
const inCell = (mark: string): string => mark.replaceAll("|", "\\|");

/** The marks of a text, outside of code. */
export const marksIn = (text: string): PlacedMark[] =>
  parseLines(text).flatMap((line) => {
    if (line.kind === "code" || line.kind === "fence") return [];
    const marks = line.row ? line.row.cells.flatMap(({ from, to }) => parseMarks(text, from, to)) : parseMarks(text, line.contentFrom, line.to);
    return marks.map((mark) => ({ ...mark, written: line.row ? inCell : asIs }));
  });

/** The links and pictures in a text, outside of code. */
export const linksIn = (text: string): PlacedMark[] => (text.includes("[[") ? marksIn(text).filter(({ kind }) => kind === "link" || kind === "image") : []);

const known = new WeakMap<Note, string[]>();

/** What a note links to. Notes are never changed in place, so each is only looked through once. */
function targetsOf(note: Note): string[] {
  const found = known.get(note) ?? linksIn(note.text).flatMap(({ kind, target }) => (kind === "link" && target ? [target] : []));
  known.set(note, found);
  return found;
}

/** The notes of a vault by their titles. */
export class NoteIndex {
  private readonly byTitle = new Map<string, Note[]>();

  constructor(private readonly notes: readonly Note[]) {
    for (const note of notes) {
      const key = keyOf(note.title);
      if (!key || note.local === "draft") continue;
      const same = this.byTitle.get(key);
      if (same) same.push(note);
      else this.byTitle.set(key, [note]);
    }
  }

  /** The note a link means. Of more with one title it is the one in the same folder, then the one changed last. */
  find(target: string, folderId: string | null = null): Note | undefined {
    for (const name of namesIn(target)) {
      const same = this.byTitle.get(name);
      if (same) return same.find((note) => note.folderId === folderId) ?? same.reduce((newest, note) => (note.modified > newest.modified ? note : newest));
    }
    return undefined;
  }

  /** The other notes that link to one. */
  linkingTo(note: Note): Note[] {
    return this.notes.filter((other) => other.id !== note.id && targetsOf(other).some((target) => this.find(target, other.folderId)?.id === note.id));
  }

  /** The pairs of notes with a link between them, each once. */
  pairs(): [Note, Note][] {
    const pairs = new Map<string, [Note, Note]>();
    for (const from of this.notes) {
      for (const target of targetsOf(from)) {
        const to = this.find(target, from.folderId);
        if (to && to.id !== from.id) pairs.set([from.id, to.id].sort().join(" "), [from, to]);
      }
    }
    return [...pairs.values()];
  }
}

/** The title a new note gets from a link that has no note yet. */
export const titleIn = (target: string): string => (target.split("#")[0]!.trim().split("/").at(-1) ?? "").replace(/\.md$/i, "").trim();

/** A text with the links to a note changed from its old title to the next one; what stands after `#` or `|` stays. `isLink` says which links go to it. */
export function relinked(text: string, old: string, next: string, isLink: (target: string) => boolean): string {
  let out = text;
  for (const { kind, from, target } of linksIn(text).reverse()) {
    if (kind !== "link" || !target || !isLink(target)) continue;
    const isWhole = keyOf(target) === keyOf(old);
    const heading = isWhole || !target.includes("#") ? "" : target.slice(target.indexOf("#"));
    const at = out.indexOf(target, from);
    out = out.slice(0, at) + linkName(next) + heading + out.slice(at + target.length);
  }
  return out;
}

/** The link that is being typed before the cursor: where its name starts and what there is of it. */
export function typedLink(line: string, at: number): { from: number; typed: string } | null {
  const open = line.lastIndexOf("[[", at - 1);
  const typed = line.slice(open + 2, at);
  return open < 0 || open + 2 > at || /[[\]|]/.test(typed) ? null : { from: open + 2, typed };
}
