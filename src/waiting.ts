import { message, notify, patchNote, setFiles, store, tellAway, uploadedNote } from "./app-store";
import { inBackground } from "./background";
import { fieldLabel } from "./field-names";
import { keepNow } from "./keeping";
import { moment } from "./moment";
import { changeField as sendField, detachFile, listAttachments, readFiles, readItem, seenStore, waitingStore, type FileReader, type WantedFiles } from "./pass/api";
import type { FieldStep } from "./pass/history";
import { MAX_ITEM_BYTES, weightOf } from "./pass/lengths";
import { freeName, type Attachment, type ExtraField, type FieldChange, type Note, type NoteChange } from "./pass/model";
import { arrivedFile, filesFrom, isBlank, isDone, isMeant, isOpen, withField, withFieldChange } from "./pass/waiting";
import type { Deed } from "./pass/uploads";
import { FINAL, isResting, SAVE_IDLE_MS } from "./refusals";
import { SaveQueue } from "./save-queue";
import { saves } from "./saving";
import { MAX_FILE_BYTES, MAX_FILES, sendFile } from "./sending";
import { findNote, isHomeless } from "./state";
import { TEXT } from "./text";

/** The fields and files that wait: they go at once, after the text of their note, and a refused one again later and later. */
export const waitingQueue = new SaveQueue((id) => sendWaiting(id), SAVE_IDLE_MS);

/** Sends what waits of a note now. */
export function flushWaiting(id: string): Promise<void> {
  waitingQueue.touch(id);
  return waitingQueue.flush(id);
}

const accountId = (): string => store.current.account?.id ?? "";

const patchChange = (id: string, changeId: string, change: Partial<Pick<NoteChange, "mark" | "problem" | "tried" | "known">>): void =>
  setWaiting(id, (waiting) => waiting.map((one) => (one.id === changeId ? { ...one, ...change } : one)));

function setWaiting(id: string, change: (waiting: NoteChange[]) => NoteChange[]): void {
  const note = findNote(store.current, id);
  if (!note) return;
  const waiting = change(note.waiting ?? []);
  patchNote(id, { waiting: waiting.length ? waiting : undefined });
}

/** A note nothing was written in yet begins with what is added to it. */
function begin(id: string): void {
  const note = findNote(store.current, id);
  if (note?.local !== "draft") return;
  patchNote(id, { title: note.title || TEXT.untitled, local: "dirty" });
  saves.touch(id);
}

/** Shows a change at once and sends it in the background. */
function add(id: string, change: (waiting: NoteChange[]) => NoteChange[]): void {
  store.batch(() => {
    begin(id);
    setWaiting(id, change);
  });
  void flushWaiting(id);
}

/** Adds a field without `from`, deletes one without `to`, or gives it another name or value. */
export const changeField = (id: string, from: ExtraField | null, to: ExtraField | null): void => add(id, (waiting) => withFieldChange(waiting, { id: crypto.randomUUID(), kind: "field", from, to }));

/** Takes over what is typed in a field: it goes once the typing rests. */
export function writeField(id: string, from: ExtraField | null, to: ExtraField): void {
  store.batch(() => {
    begin(id);
    setWaiting(id, (waiting) => withFieldChange(waiting, { id: crypto.randomUUID(), kind: "field", from, to }));
  });
  waitingQueue.touch(id);
}

/** Takes the steps that make the fields those of an older version again. */
export const restoreFields = (id: string, steps: readonly FieldStep[]): void =>
  add(id, (waiting) => steps.reduce((all, { from, to }) => withFieldChange(all, { id: crypto.randomUUID(), kind: "field", from, to, isQuiet: true }), waiting));

/** Deletes the encrypted copy of a file once the note is kept without it; what stays by a crash goes at the next start. */
const dropCopy = (fileId: string): Promise<void> =>
  keepNow()
    .then(() => waitingStore.drop(accountId(), fileId))
    .catch(() => undefined);

/** Once the note is kept with the file Proton has, the copy that waited is the one of that file. */
async function settleCopy(changeId: string): Promise<void> {
  const made = arrived.get(changeId);
  if (!made) return dropCopy(changeId);
  await keepNow();
  await waitingStore.settle(accountId(), changeId, made.id).catch(() => dropCopy(changeId));
}

/** Attaches a chosen file: it is there as soon as its encrypted copy is on this device. */
export async function attach(id: string, pickedId: number, name: string, size: number): Promise<void> {
  const fileId = crypto.randomUUID();
  begin(id); // (a draft is dropped when it is left, which can be before the copy is made)
  await waitingStore.keep(accountId(), fileId, pickedId);
  if (!findNote(store.current, id)) return dropCopy(fileId);
  add(id, (waiting) => [...waiting, { id: fileId, kind: "attach", name, size }]);
}

/** The files Proton got since the start, by the id they waited under: what was opened before still means them. */
const arrived = new Map<string, Attachment>();

/** Takes a file off a note. One that only waits here is simply gone. */
export function detach(id: string, file: Attachment): void {
  const own = findNote(store.current, id)?.waiting?.find((change) => change.id === file.id);
  if (own && isOpen(own)) {
    setWaiting(id, (waiting) => waiting.filter((change) => change !== own));
    void dropCopy(file.id);
    notify("ok", TEXT.fileDropped);
  } else add(id, (waiting) => [...waiting, { id: crypto.randomUUID(), kind: "detach", file: arrived.get(file.id) ?? file }]);
}

/** Reads files of a note, from the copies that wait here, the ones of an earlier reading, or Proton. It fails when Proton does not answer at all. */
export async function readAttached({ shareId, itemId, waiting }: Note, { ids, names }: WantedFiles, { listed, read }: FileReader): Promise<void> {
  const waits = (id: string): boolean => waiting?.some((change) => change.kind === "attach" && change.id === id) ?? false;
  const own = ids.filter(waits).map((id) => waitingStore.read(accountId(), id).then((bytes) => read(id, bytes), (error: Error) => read(id, error)));
  const others = new Map(ids.filter((id) => !waits(id)).map((id) => [arrived.get(id)?.id ?? id, id]));
  await Promise.all(own);
  if (!others.size && (ids.length || !names)) return;
  if (!itemId) throw new Error(TEXT.saveFailed);
  await readFiles(accountId(), shareId, itemId, { ids: [...others.keys()], names }, { listed, read: (id, bytes) => read(others.get(id) ?? id, bytes) });
}

/** The bytes of one file of a note. */
export const readOne = (note: Note, id: string): Promise<Uint8Array<ArrayBuffer>> =>
  new Promise((resolve, reject) => {
    const read = (_: string, bytes: Uint8Array<ArrayBuffer> | Error): void => (bytes instanceof Error ? reject(bytes) : resolve(bytes));
    readAttached(note, { ids: [id] }, { read }).then(() => reject(new Error(TEXT.notShown)), reject); // (after the file came this changes nothing)
  });

async function sendWaiting(id: string): Promise<void> {
  if (store.current.signingIn === "browser") return waitingQueue.touch(id);
  if (isResting()) return waitingQueue.retry(id);
  await saves.flush(id);
  // (what is typed meanwhile goes after its own rest)
  const meant = new Set(findNote(store.current, id)?.waiting?.map((change) => change.id));
  const next = (): NoteChange | undefined => {
    const note = findNote(store.current, id);
    const { offline, phase } = store.current;
    return note?.itemId && !offline && !isResting() && phase !== "login" && !isHomeless(store.current, note) ? note.waiting?.find((change) => meant.has(change.id)) : undefined;
  };
  let isRefused = false;
  for (let change = next(); change; change = next()) {
    const { id: changeId } = change;
    const files = filesFrom(findNote(store.current, id)?.waiting ?? [], changeId, MAX_FILES, MAX_FILE_BYTES);
    if (files.length > 1) {
      await saves.after(id, () => inBackground(() => sendTogether(id, files)));
      if (isResting()) isRefused = true;
      continue;
    }
    meant.delete(changeId);
    if (!(await saves.after(id, () => inBackground(() => send(id, changeId))))) isRefused = true;
  }
  if (isRefused) waitingQueue.retry(id);
}

/** What Proton has of a note, when that has to be known first: the answer to a change was lost, or a hidden field was kept without its value. */
async function beforeSending(change: NoteChange, shareId: string, itemId: string): Promise<{ next: NoteChange; now: Awaited<ReturnType<typeof readItem>> | null }> {
  const from = change.kind === "field" && change.from && isBlank(change.from) ? change.from : null;
  if (!change.tried && !from) return { next: change, now: null };
  const now = await readItem(shareId, itemId);
  const there = (wanted: ExtraField | null | undefined): ExtraField | undefined => (wanted ? now.note?.fields.find((field) => isMeant(field, wanted)) : undefined);
  const meant = (change.kind === "field" ? there(change.sent) : undefined) ?? there(from);
  return { next: meant && change.kind === "field" ? { ...change, from: meant } : change, now };
}

/** The ids of the files a note has, to know the one that is attached next. */
async function knownFiles({ id, shareId, itemId, hasFiles }: Note): Promise<string[]> {
  const { [id]: files } = store.current.files;
  const list = Array.isArray(files) ? files : hasFiles && itemId ? await listAttachments(shareId, itemId) : [];
  return list.map((file) => file.id);
}

const deliver = (change: NoteChange, shareId: string, itemId: string): Promise<void> => {
  if (change.kind === "field") return sendField(shareId, itemId, change.from, change.to);
  if (change.kind === "detach") return detachFile(shareId, itemId, change.file.id);
  return sendFile(shareId, itemId, () => waitingStore.attach(accountId(), change.id, shareId, itemId, change.name));
};

const isDrop = (change: NoteChange): boolean => change.kind === "detach" || (change.kind === "field" && !change.to);

const deedOf = (change: NoteChange): Deed => (change.kind === "attach" ? "file" : change.kind === "detach" ? "fileDropped" : change.to ? "field" : "fieldDropped");

/** Sends one change. False when it was refused and should go again later. */
async function send(id: string, changeId: string): Promise<boolean> {
  const note = findNote(store.current, id);
  const change = note?.waiting?.find((one) => one.id === changeId);
  if (!note?.itemId || !change || store.current.offline) return true;
  const { shareId, itemId } = note;
  patchChange(id, changeId, { mark: "pending" });
  try {
    const { next, now } = await beforeSending(change, shareId, itemId);
    if (next.kind === "field" && next.sent && now?.note) patchNote(id, { fields: now.note.fields });
    let files = now?.files ?? null;
    if (!now || !isDone(next, { fields: now.note?.fields ?? [], files: now.files })) {
      const known = change.kind === "attach" ? (change.known ?? (await knownFiles(note))) : undefined;
      if (next.kind === "field" && next.to && weightOf({ ...note, fields: withField(now?.note?.fields ?? note.fields, next) }) > MAX_ITEM_BYTES) throw new Error("the note is too long");
      patchChange(id, changeId, { tried: true, known, ...(next.kind === "field" && next.sent && { from: next.from, sent: undefined }) });
      await keepNow();
      await deliver(next, shareId, itemId);
      files = change.kind === "attach" ? await readItem(shareId, itemId).then((after) => after.files, () => null) : null;
      if (change.kind === "attach" && !files) {
        patchChange(id, changeId, { mark: undefined }); // (sent, but its id in Proton is not known: that is looked for again)
        return false;
      }
    }
    settle(id, next, files);
    return true;
  } catch (error) {
    if (tellAway(error)) {
      patchChange(id, changeId, { mark: undefined });
      return true;
    }
    return refused(id, change, message(error));
  }
}

/** Sends several files with one call. One that did not get there counts as tried, and goes alone next; the ones after it can go together again. */
async function sendTogether(id: string, files: readonly (NoteChange & { kind: "attach" })[]): Promise<void> {
  const note = findNote(store.current, id);
  if (!note?.itemId) return;
  const { shareId, itemId } = note;
  const patchAll = (change: Parameters<typeof patchChange>[2]): void => store.batch(() => files.forEach((file) => patchChange(id, file.id, change)));
  patchAll({ mark: "pending", tried: true });
  try {
    patchAll({ known: await knownFiles(note) });
    await keepNow();
    const outcomes = await waitingStore.attachFiles(accountId(), shareId, itemId, files);
    const now = outcomes.includes(true) ? (await readItem(shareId, itemId)).files : null;
    const isStuck = outcomes.every((outcome) => outcome === null);
    store.batch(() => {
      for (const [at, file] of files.entries()) {
        if (now && outcomes[at] === true) settle(id, file, now);
        else if (outcomes[at] === null && !isStuck) patchChange(id, file.id, { tried: undefined, known: undefined });
      }
    });
  } catch {
    // (why it failed shows when the files go one by one)
  } finally {
    patchAll({ mark: undefined });
  }
}

/** Proton has the change: what is shown of it is now what Proton has. `files` are the ones it has then, if they were read. */
function settle(id: string, change: NoteChange, files: Attachment[] | null): void {
  const changeId = change.id;
  store.batch(() => {
    const note = findNote(store.current, id);
    if (!note) return;
    const waiting = (note.waiting ?? []).filter((one) => one.id !== changeId);
    patchNote(id, { ...taken(note, change), waiting: waiting.length ? waiting : undefined, partsAt: moment(), modified: new Date().toISOString() });
    if (files) setFiles(id, files);
    const sent = note.waiting?.find((one) => one.id === changeId);
    const made = files && sent?.kind === "attach" ? arrivedFile(sent, files) : undefined;
    if (made) {
      arrived.set(changeId, made);
      setWaiting(id, (others) =>
        others.map((one) => {
          if (one.kind === "attach" && one.known) return { ...one, known: [...one.known, made.id] }; // (one with the same name is not taken for this one)
          return one.kind === "detach" && one.file.id === changeId ? { ...one, file: made } : one;
        }),
      );
    }
    uploadedNote(deedOf(change), note);
  });
  if (change.kind === "attach") void settleCopy(changeId);
  if (isDrop(change) && !(change.kind === "field" && change.isQuiet)) notify("ok", change.kind === "detach" ? TEXT.fileDropped : TEXT.fieldDropped);
}

/** The fields and files of a note once Proton took a change. */
function taken(note: Note, change: NoteChange): Partial<Note> {
  if (change.kind === "field") return { fields: withField(note.fields, change) };
  if (change.kind === "attach") return { hasFiles: true };
  void seenStore.drop(accountId(), change.file.id).catch(() => undefined);
  const { [note.id]: known } = store.current.files;
  if (!Array.isArray(known)) return {};
  const left = known.filter(({ id }) => id !== change.file.id);
  setFiles(note.id, left);
  return { hasFiles: left.length > 0 };
}

/** Proton refused a change. What was to be deleted comes back; the rest stays with the reason. */
async function refused(id: string, change: NoteChange, problem: string): Promise<boolean> {
  const isBusy = problem === TEXT.tooMany;
  const drop = findNote(store.current, id)?.waiting?.find((one) => one.kind === "detach" && one.file.id === change.id);
  if (drop) {
    setWaiting(id, (waiting) => waiting.filter((one) => one !== drop && one.id !== change.id));
    void dropCopy(change.id);
    notify("ok", TEXT.fileDropped);
    return true;
  }
  if (problem === TEXT.fieldGone && change.kind === "field" && change.to?.kind === "text" && change.to.value && !change.to.place) {
    await keepBoth(id, change.id);
    return true;
  }
  if (isDrop(change) && isBusy) patchChange(id, change.id, { mark: undefined });
  else if (isDrop(change)) setWaiting(id, (waiting) => waiting.filter((one) => one.id !== change.id));
  else patchChange(id, change.id, { mark: "failed", problem, ...(FINAL.includes(problem) && { tried: undefined, known: undefined }) }); // (after these Proton has nothing of it for sure)
  if (change.mark !== "failed") notify("error", `${nameOf(change)}: ${problem}`);
  if (change.kind !== "attach" && !isBusy) await readAgain(id);
  return !isBusy && (isDrop(change) || FINAL.includes(problem));
}

const nameOf = (change: NoteChange): string => (change.kind === "attach" ? change.name : change.kind === "detach" ? change.file.name : fieldLabel(change.to ?? change.from!));

/** The change and the later ones that were made on top of it. */
const withLater = (change: FieldChange, waiting: readonly NoteChange[]): FieldChange[] => {
  const later = waiting.find((one): one is FieldChange => one.kind === "field" && one.id !== change.id && one.from !== null && change.to !== null && isMeant(one.from, change.to));
  return later ? [change, ...withLater(later, waiting.slice(waiting.indexOf(later) + 1))] : [change];
};

/** A text that was changed on another device too: theirs stays, and the one from here becomes a field of its own. */
async function keepBoth(id: string, changeId: string): Promise<void> {
  await readAgain(id);
  const note = findNote(store.current, id);
  const change = note?.waiting?.find((one) => one.id === changeId);
  if (!note?.waiting || change?.kind !== "field") return;
  const changes = withLater(change, note.waiting);
  const { to } = changes.at(-1)!;
  const own = to && !note.fields.some((field) => isMeant(field, to)) ? { ...change, from: null, to: { ...to, name: freeName(to.name, note.fields) }, mark: undefined, tried: undefined, problem: undefined } : null;
  const gone = new Set(changes.map((one) => one.id));
  setWaiting(id, (waiting) => waiting.flatMap((one) => (one.id === changeId && own ? [own] : gone.has(one.id) ? [] : [one])));
  if (!own) return;
  notify("ok", `${TEXT.fieldElsewhere} ${own.to.name}`);
  waitingQueue.touch(id);
}

/** Takes the fields and files as Proton has them, after it refused to change them. */
async function readAgain(id: string): Promise<void> {
  const { shareId, itemId } = findNote(store.current, id) ?? {};
  const now = shareId && itemId ? await readItem(shareId, itemId).catch(() => null) : null;
  if (!now?.note) return;
  const { fields, hasFiles, modified } = now.note;
  store.batch(() => {
    patchNote(id, { fields, hasFiles, modified, partsAt: moment() });
    setFiles(id, now.files);
  });
}

