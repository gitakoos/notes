import { byName, type Folder, type Note, type NoteVersion, type Vault } from "./model";

const NONE: ReadonlySet<string> = new Set();

/** The list from before when the new one has the very same things in it. */
const sameList = <T>(next: T[], before: T[]): T[] => (next.length === before.length && next.every((item, at) => item === before[at]) ? before : next);

const PARTS = ["itemId", "folderId", "title", "text", "hasFiles", "local", "moving", "known", "remaking", "created", "modified"] as const;

const isUnchanged = (one: Note, other: Note): boolean => PARTS.every((part) => one[part] === other[part]) && JSON.stringify(one.fields) === JSON.stringify(other.fields);

/** The note Proton made of a note written here: the one not known before, with the same title and text. */
export function findSaved(fresh: readonly Note[], sent: Pick<Note, "title" | "text">, knownItems: readonly string[]): Note | undefined {
  const known = new Set(knownItems);
  return fresh.find((note) => note.itemId !== null && !known.has(note.itemId) && note.title === sent.title && note.text.trimEnd() === sent.text.trimEnd());
}

const isSame = (one: NoteVersion, other: NoteVersion): boolean => one.title.trim() === other.title.trim() && one.text.trimEnd() === other.text.trimEnd();

export const versionOf = ({ title, text }: Note): NoteVersion => ({ title, text });

/** The notes Proton returned that somebody changed somewhere else while they wait here to be saved, which would write over that change. */
export function changedElsewhere(fresh: readonly Note[], current: readonly Note[], readStartedAt: number): Note[] {
  const waiting = new Map(current.filter((note) => note.local && note.known && (note.savedAt ?? 0) < readStartedAt).map((note) => [note.itemId, note]));
  return fresh.filter((note) => {
    const here = waiting.get(note.itemId);
    return here?.known && ![here, ...here.known].some((version) => isSame(version, note));
  });
}

/**
 * The notes Proton returned, joined with what this app knows: a note keeps the app's id, and a note that is not saved
 * yet, or was saved after the reading started, keeps its version from here. One changed here and gone from Proton
 * becomes a new note, so what was written is not lost. One the CLI could not open stays as it is here. What did not
 * change stays the same object, and the list the same list, so nothing is drawn or written again for it.
 */
export function mergeNotes(fresh: readonly Note[], current: Note[], readStartedAt: number, trashed: ReadonlyMap<string, number>, unopened: ReadonlySet<string> = NONE): Note[] {
  const isUnopened = (note: Note): boolean => unopened.has(note.itemId ?? "");
  const savedSince = (note: Note): boolean => (note.savedAt ?? 0) >= readStartedAt;
  const mine = (note: Note): boolean => note.local !== undefined || savedSince(note);
  const movedHere = (note: Note): boolean => note.moving === true || (note.movedAt ?? 0) >= readStartedAt;
  const returned = new Set(fresh.map((note) => note.itemId));
  const byItem = new Map(current.filter((note) => note.itemId).map((note) => [note.itemId, note]));
  const taken = new Set(current.map((note) => note.id));
  const own = current
    .filter((note) => (mine(note) || isUnopened(note)) && !returned.has(note.itemId))
    .map((note) => (note.itemId && note.local !== "pending" && !savedSince(note) && !isUnopened(note) ? { ...note, itemId: null } : note));
  const rest = fresh
    .filter((note) => (trashed.get(note.itemId ?? "") ?? 0) < readStartedAt)
    .map((note) => {
      const here = byItem.get(note.itemId);
      // (the old one of a note made again is back from the trash, while the new one goes on under its id)
      if (!here) return taken.has(note.id) ? { ...note, id: crypto.randomUUID() } : note;
      const place = movedHere(here) ? { folderId: here.folderId, moving: here.moving, movedAt: here.movedAt } : { folderId: note.folderId, moving: undefined };
      const known = here.known && !savedSince(here) ? { known: [...here.known.filter((version) => !isSame(version, note)), versionOf(note)] } : {};
      const merged = mine(here) ? { ...here, ...place, ...known, fields: note.fields, hasFiles: note.hasFiles } : { ...note, ...place, id: here.id, ...(here.remaking && { remaking: here.remaking }) };
      return isUnchanged(here, merged) ? here : merged;
    });
  return sameList([...own, ...rest], current);
}

/**
 * The vaults or folders Proton returned, joined with the ones made or renamed here since the reading started.
 * `gone` are the ids deleted here, `stays` the ones with a change on its way, or that the CLI could not open.
 */
function mergePlaces<T extends Vault | Folder>(fresh: readonly T[], current: T[], idOf: (place: T) => string, readStartedAt: number, gone: ReadonlySet<string>, stays: ReadonlySet<string>): T[] {
  const mine = new Map(current.filter((place) => place.local || (place.savedAt ?? 0) >= readStartedAt || stays.has(idOf(place))).map((place) => [idOf(place), place]));
  const rest = fresh.filter((place) => !mine.has(idOf(place)) && !gone.has(idOf(place)));
  const known = new Map(current.map((place) => [idOf(place), place]));
  const isSamePlace = (one: T, other: T | undefined): other is T => other !== undefined && !other.local && one.name === other.name && (one as Folder).parentId === (other as Folder).parentId;
  const merged = [...mine.values(), ...rest].map((place) => {
    const here = known.get(idOf(place));
    return isSamePlace(place, here) ? here : place;
  });
  return sameList(merged.sort(byName), current);
}

export const mergeVaults = (fresh: readonly Vault[], current: Vault[], readStartedAt: number, unopened: ReadonlySet<string> = NONE): Vault[] => mergePlaces(fresh, current, (vault) => vault.shareId, readStartedAt, NONE, unopened);

export const mergeFolders = (fresh: readonly Folder[], current: Folder[], readStartedAt: number, gone: ReadonlySet<string>, stays: ReadonlySet<string> = NONE): Folder[] =>
  mergePlaces(fresh, current, (folder) => folder.id, readStartedAt, gone, stays);
