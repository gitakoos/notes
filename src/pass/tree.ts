import type { Folder, Note } from "./model";

/** Remembers what was worked out from a list; a changed list is always a new one. */
function once<K extends object, V>(make: (from: K) => V): (from: K) => V {
  const made = new WeakMap<K, V>();
  return (from) => {
    if (!made.has(from)) made.set(from, make(from));
    return made.get(from)!;
  };
}

function grouped<T>(items: readonly T[], keyOf: (item: T) => string | null): Map<string | null, T[]> {
  const groups = new Map<string | null, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

const byId = once((folders: readonly Folder[]) => new Map(folders.map((folder) => [folder.id, folder])));
const byParent = once((folders: readonly Folder[]) => grouped(folders, (folder) => known(folders, folder.parentId)));
const byFolder = once((folders: readonly Folder[]) => once((notes: readonly Note[]) => grouped(notes, (note) => known(folders, note.folderId))));

/** How many notes every folder has, with the ones in its subfolders. */
const counts = once((folders: readonly Folder[]) =>
  once((notes: readonly Note[]) => {
    const all = new Map<string, number>();
    for (const [folderId, here] of byFolder(folders)(notes)) for (const { id } of folderPath(folders, folderId)) all.set(id, (all.get(id) ?? 0) + here.length);
    return all;
  }),
);

/** The folders from the top of the vault down to one, that one last. */
export function folderPath(folders: readonly Folder[], id: string | null): Folder[] {
  const path: Folder[] = [];
  let next = id;
  while (next !== null) {
    const folder = byId(folders).get(next);
    if (!folder || path.includes(folder)) break;
    path.unshift(folder);
    next = folder.parentId;
  }
  return path;
}

const known = (folders: readonly Folder[], id: string | null): string | null => (id !== null && byId(folders).has(id) ? id : null);

/** The folders directly in a folder (null: the top of the vault). One whose parent is not known counts as top. */
export function childFolders(folders: readonly Folder[], parentId: string | null): readonly Folder[] {
  return byParent(folders).get(parentId) ?? [];
}

/** The notes directly in a folder (null: the top of the vault). One whose folder is not known counts as top. */
export function notesIn(notes: readonly Note[], folders: readonly Folder[], folderId: string | null): readonly Note[] {
  return byFolder(folders)(notes).get(folderId) ?? [];
}

/** The notes in a folder and in every folder under it (null: the whole vault). */
export function notesUnder(notes: readonly Note[], folders: readonly Folder[], folderId: string | null): readonly Note[] {
  if (folderId === null) return notes;
  return [...byFolder(folders)(notes)].flatMap(([id, here]) => (folderPath(folders, id).some((folder) => folder.id === folderId) ? here : []));
}

/** Whether a folder can go into another (null: the top of the vault): not into itself, into one inside it, or where it is. */
export function canMoveFolder(folders: readonly Folder[], id: string, parentId: string | null): boolean {
  const folder = folders.find((f) => f.id === id);
  return folder !== undefined && known(folders, folder.parentId) !== parentId && !folderPath(folders, parentId).some((f) => f.id === id);
}

/** How many notes a folder has, with the ones in its subfolders. */
export function countNotes(notes: readonly Note[], folders: readonly Folder[], folderId: string): number {
  return counts(folders)(notes).get(folderId) ?? 0;
}
