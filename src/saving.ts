import { dropNote, findFolder, message, notify, patchNote, setNotes, store } from "./app-store";
import { keepNow } from "./keeping";
import { inBackground, track } from "./background";
import { createNote, moveNote, OfflineError, readContent, readNote, trashNote, updateNote } from "./pass/api";
import { plainText } from "./pass/markdown";
import { changedElsewhere, findSaved, versionOf } from "./pass/merge";
import type { Note } from "./pass/model";
import { cleanTitle, titleFrom } from "./pass/title";
import { placeReady, realId, retryPlaces } from "./places";
import { SaveQueue } from "./save-queue";
import { allNotes, findNote, movingNotes, unsavedNotes } from "./state";
import { TEXT } from "./text";

/** A changed note is saved this long after the last change, or at once when it is left; a failed save goes again after it. */
const SAVE_IDLE_MS = 30_000;

export const saves = new SaveQueue(save, SAVE_IDLE_MS);
/** The Proton ids of notes trashed here, so a reading that started earlier does not bring them back. */
export const trashed = new Set<string>();

/** A note as Proton gets it. One still without a title gets its first line. */
const outgoing = (note: Note): { title: string; text: string } => ({ title: cleanTitle(note.title) || cleanTitle(titleFrom(plainText(note.text))) || TEXT.untitled, text: note.text.trimEnd() });

const knownItems = (): string[] => allNotes(store.current).flatMap((note) => note.itemId ?? []);

/** The id of a new note that was sent earlier, if Proton has it: a create whose answer was lost must not run twice. */
async function findSent({ sent, shareId }: Pick<Note, "sent" | "shareId">): Promise<string | null> {
  if (!sent) return null;
  return findSaved((await readContent(shareId)).notes, sent, sent.known)?.itemId ?? null;
}

/** Keeps what another device wrote into the note since it was last read, before a save writes over it. */
async function keepOther(id: string, shareId: string, itemId: string): Promise<void> {
  const theirs = await readNote(shareId, itemId);
  const here = findNote(store.current, id);
  if (!theirs || !here) return;
  const others = changedElsewhere([theirs], [here], Date.now());
  if (!others.length) return;
  patchNote(id, { known: [...(here.known ?? []), versionOf(theirs)] });
  keepOthers(others);
}

async function save(id: string): Promise<void> {
  const note = findNote(store.current, id);
  if (!note) return;
  if (!note.itemId && !note.title.trim() && !note.text.trim()) {
    if (store.current.noteId === id) patchNote(id, { local: "draft" });
    else dropNote(note);
    return;
  }
  const { title, text } = outgoing(note);
  patchNote(id, { local: "pending", title });
  try {
    const place = note.itemId ? { shareId: note.shareId, folderId: note.folderId } : await placeReady(note.shareId, note.folderId);
    const { shareId } = place;
    let itemId = note.itemId ?? (await findSent({ sent: note.sent, shareId }));
    if (itemId) {
      if (note.itemId) await keepOther(id, shareId, itemId);
      const known = findNote(store.current, id)?.known;
      patchNote(id, { known: known && [...known, { title, text }] });
      await updateNote(shareId, itemId, title, text);
    } else {
      const sent = { title, text, known: knownItems() };
      patchNote(id, { sent });
      await keepNow();
      itemId = (await createNote(shareId, place.folderId, title, text)) ?? (await findSent({ sent, shareId }));
    }
    if (itemId && store.current.offline) store.set({ offline: false });
    const now = findNote(store.current, id);
    if (!now) {
      if (itemId && !note.itemId) void sendToTrash({ ...note, title, shareId }, itemId);
      return;
    }
    const unchanged = now.title.trim() === title && now.text.trimEnd() === text;
    setNotes(shareId, (notes) =>
      notes.filter((n) => n.id === id || !itemId || n.itemId !== itemId).map((n) => (n.id === id ? { ...n, itemId, sent: itemId ? undefined : n.sent, savedAt: Date.now(), known: unchanged ? undefined : [{ title, text }], local: unchanged ? undefined : "dirty" } : n)),
    );
    if (!note.itemId && now.folderId !== place.folderId) putInFolder([id], now.folderId);
  } catch (error) {
    if (error instanceof OfflineError) {
      patchNote(id, { local: "dirty" });
      store.set({ offline: true });
      saves.touch(id);
      return;
    }
    patchNote(id, { local: "failed" });
    const final = message(error) === TEXT.tooLong;
    if (!final) saves.touch(id);
    if (note.local !== "failed") notify("error", final ? TEXT.tooLong : `${TEXT.saveFailed} ${message(error)}`);
  }
}

/** Keeps what was written somewhere else into notes changed here too, each as a new note beside its own. */
export function keepOthers(others: readonly Note[]): void {
  for (const { shareId, folderId, title, text, created, modified } of others) {
    const copy: Note = { id: crypto.randomUUID(), itemId: null, shareId, folderId, title: `${title} (${TEXT.otherDevice})`, text, fields: [], hasFiles: false, local: "dirty", created, modified };
    setNotes(shareId, (notes) => [copy, ...notes]);
    saves.touch(copy.id);
    notify("ok", `${TEXT.changedElsewhere} ${copy.title}`);
  }
}

/** Moves a note already gone from the window to Proton's trash, and brings it back when that fails. */
async function sendToTrash(note: Note, itemId: string): Promise<boolean> {
  trashed.add(itemId);
  try {
    await inBackground(() => trashNote(note.shareId, itemId));
    return true;
  } catch (error) {
    trashed.delete(itemId);
    setNotes(note.shareId, (notes) => [{ ...note, itemId, local: note.local && "dirty" }, ...notes]);
    if (note.local) saves.touch(note.id);
    notify("error", `${TEXT.trashFailed} ${message(error)}`);
    return false;
  }
}

/** Trashes a note after its last changes are saved, so the trash has them too. When they cannot be, it stays, or goes without them if `lossy`. */
async function trashOne(note: Note, lossy: boolean): Promise<boolean> {
  if (note.itemId && note.local) {
    await saves.flush(note.id);
    const now = findNote(store.current, note.id);
    if (!now?.itemId) return false;
    if (now.local && !lossy) {
      notify("error", `${TEXT.trashFailed} ${TEXT.saveFailed}`);
      return false;
    }
    saves.forget(now.id);
    dropNote(now);
    return sendToTrash(now, now.itemId);
  }
  saves.forget(note.id);
  dropNote(note);
  return note.itemId ? sendToTrash(note, note.itemId) : false;
}

/** Moves notes to Proton's trash. One Proton never had is simply gone. */
export const trashNotes = (ids: readonly string[], lossy = false): Promise<void> => track(trashEach(ids, lossy), true);

async function trashEach(ids: readonly string[], lossy: boolean): Promise<void> {
  const notes = ids.map((id) => findNote(store.current, id)).filter((note) => note !== undefined);
  const count = (await Promise.all(notes.map((note) => trashOne(note, lossy)))).filter(Boolean).length;
  if (count) notify("ok", count === 1 ? TEXT.trashed : `${TEXT.trashedCount}: ${count}`);
}

/** Shows notes in a folder at once and tells Proton in the background. */
export function putInFolder(ids: readonly string[], target: string | null): void {
  const folderId = realId(target);
  for (const id of ids) {
    const note = findNote(store.current, id);
    if (!note) continue;
    patchNote(id, note.itemId ? { folderId, moving: true } : { folderId });
    if (note.itemId) void move(id);
  }
}

/** Tells Proton the folder a note is in here. Without a connection, or while Proton refuses the folder, it waits; a refused move is undone by the next reading. */
async function move(id: string): Promise<void> {
  try {
    await saves.after(id, () =>
      inBackground(async () => {
        const note = findNote(store.current, id);
        if (!note?.itemId || !note.moving) return;
        const { shareId, folderId } = await placeReady(note.shareId, note.folderId);
        await moveNote(shareId, note.itemId, folderId);
        const wanted = findNote(store.current, id)?.folderId;
        if (wanted === folderId || wanted === note.folderId) patchNote(id, { folderId, moving: undefined, movedAt: Date.now() });
      }),
    );
  } catch (error) {
    if (error instanceof OfflineError) {
      store.set({ offline: true });
      return;
    }
    const folderId = findNote(store.current, id)?.folderId;
    if (folderId && findFolder(folderId)?.folder.local) return;
    patchNote(id, { moving: undefined });
    notify("error", `${TEXT.moveFailed} ${message(error)}`);
  }
}

/** Sends everything Proton does not have yet: the vaults and folders first, then the moves and the notes. */
export async function saveAll(): Promise<void> {
  await retryPlaces();
  await saveNotes();
}

/** Sends the moves and the notes Proton does not have yet. */
export async function saveNotes(): Promise<void> {
  const moves = movingNotes(store.current).map((note) => move(note.id));
  for (const note of unsavedNotes(store.current)) if (note.local !== "pending") saves.touch(note.id);
  await Promise.all([...moves, saves.flushAll()]);
}
