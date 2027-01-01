import { dropNote, findFolder, message, notify, patchNote, setNotes, store, tellAway, uploadedNote } from "./app-store";
import { keepNow } from "./keeping";
import { inBackground, track } from "./background";
import { moment } from "./moment";
import { createItem, createNote, moveNote, OfflineError, readContent, readNote, readTrashed, SignedOutError, trashNote, updateNote } from "./pass/api";
import { MAX_ITEM_BYTES, weightOf } from "./pass/lengths";
import { plainText } from "./pass/markdown";
import { changedElsewhere, findSaved, versionOf } from "./pass/merge";
import { isFixed, type ExtraField, type ItemKind, type Note } from "./pass/model";
import { cleanTitle, titleFrom } from "./pass/title";
import { asNew, holdsNew, isBlank, isMeant, madeWith } from "./pass/waiting";
import { placeReady, realId, retryPlaces } from "./places";
import { FINAL, isResting, SAVE_IDLE_MS } from "./refusals";
import { SaveQueue } from "./save-queue";
import { allNotes, findNote, isHomeless, movingNotes, unsavedNotes, waitingNotes } from "./state";
import { TEXT } from "./text";
import { undo } from "./undoing";
import { flushWaiting } from "./waiting";

export const saves = new SaveQueue((id) => inBackground(() => save(id)), SAVE_IDLE_MS);
/** The Proton ids of notes trashed here and when, so a reading that started earlier does not bring them back. */
export const trashed = new Map<string, number>();

/** A note as Proton gets it. One still without a title gets its first line. */
const outgoing = (note: Note): { title: string; text: string } => ({ title: cleanTitle(note.title) || cleanTitle(titleFrom(plainText(note.text))) || TEXT.untitled, text: note.text.trimEnd() });

const knownItems = (): string[] => allNotes(store.current).flatMap((note) => note.itemId ?? []);

/** What has to be read beside the notes to find this one. */
const kindsOf = ({ kind }: Pick<Note, "kind">): ItemKind[] => (kind ? [kind] : []);

/** The id of a new note that was sent earlier, if Proton has it: a create whose answer was lost must not run twice. */
async function findSent({ sent, shareId, kind }: Pick<Note, "sent" | "shareId" | "kind">): Promise<string | null> {
  if (!sent) return null;
  const { notes } = await readContent(shareId, kindsOf({ kind }));
  // (a note that was made here has another id than Proton's, so what it is in Proton is not this one)
  const others = allNotes(store.current).flatMap((note) => (note.itemId && note.id !== note.itemId ? [note.itemId] : []));
  return findSaved(notes, { ...sent, kind }, [...sent.known, ...others])?.itemId ?? null;
}

/** Keeps what another device wrote into the note since it was last read, before a save writes over it. False when the note is in the trash, or gone. */
async function keepOther(id: string, shareId: string, itemId: string): Promise<boolean> {
  const theirs = await readNote(shareId, itemId).catch(async (error: unknown) => {
    if (error instanceof OfflineError || error instanceof SignedOutError) throw error;
    // (deleted for good or moved to another vault somewhere else looks like any other refusal)
    const { notes, unopened } = await readContent(shareId, kindsOf(findNote(store.current, id) ?? {}));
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

/** The fields of a note that is in the trash, with the hidden values this device does not keep, if Proton still has them. */
async function withSecrets(note: Note, itemId: string): Promise<ExtraField[]> {
  if (!note.fields.some(isBlank)) return note.fields;
  const theirs = (await readTrashed(note.shareId, itemId).catch(() => null))?.fields ?? [];
  return note.fields.map((field) => (isBlank(field) ? (theirs.find((other) => isMeant(other, field)) ?? field) : field));
}

/** The fields an item was made with are in Proton. */
function settleFields(id: string, { fields, done }: ReturnType<typeof madeWith>): void {
  const note = findNote(store.current, id);
  if (!note) return;
  const waiting = note.waiting?.filter((change) => !done.has(change.id));
  patchNote(id, { fields: [...note.fields.filter(isFixed), ...fields], waiting: waiting?.length ? waiting : undefined, partsAt: moment() });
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
  if (isResting()) return saves.retry(id);
  if (!note.itemId && !note.title.trim() && !note.text.trim() && !holdsNew(note)) {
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
    if (weightOf({ title, text, fields: note.fields }) > MAX_ITEM_BYTES) throw new Error("the note is too long");
    const place = note.itemId ? { shareId: note.shareId, folderId: note.folderId } : await placeReady(note.shareId, note.folderId);
    const { shareId } = place;
    let made: ReturnType<typeof madeWith> | null = null;
    let itemId = note.itemId ?? (await findSent({ ...note, shareId }));
    if (itemId) {
      if (note.itemId && !(await keepOther(id, shareId, itemId))) {
        const fields = await withSecrets(findNote(store.current, id) ?? note, itemId);
        patchNote(id, { itemId: null, sent: undefined, known: undefined, local: "dirty", fields });
        notify("ok", `${TEXT.madeAgain} ${title}${note.hasFiles ? `. ${TEXT.withoutFiles}` : ""}`);
        return await save(id);
      }
      const known = findNote(store.current, id)?.known;
      patchNote(id, { known: known && [...known, { title, text }] });
      await updateNote(shareId, itemId, title, text);
    } else {
      const sent = { title, text, known: knownItems() };
      const parts = asNew(findNote(store.current, id) ?? note);
      if (note.kind) made = madeWith(parts);
      // (when the answer is lost, a change that went with the item is looked for before it is sent again)
      patchNote(id, { sent, ...parts, waiting: parts.waiting?.map((change) => (made?.done.has(change.id) ? { ...change, tried: true } : change)) });
      await keepNow();
      itemId = (note.kind && made ? await createItem(shareId, place.folderId, note.kind, title, text, made.fields) : await createNote(shareId, place.folderId, title, text)) ?? (await findSent({ sent, shareId, kind: note.kind }));
    }
    if (itemId && store.current.offline) store.set({ offline: false });
    const now = findNote(store.current, id);
    if (!now) {
      if (itemId && !note.itemId) void sendToTrash({ ...note, title, shareId }, itemId);
      return;
    }
    if (made) settleFields(id, made);
    const unchanged = now.title.trim() === title && now.text.trimEnd() === text;
    setNotes(shareId, (notes) =>
      withoutCopies(notes, id, itemId).map((n) => (n.id === id ? { ...n, itemId, sent: itemId ? undefined : n.sent, savedAt: moment(), known: unchanged ? undefined : [{ title, text }], local: unchanged ? undefined : "dirty", problem: undefined } : n)),
    );
    uploadedNote(note.itemId ? "changed" : "made", { ...now, title });
    if (!note.itemId && now.folderId !== place.folderId) void putInFolder([id], now.folderId);
    if (!note.itemId && findNote(store.current, id)?.waiting) void flushWaiting(id);
  } catch (error) {
    if (tellAway(error)) return patchNote(id, { local: "dirty" });
    const problem = message(error);
    patchNote(id, { local: "failed", problem });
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
    tellAway(error);
    notify("error", `${TEXT.trashFailed} ${message(error)}`);
    return false;
  }
}

/** Trashes a note after its last changes are saved, so the trash has them too. When they cannot be, it stays, or goes without them if `lossy`. */
async function trashOne(picked: Note, lossy: boolean): Promise<boolean> {
  const note = findNote(store.current, picked.id);
  if (!note) return false;
  if (isHomeless(store.current, note)) {
    saves.forget(note.id);
    dropNote(note);
    return false;
  }
  if (note.itemId && (note.local || note.waiting)) {
    await (note.waiting ? flushWaiting(note.id) : saves.flush(note.id));
    const now = findNote(store.current, note.id);
    if (!now?.itemId) return false;
    if ((now.local || now.waiting) && !lossy) {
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

/** The folder Proton has a note in, while its move is on the way. */
const movedFrom = new Map<string, string | null>();

/** Shows notes in a folder at once and tells Proton in the background. */
export function putInFolder(ids: readonly string[], target: string | null): Promise<unknown> {
  const folderId = realId(target);
  const notes = ids.map((id) => findNote(store.current, id)).filter((note) => note !== undefined);
  store.batch(() => {
    for (const { id, itemId, folderId: from, moving } of notes) {
      if (itemId && !moving) movedFrom.set(id, from);
      patchNote(id, itemId ? { folderId, moving: true } : { folderId });
    }
  });
  return Promise.all(notes.map(({ id, itemId }) => itemId && move(id)));
}

/** Tells Proton the folder a note is in here. Without a connection, after too many requests, or while Proton refuses the folder, it waits; a refused move is undone. */
async function move(id: string): Promise<void> {
  if (store.current.offline || isResting()) return;
  let tried: string | null = null;
  try {
    await saves.after(id, () =>
      inBackground(async () => {
        const note = findNote(store.current, id);
        if (!note?.itemId || !note.moving) return;
        tried = note.folderId;
        const { shareId, folderId } = await placeReady(note.shareId, note.folderId);
        await moveNote(shareId, note.itemId, folderId);
        movedFrom.set(id, folderId);
        uploadedNote("moved", { ...note, shareId, folderId });
        const wanted = findNote(store.current, id)?.folderId;
        if (wanted === folderId || wanted === note.folderId) patchNote(id, { folderId, moving: undefined, movedAt: moment() });
      }),
    );
  } catch (error) {
    if (tellAway(error) || message(error) === TEXT.tooMany) return;
    const note = findNote(store.current, id);
    if (note?.folderId && findFolder(note.folderId)?.folder.local) return;
    if (note && note.folderId === realId(tried)) {
      const from = realId(movedFrom.get(id) ?? null);
      undo(note.shareId, () => patchNote(id, { moving: undefined, ...(movedFrom.has(id) && { folderId: from && findFolder(from) ? from : null }) }));
    }
    notify("error", `${TEXT.moveFailed} ${message(error)}`);
  }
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
  setNotes(shareId, (notes) => [{ ...note, id: newId, ...asNew(note), shareId, folderId: null, itemId: null, sent: undefined, known: undefined, moving: undefined, problem: undefined, local: "dirty" }, ...notes]);
  saves.touch(newId);
  void saves.flush(newId);
  if (note.hasFiles) notify("ok", TEXT.withoutFiles);
}

/** Sends everything Proton does not have yet: the vaults and folders first, then the moves and the notes. */
export async function saveAll(): Promise<void> {
  if (store.current.offline || isResting()) return;
  await retryPlaces();
  await saveNotes();
}

/** Sends the moves, the notes and their fields and files Proton does not have yet. */
export async function saveNotes(): Promise<void> {
  const moves = movingNotes(store.current).map((note) => move(note.id));
  for (const note of unsavedNotes(store.current)) if (note.local !== "pending") saves.touch(note.id);
  const waiting = waitingNotes(store.current).map((note) => flushWaiting(note.id));
  await Promise.all([...moves, saves.flushAll(), ...waiting]);
}
