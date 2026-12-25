import { byName, type Folder, type Note, type NoteVersion, type Vault } from "./model";

/** The note Proton made of a note written here: the one not known before, with the same title and text. */
export function findSaved(fresh: readonly Note[], sent: Pick<Note, "title" | "text">, knownItems: readonly string[]): Note | undefined {
  return fresh.find((note) => note.itemId !== null && !knownItems.includes(note.itemId) && note.title === sent.title && note.text.trimEnd() === sent.text.trimEnd());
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
 * becomes a new note, so what was written is not lost.
 */
export function mergeNotes(fresh: readonly Note[], current: readonly Note[], readStartedAt: number, trashed: ReadonlyMap<string, number>): Note[] {
  const savedSince = (note: Note): boolean => (note.savedAt ?? 0) >= readStartedAt;
  const mine = (note: Note): boolean => note.local !== undefined || savedSince(note);
  const movedHere = (note: Note): boolean => note.moving === true || (note.movedAt ?? 0) >= readStartedAt;
  const returned = new Set(fresh.map((note) => note.itemId));
  const byItem = new Map(current.filter((note) => note.itemId).map((note) => [note.itemId, note]));
  const own = current
    .filter((note) => mine(note) && !returned.has(note.itemId))
    .map((note) => (note.itemId && note.local !== "pending" && !savedSince(note) ? { ...note, itemId: null } : note));
  const rest = fresh
    .filter((note) => (trashed.get(note.itemId ?? "") ?? 0) < readStartedAt)
    .map((note) => {
      const here = byItem.get(note.itemId);
      if (!here) return note;
      const place = movedHere(here) ? { folderId: here.folderId, moving: here.moving, movedAt: here.movedAt } : { folderId: note.folderId, moving: undefined };
      const known = here.known && !savedSince(here) ? { known: [...here.known.filter((version) => !isSame(version, note)), versionOf(note)] } : {};
      return mine(here) ? { ...here, ...place, ...known, fields: note.fields, hasFiles: note.hasFiles } : { ...note, ...place, id: here.id };
    });
  return [...own, ...rest];
}

/**
 * The vaults or folders Proton returned, joined with the ones made or renamed here since the reading started.
 * `gone` are the ids deleted here, `changing` the ones with a change on its way.
 */
function mergePlaces<T extends Vault | Folder>(fresh: readonly T[], current: readonly T[], idOf: (place: T) => string, readStartedAt: number, gone: ReadonlySet<string>, changing: ReadonlySet<string>): T[] {
  const mine = new Map(current.filter((place) => place.local || (place.savedAt ?? 0) >= readStartedAt || changing.has(idOf(place))).map((place) => [idOf(place), place]));
  const rest = fresh.filter((place) => !mine.has(idOf(place)) && !gone.has(idOf(place)));
  return [...mine.values(), ...rest].sort(byName);
}

const NONE: ReadonlySet<string> = new Set();

export const mergeVaults = (fresh: readonly Vault[], current: readonly Vault[], readStartedAt: number): Vault[] => mergePlaces(fresh, current, (vault) => vault.shareId, readStartedAt, NONE, NONE);

export const mergeFolders = (fresh: readonly Folder[], current: readonly Folder[], readStartedAt: number, gone: ReadonlySet<string>, changing: ReadonlySet<string> = NONE): Folder[] =>
  mergePlaces(fresh, current, (folder) => folder.id, readStartedAt, gone, changing);
