import { setFiles, store } from "./app-store";
import type { Note } from "./pass/model";
import { readWithPictures } from "./pictures";

/** The notes whose list of files was read, or could not be, since the app started; a list kept from before is shown until then. */
const listed = new Set<string>();

/** Reads the list of a note's files again when the note is shown. */
export function listAgain(id: string): void {
  listed.delete(id);
  if (store.current.files[id] === "failed") setFiles(id);
}

/** Reads the list of the open note's files once, with the pictures its text shows. */
export function loadFiles(note: Note): void {
  const { id, hasFiles, itemId, waiting } = note;
  const known = store.current.files[id];
  if (!hasFiles) {
    if (Array.isArray(known) && known.length && !waiting) setFiles(id); // (they were deleted somewhere else)
    return;
  }
  if (!itemId || listed.has(id)) return;
  listed.add(id);
  if (!Array.isArray(known)) setFiles(id, "loading");
  const before = store.current.files[id];
  // (a file that was attached or deleted meanwhile brought a newer list)
  const isNewest = (): boolean => store.current.files[id] === before;
  readWithPictures(note, Array.isArray(known) ? known : [], (files) => void (isNewest() && setFiles(id, files))).catch(() => void (before === "loading" && isNewest() && setFiles(id, "failed")));
}
