import { parseLines, parseMarks, type Mark } from "./markdown";
import type { Folder, Note, VaultContent } from "./model";
import { folderPath } from "./tree";

/** How titles are compared: a link cannot have `[`, `]` or `|` in it. */
const keyOf = (title: string): string => linkName(title).normalize("NFC").toLowerCase();

/** A title as it can stand in a link. */
export const linkName = (title: string): string =>
  title
    .replace(/[[\]|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const withoutEnding = (name: string): string => name.replace(/\.md$/i, "");

/** A name with and without the heading that can stand after it. */
function readings(words: string): { name: string; heading: string }[] {
  const at = words.indexOf("#");
  return [{ name: withoutEnding(words), heading: "" }, ...(at < 0 ? [] : [{ name: withoutEnding(words.slice(0, at)), heading: words.slice(at) }])];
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

/** The names of the pictures a text shows, each once, in their order. */
export const picturesIn = (text: string): string[] => [...new Set(linksIn(text).flatMap(({ kind, target }) => (kind === "image" && target ? [target] : [])))];

/** A text without a picture of that name; a line that had nothing else goes too. */
export function withoutPicture(text: string, name: string): string {
  let out = text;
  for (const { kind, from, to, target } of linksIn(text).reverse()) {
    if (kind !== "image" || target?.toLowerCase() !== name.toLowerCase()) continue;
    const isAlone = (from === 0 || out[from - 1] === "\n") && (to === out.length || out[to] === "\n");
    out = isAlone && from > 0 ? out.slice(0, from - 1) + out.slice(to) : out.slice(0, from) + out.slice(isAlone ? to + 1 : to);
  }
  return out;
}

const known = new WeakMap<Note, string[]>();

/** What a note links to. Notes are never changed in place, so each is only looked through once. */
function targetsOf(note: Note): string[] {
  const found = known.get(note) ?? linksIn(note.text).flatMap(({ kind, target }) => (kind === "link" && target ? [target] : []));
  known.set(note, found);
  return found;
}

/** The note a link goes to, and whether it can only mean that one. */
export interface Linked {
  note: Note;
  isSure: boolean;
  /** What stands after the title, from its `#`. */
  heading: string;
}

/** The notes of a vault by their titles, and by the folders they are in where more have the same title. */
export class NoteIndex {
  private readonly byTitle = new Map<string, Note[]>();
  private readonly paths = new Map<string | null, string[]>();

  constructor(
    private readonly notes: readonly Note[],
    private readonly folders: readonly Folder[] = [],
  ) {
    for (const note of notes) {
      const key = keyOf(note.title);
      if (!key || note.local === "draft") continue;
      const same = this.byTitle.get(key);
      if (same) same.push(note);
      else this.byTitle.set(key, [note]);
    }
  }

  /** The names of the folders a note is in, from the top. */
  private pathOf({ folderId }: Note): string[] {
    const path = this.paths.get(folderId) ?? folderPath(this.folders, folderId).flatMap(({ name }) => name.split("/").map(linkName));
    this.paths.set(folderId, path);
    return path;
  }

  /** Whether the folders of a note end as these do; when `isWhole`, there are no more of them. */
  private isIn(note: Note, above: readonly string[], isWhole: boolean): boolean {
    const whole = this.pathOf(note);
    const path = isWhole ? whole : whole.slice(-above.length);
    return path.length === above.length && path.every((name, index) => keyOf(name) === above[index]);
  }

  /** Of more notes the one in the same folder is meant, then the one changed last. */
  private pick(same: readonly Note[], folderId: string | null, heading: string): Linked {
    const here = same.filter((note) => note.folderId === folderId);
    const note = here[0] ?? same.reduce((newest, one) => (one.modified > newest.modified ? one : newest));
    return { note, isSure: same.length === 1 || here.length === 1, heading };
  }

  look(target: string, folderId: string | null = null): Linked | undefined {
    const [whole, ...headed] = readings(target);
    const titled = this.byTitle.get(keyOf(whole!.name));
    if (titled) return this.pick(titled, folderId, "");
    const isWhole = target.startsWith("/");
    const parts = target.split("/");
    const ends = parts.slice(1).map((_, index) => ({ above: parts.slice(0, index + 1).filter((name) => !/^\.*$/.test(name.trim())).map(keyOf), readings: readings(parts.slice(index + 1).join("/")) }));
    for (const { above, readings: names } of ends) {
      for (const { name, heading } of names) {
        const there = above.length || isWhole ? (this.byTitle.get(keyOf(name)) ?? []).filter((note) => this.isIn(note, above, isWhole)) : [];
        if (there.length) return this.pick(there, folderId, heading);
      }
    }
    for (const { name, heading } of headed) {
      const same = this.byTitle.get(keyOf(name));
      if (same) return this.pick(same, folderId, heading);
    }
    for (const { name, heading } of ends.flatMap(({ readings: names }) => names)) {
      const same = this.byTitle.get(keyOf(name));
      if (same) return { ...this.pick(same, folderId, heading), isSure: same.length === 1 };
    }
    return undefined;
  }

  find(target: string, folderId: string | null = null): Note | undefined {
    return this.look(target, folderId)?.note;
  }

  /** What a link to a note is called in a note of a folder: its title, after as many of its folders as it takes to mean no other. A `/` at the start stands for the top of the vault. */
  nameOf(note: Note, folderId: string | null): string {
    const title = linkName(note.title);
    if (!this.byTitle.get(keyOf(title))?.some(({ id }) => id === note.id)) return title;
    const path = this.pathOf(note);
    const whole = `/${[...path, title].join("/")}`;
    const names = [...path.map((_, index) => [...path.slice(path.length - index), title].join("/")), [...path, title].join("/"), whole];
    const isSure = (name: string): boolean => {
      const linked = this.look(name, folderId);
      return linked?.isSure === true && linked.note.id === note.id;
    };
    return names.find(isSure) ?? (note.folderId === folderId ? title : whole);
  }

  noteWith(id: string): Note | undefined {
    return this.notes.find((note) => note.id === id);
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

/** A text whose links still go to the same notes after a title, a folder or a place changed. The links that could mean more notes stay. */
export function rerouted(text: string, was: { index: NoteIndex; folderId: string | null }, now: { index: NoteIndex; folderId: string | null }): string {
  let out = text;
  for (const { kind, from, target } of linksIn(text).reverse()) {
    const linked = kind === "link" && target ? was.index.look(target, was.folderId) : undefined;
    if (!target || !linked?.isSure) continue;
    const still = now.index.look(target, now.folderId);
    if (still?.isSure && still.note.id === linked.note.id) continue;
    const note = now.index.noteWith(linked.note.id);
    if (!note) continue;
    const name = now.index.nameOf(note, now.folderId);
    const isTwin = !now.index.look(name, now.folderId)?.isSure && still?.note.folderId === note.folderId && keyOf(still.note.title) === keyOf(note.title);
    if (isTwin) continue; // (no link can tell two notes with one title in one folder apart)
    const at = out.indexOf(target, from);
    out = out.slice(0, at) + name + linked.heading + out.slice(at + target.length);
  }
  return out;
}

/** The notes of a vault whose links have to be written anew after a title, a folder or a place changed, with their new text. */
export function reroutedNotes(before: VaultContent, now: VaultContent): { id: string; text: string }[] {
  const was = new NoteIndex(before.notes, before.folders);
  const is = new NoteIndex(now.notes, now.folders);
  const placeBefore = new Map(before.notes.map(({ id, folderId }) => [id, folderId]));
  return now.notes.flatMap(({ id, folderId, text }) => {
    const next = rerouted(text, { index: was, folderId: placeBefore.get(id) ?? folderId }, { index: is, folderId });
    return next === text ? [] : [{ id, text: next }];
  });
}

/** The link that is being typed before the cursor: where its name starts and what there is of it. */
export function typedLink(line: string, at: number): { from: number; typed: string } | null {
  const open = line.lastIndexOf("[[", at - 1);
  const typed = line.slice(open + 2, at);
  return open < 0 || open + 2 > at || /[[\]|]/.test(typed) ? null : { from: open + 2, typed };
}
