import type { Folder, Note } from "./model";

/** The folders from the top of the vault down to one, that one last. */
export function folderPath(folders: readonly Folder[], id: string | null): Folder[] {
  const path: Folder[] = [];
  let next = id;
  while (next !== null) {
    const folder = folders.find((f) => f.id === next);
    if (!folder || path.includes(folder)) break;
    path.unshift(folder);
    next = folder.parentId;
  }
  return path;
}

const known = (folders: readonly Folder[], id: string | null): string | null => (folders.some((f) => f.id === id) ? id : null);

/** The folders directly in a folder (null: the top of the vault). One whose parent is not known counts as top. */
export function childFolders(folders: readonly Folder[], parentId: string | null): Folder[] {
  return folders.filter((folder) => known(folders, folder.parentId) === parentId);
}

/** The notes directly in a folder (null: the top of the vault). One whose folder is not known counts as top. */
export function notesIn(notes: readonly Note[], folders: readonly Folder[], folderId: string | null): Note[] {
  return notes.filter((note) => known(folders, note.folderId) === folderId);
}

/** Whether a folder can go into another (null: the top of the vault): not into itself, into one inside it, or where it is. */
export function canMoveFolder(folders: readonly Folder[], id: string, parentId: string | null): boolean {
  const folder = folders.find((f) => f.id === id);
  return folder !== undefined && known(folders, folder.parentId) !== parentId && !folderPath(folders, parentId).some((f) => f.id === id);
}

/** How many notes a folder has, with the ones in its subfolders. */
export function countNotes(notes: readonly Note[], folders: readonly Folder[], folderId: string): number {
  return notes.filter((note) => folderPath(folders, note.folderId).some((folder) => folder.id === folderId)).length;
}
