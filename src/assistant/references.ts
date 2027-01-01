import { linkName, linksIn, type PlacedMark } from "../pass/links";
import type { Note } from "../pass/model";
import { fold } from "../pass/search";
import { TEXT } from "../text";

/** What a link in an answer goes to: a note, at some of its words when there are any, or a folder. `key` is what the assistant calls it. */
export type Reference = { kind: "note"; key: string; note: Note; words: string } | { kind: "folder"; key: string; shareId: string; folderId: string | null; name: string };

/** Finds what the assistant means with a name, or null. */
export type Refer = (target: string) => Reference | null;

const MAX_SOURCES = 8;

export const titleOf = (note: Note): string => linkName(note.title) || TEXT.untitled;

/** The words a link shows: its own, or the name of what it goes to. */
function shownIn(text: string, { from, innerFrom, innerTo, target }: PlacedMark, reference: Reference | null): string {
  const own = innerFrom === from + 2 ? "" : text.slice(innerFrom, innerTo).trim();
  if (own) return own;
  return reference ? (reference.kind === "note" ? titleOf(reference.note) : reference.name) : (target ?? "");
}

/** A text with every link to a note or folder written in another way. */
function rewritten(text: string, refer: Refer, write: (reference: Reference | null, shown: string, whole: string) => string): string {
  let out = text;
  for (const mark of linksIn(text).reverse()) {
    if (mark.kind !== "link") continue;
    const reference = refer(mark.target ?? "");
    out = out.slice(0, mark.from) + mark.written(write(reference, shownIn(text, mark, reference), text.slice(mark.from, mark.to))) + out.slice(mark.to);
  }
  return out;
}

const isTitle = (reference: Reference & { kind: "note" }, shown: string): boolean => fold(shown) === fold(titleOf(reference.note));

/** An answer as the window shows it: each link has the words to look for in what a click gives back. A link that is still being written is left out. */
export const shownAnswer = (text: string, refer: Refer): string =>
  rewritten(text.replace(/\[\[[^\]\n]*\]?$/, ""), refer, (reference, shown) => {
    if (!reference) return shown;
    const words = reference.kind === "folder" ? "" : reference.words || (isTitle(reference, shown) ? "" : shown);
    return `[[${reference.key}${words && `#${words}`}|${shown}]]`;
  });

/** An answer as it goes into a note: links to notes by their names there, only the words of the others. `nameOf` gives null for a note that cannot be linked to. */
export const answerForNote = (text: string, refer: Refer, nameOf: (note: Note) => string | null): string =>
  rewritten(text, refer, (reference, shown) => {
    const name = reference?.kind === "note" ? nameOf(reference.note) : null;
    if (reference?.kind !== "note" || name === null) return shown;
    return isTitle(reference, shown) ? `[[${name}]]` : `[[${name}|${shown}]]`;
  });

/** The text the assistant writes into a note, with names in the place of its own short ids. Other links stay as they are. */
export const withNames = (text: string, refer: Refer, nameOf: (note: Note) => string | null): string => {
  const ids: Refer = (target) => (/^n\d+(?:#|$)/.test(target) ? refer(target) : null);
  return rewritten(text, ids, (reference, _, whole) => (reference ? answerForNote(whole, ids, nameOf) : whole));
};

/** Of notes the ones whose title stands in a text; a title that is only a part of another one there does not count. */
function namedIn(text: string, notes: readonly Note[]): Note[] {
  let rest = fold(text);
  const found = [...notes]
    .sort((a, b) => b.title.length - a.title.length)
    .filter(({ title }) => {
      const name = fold(title.trim());
      if (name.length < 3 || !rest.includes(name)) return false;
      rest = rest.replaceAll(name, "\n");
      return true;
    });
  return notes.filter((note) => found.includes(note));
}

/** Where an answer has its words from: the notes it links to and the ones read for it, or else the ones it names. */
export function sourcesOf(text: string, refer: Refer, read: readonly Note[], known: readonly Note[]): (Reference & { kind: "note" })[] {
  const sources = new Map<string, Reference & { kind: "note" }>();
  const add = (reference: Reference | null): void => {
    if (reference?.kind !== "note") return;
    const old = sources.get(reference.note.id);
    if (!old?.words) sources.set(reference.note.id, reference);
  };
  rewritten(shownAnswer(text, refer), refer, (reference, _, whole) => (add(reference), whole));
  const plain = (note: Note): Reference => ({ kind: "note", key: "", note, words: "" });
  for (const note of read) add(sources.get(note.id) ?? plain(note));
  if (!sources.size) for (const note of namedIn(text, known)) add(plain(note));
  return [...sources.values()].slice(0, MAX_SOURCES);
}
