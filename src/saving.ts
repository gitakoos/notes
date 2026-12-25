import { dropNote, findFolder, message, notify, patchNote, setNotes, store, uploadedNote } from "./app-store";
import { keepNow } from "./keeping";
import { inBackground, track } from "./background";
import { moment } from "./moment";
import { createNote, listAttachments, moveNote, OfflineError, readContent, readNote, remakeNote, SignedOutError, trashNote, updateNote } from "./pass/api";
import { plainText } from "./pass/markdown";
import { changedElsewhere, findSaved, versionOf } from "./pass/merge";
import type { ExtraField, Note, NoteVersion } from "./pass/model";
import { cleanTitle, titleFrom } from "./pass/title";
import { placeReady, realId, retryPlaces } from "./places";
import { SaveQueue } from "./save-queue";
import { allNotes, findNote, isHomeless, movingNotes, unsavedNotes } from "./state";
import { TEXT } from "./text";

/** A changed note is saved this long after the last change, or at once when it is left; a failed save goes again after it. */
const SAVE_IDLE_MS = 30_000;
/** How long nothing is saved after Proton said that it got too many requests. */
const REST_MS = 5 * 60_000;

export const saves = new SaveQueue((id) => inBackground(() => save(id)), SAVE_IDLE_MS);
let restsUntil = -Infinity;
/** The refusals another try would only repeat; they wait for the user. */
const FINAL: readonly string[] = [TEXT.tooLong, TEXT.noPermission, TEXT.planFull, TEXT.badName];
/** The Proton ids of notes trashed here and when, so a reading that started earlier does not bring them back. */
export const trashed = new Map<string, number>();

/** A note as Proton gets it. One still without a title gets its first line. */
const outgoing = (note: Note): { title: string; text: string } => ({ title: cleanTitle(note.title) || cleanTitle(titleFrom(plainText(note.text))) || TEXT.untitled, text: note.text.trimEnd() });

const knownItems = (): string[] => allNotes(store.current).flatMap((note) => note.itemId ?? []);

/** The id of a new note that was sent earlier, if Proton has it: a create whose answer was lost must not run twice. */
async function findSent({ sent, shareId }: Pick<Note, "sent" | "shareId">): Promise<string | null> {
  if (!sent) return null;
  return findSaved((await readContent(shareId)).notes, sent, sent.known)?.itemId ?? null;
}

/** Keeps what another device wrote into the note since it was last read, before a save writes over it. False when the note is in the trash, or gone. */
async function keepOther(id: string, shareId: string, itemId: string): Promise<boolean> {
  const theirs = await readNote(shareId, itemId).catch(async (error: unknown) => {
    if (error instanceof OfflineError || error instanceof SignedOutError) throw error;
    // (deleted for good or moved to another vault somewhere else looks like any other refusal)
    const { notes, unopened } = await readContent(shareId);
    if (unopened.has(itemId) || notes.some((note) => note.itemId === itemId)) throw error;
    return null;
  });
  const here = findNote(store.current, id);
  if (!theirs) return false;
  const others = here ? changedElsewhere([theirs], [here], moment()) : [];
  if (here && others.length) {
    patchNote(id, { known: [...(here.known ?? []), versionOf(theirs)] });
    keepOthers(others);
  }
  return true;
}

/** What is left of the notes when one of them got its id in Proton: another one with that id is Proton's copy of it. Written on, it goes on as a note of its own. */
const withoutCopies = (notes: readonly Note[], id: string, itemId: string | null): Note[] =>
  notes
    .filter((note) => note.id === id || !itemId || note.itemId !== itemId || note.local)
    .map((note) => (note.id !== id && itemId && note.itemId === itemId && note.local !== "pending" ? { ...note, itemId: null, known: undefined } : note));

async function save(id: string): Promise<void> {
  if (store.current.signingIn === "browser") return saves.touch(id);
  const note = findNote(store.current, id);
  if (!note?.local) return;
  if (store.current.offline) return; // (it goes when Proton can be reached again)
  if (moment() < restsUntil) return saves.retry(id);
  if (!note.itemId && !note.title.trim() && !note.text.trim()) {
    if (store.current.noteId === id) patchNote(id, { local: "draft" });
    else dropNote(note);
    return;
  }
  const { title, text } = outgoing(note);
  if (isHomeless(store.current, note)) {
    patchNote(id, { local: "failed", problem: TEXT.vaultGone, title });
    return;
  }
  patchNote(id, { local: "pending", title });
  try {
    const place = note.itemId ? { shareId: note.shareId, folderId: note.folderId } : await placeReady(note.shareId, note.folderId);
    const { shareId } = place;
    let itemId = note.itemId ?? (await findSent({ sent: note.sent, shareId }));
    if (itemId) {
      if (note.itemId && !(await keepOther(id, shareId, itemId))) {
        patchNote(id, { itemId: null, sent: undefined, known: undefined, local: "dirty" });
        return await save(id);
      }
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
      withoutCopies(notes, id, itemId).map((n) => (n.id === id ? { ...n, itemId, sent: itemId ? undefined : n.sent, savedAt: moment(), known: unchanged ? undefined : [{ title, text }], local: unchanged ? undefined : "dirty", problem: undefined } : n)),
    );
    uploadedNote(note.itemId ? "changed" : "made", { ...now, title });
    if (!note.itemId && now.folderId !== place.folderId) putInFolder([id], now.folderId);
  } catch (error) {
    if (error instanceof OfflineError) {
      patchNote(id, { local: "dirty" });
      store.set({ offline: true });
      return;
    }
    if (error instanceof SignedOutError) {
      patchNote(id, { local: "dirty" });
      store.set({ phase: "login" });
      return;
    }
    const problem = message(error);
    patchNote(id, { local: "failed", problem });
    if (problem === TEXT.tooMany) restsUntil = moment() + REST_MS;
    const isFinal = FINAL.includes(problem);
    if (!isFinal) saves.retry(id);
    if (note.local !== "failed") notify("error", isFinal ? problem : `${TEXT.saveFailed} ${problem}`);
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
  trashed.set(itemId, Infinity);
  try {
    await inBackground(() => trashNote(note.shareId, itemId));
    trashed.set(itemId, moment());
    uploadedNote("trashed", note);
    return true;
  } catch (error) {
    trashed.delete(itemId);
    setNotes(note.shareId, (notes) => [{ ...note, itemId, local: note.local && "dirty" }, ...notes]);
    if (note.local) saves.touch(note.id);
    notify("error", `${TEXT.trashFailed} ${message(error)}`);
    return false;
  }
}

/** Lets a note go on as the one Proton made again of it. What was written here since then still has to be saved there. */
function adopt(id: string, { title, text }: NoteVersion, shareId: string, itemId: string): void {
  setNotes(shareId, (notes) =>
    withoutCopies(notes, id, itemId).map((n) => {
      if (n.id !== id) return n;
      const isSame = n.title.trim() === title.trim() && n.text.trimEnd() === text.trimEnd();
      return { ...n, itemId, savedAt: moment(), ...(isSame ? {} : { local: "dirty" as const, known: [{ title, text }] }) };
    }),
  );
  if (findNote(store.current, id)?.local) saves.touch(id);
}

/** Moves the old one of a note made again to the trash. Without a connection it waits for the next saving. */
async function trashOld(id: string, shareId: string, from: string): Promise<void> {
  trashed.set(from, Infinity);
  try {
    await trashNote(shareId, from);
    trashed.set(from, moment());
  } catch (error) {
    if (error instanceof OfflineError) return;
    trashed.delete(from);
    patchNote(id, { remaking: undefined });
    throw new Error(`${TEXT.oldStays} ${message(error)}`);
  }
  patchNote(id, { remaking: undefined });
}

const hasAllFiles = async (shareId: string, from: string, itemId: string): Promise<boolean> =>
  (await listAttachments(shareId, itemId)).length >= (await listAttachments(shareId, from)).length;

/** Moves a new note that did not get all the files to the trash; the old one is still whole. */
async function dropHalfMade(id: string, shareId: string, itemId: string): Promise<void> {
  await trashNote(shareId, itemId);
  trashed.set(itemId, moment());
  setNotes(shareId, (notes) => notes.filter((note) => note.itemId !== itemId));
  patchNote(id, { remaking: undefined });
}

/** Ends a making again that was cut off: Proton may have the new note although its answer never came. */
async function settleRemake(id: string): Promise<void> {
  const note = findNote(store.current, id);
  if (!note?.remaking) return;
  const { shareId, remaking } = note;
  if (note.itemId === remaking.from) {
    const itemId = findSaved((await readContent(shareId)).notes, remaking, remaking.known)?.itemId;
    if (!itemId) return patchNote(id, { remaking: undefined });
    if (note.hasFiles && !(await hasAllFiles(shareId, remaking.from, itemId))) return dropHalfMade(id, shareId, itemId);
    adopt(id, remaking, shareId, itemId);
  }
  await trashOld(id, shareId, remaking.from);
}

/** Changes a field in a way the CLI cannot do in place, or drops it: the note is made again, and the old one goes to the trash. The note stays the same one here. */
export const remake = (id: string, field: ExtraField, to: ExtraField | null): Promise<void> =>
  saves.after(id, async () => {
    await settleRemake(id);
    const note = findNote(store.current, id);
    const from = note?.itemId;
    if (!note || !from) throw new Error(TEXT.saveFailed);
    const { shareId, title, text } = note;
    patchNote(id, { remaking: { from, title, text, known: knownItems() } });
    await keepNow();
    try {
      const itemId = await remakeNote(shareId, from, field, to);
      if (!itemId) throw new Error(TEXT.saveFailed);
      adopt(id, { title, text }, shareId, itemId);
    } catch (error) {
      await settleRemake(id).catch(() => undefined);
      if (findNote(store.current, id)?.itemId === from) throw error;
      return;
    }
    await trashOld(id, shareId, from);
  });

/** Trashes a note after its last changes are saved, so the trash has them too. When they cannot be, it stays, or goes without them if `lossy`. */
async function trashOne(picked: Note, lossy: boolean): Promise<boolean> {
  if (picked.remaking) await saves.after(picked.id, () => settleRemake(picked.id)).catch(() => undefined);
  const note = findNote(store.current, picked.id);
  if (!note) return false;
  if (isHomeless(store.current, note)) {
    saves.forget(note.id);
    dropNote(note);
    return false;
  }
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
  const itemId = note.itemId ?? (note.local === "pending" ? null : await findSent(note).catch(() => null));
  return itemId ? sendToTrash(note, itemId) : false;
}

/** Moves notes to Proton's trash. One Proton never had is simply gone. */
export const trashNotes = (ids: readonly string[], lossy = false): Promise<void> => track(trashEach(ids, lossy), true);

async function trashEach(ids: readonly string[], lossy: boolean): Promise<void> {
  const notes = ids.map((id) => findNote(store.current, id)).filter((note) => note !== undefined);
  const count = (await Promise.all(store.batch(() => notes.map((note) => trashOne(note, lossy))))).filter(Boolean).length;
  if (count) notify("ok", count === 1 ? TEXT.trashed : `${TEXT.trashedCount}: ${count}`);
}

/** Shows notes in a folder at once and tells Proton in the background. */
export function putInFolder(ids: readonly string[], target: string | null): void {
  const folderId = realId(target);
  const notes = ids.map((id) => findNote(store.current, id)).filter((note) => note !== undefined);
  store.batch(() => {
    for (const { id, itemId } of notes) patchNote(id, itemId ? { folderId, moving: true } : { folderId });
  });
  for (const { id, itemId } of notes) if (itemId) void move(id);
}

/** Tells Proton the folder a note is in here. Without a connection, or while Proton refuses the folder, it waits; a refused move is undone by the next reading. */
async function move(id: string): Promise<void> {
  if (store.current.offline) return;
  try {
    await saves.after(id, () =>
      inBackground(async () => {
        const note = findNote(store.current, id);
        if (!note?.itemId || !note.moving) return;
        const { shareId, folderId } = await placeReady(note.shareId, note.folderId);
        await moveNote(shareId, note.itemId, folderId);
        uploadedNote("moved", { ...note, shareId, folderId });
        const wanted = findNote(store.current, id)?.folderId;
        if (wanted === folderId || wanted === note.folderId) patchNote(id, { folderId, moving: undefined, movedAt: moment() });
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

/** The text of a note with its fields under it: a new note in Proton starts without them. */
function textWithFields({ text, fields }: Note): string {
  const lines = fields.filter(({ kind, value }) => kind === "text" && value).map(({ name, value }) => `${name}: ${value}`);
  return lines.length ? `${text.trimEnd()}\n\n${lines.join("\n")}` : text;
}

/** Puts a note whose vault is gone or can only be read into another vault, as a new note there. It gets an id of its own: the old one can still be in Proton. */
export function rehome(id: string, vault: string): void {
  const note = findNote(store.current, id);
  if (!note) return;
  const shareId = realId(vault);
  const newId = crypto.randomUUID();
  saves.forget(id);
  dropNote(note);
  if (store.current.noteId === id) store.set({ noteId: null });
  setNotes(shareId, (notes) => [{ ...note, id: newId, text: textWithFields(note), fields: [], hasFiles: false, shareId, folderId: null, itemId: null, sent: undefined, known: undefined, moving: undefined, problem: undefined, local: "dirty" }, ...notes]);
  saves.touch(newId);
  void saves.flush(newId);
}

/** Sends everything Proton does not have yet: the vaults and folders first, then the moves and the notes. */
export async function saveAll(): Promise<void> {
  if (store.current.offline) return;
  await retryPlaces();
  await saveNotes();
}

/** Sends the moves and the notes Proton does not have yet. */
export async function saveNotes(): Promise<void> {
  const remakes = allNotes(store.current).filter((note) => note.remaking);
  await Promise.all(remakes.map(({ id }) => saves.after(id, () => settleRemake(id)).catch((error) => (error instanceof OfflineError ? undefined : notify("error", message(error))))));
  const moves = movingNotes(store.current).map((note) => move(note.id));
  for (const note of unsavedNotes(store.current)) if (note.local !== "pending") saves.touch(note.id);
  await Promise.all([...moves, saves.flushAll()]);
}
