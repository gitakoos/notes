import { message, notify, setNotes, store } from "./app-store";
import { withNames } from "./assistant/references";
import type { Hands, Saved } from "./assistant/worker";
import { fitsNote, MAX_ITEM_BYTES, weightOf } from "./pass/lengths";
import { cleanTitle } from "./pass/title";
import type { Note } from "./pass/model";
import { fold } from "./pass/search";
import { addFolder, realId } from "./places";
import { readForAssistant } from "./reading";
import { nameIn, referIn } from "./references";
import { putInFolder, saves, trashNotes } from "./saving";
import { findNote } from "./state";
import { TEXT } from "./text";

/** What the window does around a change of a note. */
export interface Around {
  /** Takes over what is being typed. */
  commit(): void;
  changeNote(id: string, change: { title: string; text: string }): void;
}

/** The folder with this path in a vault; what is missing of it is made. */
function folderAt(shareId: string, path: readonly string[]): string | null {
  let parent: string | null = null;
  for (const name of path) {
    const folders = store.current.contents[shareId]?.folders ?? [];
    const own = folders.find((folder) => folder.parentId === parent && fold(folder.name) === fold(name));
    parent = own?.id ?? addFolder(shareId, parent, name);
  }
  return parent;
}

/** Waits until Proton has a note, or cannot get it now. */
async function sent(id: string): Promise<Saved> {
  await saves.flush(id);
  const note = findNote(store.current, id);
  if (note?.local === "failed") return "refused";
  return note && !note.local ? "saved" : "waits";
}

const tooLong = (): Error => new Error("The text is too long for one note. Use at most 25000 characters, or make more notes.");

/** Works in the notes for the assistant in the same way as the user does. */
export const createHands = ({ commit, changeNote }: Around): Hands => ({
  async contents(shareIds) {
    commit();
    return readForAssistant(shareIds.map(realId));
  },
  note(id) {
    commit();
    return findNote(store.current, id);
  },
  async makeNote(vault, path, title, text) {
    const shareId = realId(vault);
    if (!fitsNote(text, "", MAX_ITEM_BYTES - weightOf({ title, text: "" }))) throw tooLong();
    const now = new Date().toISOString();
    const note: Note = { id: crypto.randomUUID(), itemId: null, shareId, folderId: folderAt(shareId, path), title: cleanTitle(title), text, fields: [], hasFiles: false, local: "dirty", created: now, modified: now };
    setNotes(shareId, (notes) => [note, ...notes]);
    saves.touch(note.id);
    return { id: note.id, saved: await sent(note.id) };
  },
  makeFolder: (vault, path) => void folderAt(realId(vault), path),
  async change(id, change) {
    commit();
    const note = findNote(store.current, id);
    if (!note) throw new Error("The note is gone.");
    if (!fitsNote(change.text, note.text, MAX_ITEM_BYTES - weightOf({ title: change.title, text: "", fields: note.fields }))) throw tooLong();
    changeNote(id, { title: cleanTitle(change.title), text: change.text });
    return sent(id);
  },
  async move(id, path) {
    const note = findNote(store.current, id);
    if (!note) throw new Error("The note is gone.");
    const folderId = folderAt(note.shareId, path);
    await putInFolder([id], folderId);
    const now = findNote(store.current, id);
    if (now?.moving) return "waits";
    return now && now.folderId === realId(folderId) ? "saved" : "refused";
  },
  moveBack(id, path) {
    const title = findNote(store.current, id)?.title ?? "";
    void this.move(id, path).then(
      (saved) => saved !== "refused" && notify("ok", TEXT.undone),
      (error) => notify("error", `${TEXT.moveFailed} ${title || message(error)}`),
    );
  },
  putBack(id, written, before) {
    commit();
    const note = findNote(store.current, id);
    if (!note || note.text !== written.text || note.title !== cleanTitle(written.title)) return notify("error", TEXT.undoGone);
    changeNote(id, before);
    notify("ok", TEXT.undone);
  },
  trash: (id) => void trashNotes([id]),
  withNames: (text, ids, shareId) => withNames(text, referIn(ids), nameIn(shareId)),
});
