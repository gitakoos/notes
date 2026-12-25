import { busy, message, store } from "./app-store";
import { readDate } from "./format";
import { attachFile, closeOpened, exportHost, importNotes, listAttachments, OfflineError, pickFolder, readPicked, SignedOutError, type FolderFile, type ImportedNote, type PickedFolder } from "./pass/api";
import { countSecrets, fileName, fileText, FILES_FOLDER, layOut } from "./pass/export";
import { decodeText } from "./pass/files";
import { batches, Places, prepare, sameness, sorted, type Prepared } from "./pass/import";
import { NoteIndex } from "./pass/links";
import type { Attachment } from "./pass/model";
import { folderPath } from "./pass/tree";
import { addFolder, placeReady } from "./places";
import { readVault } from "./reading";
import { TEXT } from "./text";

/** What one call takes: less than the CLI allows, so that a lost answer is not much. */
const MAX_BATCH = 50;
const MAX_BATCH_CHARS = 1_000_000;
/** The longest text of a note the host takes (`MAX_NOTE_BYTES`). */
const MAX_NOTE_BYTES = 1_000_000;
/** After "too many requests" the next try waits this long, so many times. */
const REST_MS = 60_000;
const MAX_RESTS = 10;

/** How far a transfer is, for its window. */
export interface Progress {
  done: number;
  total: number;
}

/** What did not come over: the name and why. */
export interface Failure {
  name: string;
  why: string;
}

export interface Transfer {
  /** Tells how far it is; it is asked before each step whether to stop. */
  step(progress: Progress): void;
  isStopped(): boolean;
}

export interface ImportSource {
  folder: PickedFolder;
  notes: FolderFile[];
  folders: string[];
  others: FolderFile[];
}

/** Lets the user choose a folder; null when nothing was chosen. */
export async function chooseSource(): Promise<ImportSource | null> {
  const folder = await busy(TEXT.importReading, pickFolder);
  return folder && { folder, ...sorted(folder.files) };
}

/** The host lets go of the files of the folder. */
export const forgetSource = ({ folder }: ImportSource): void => void Promise.all(folder.files.map(({ id }) => closeOpened(id).catch(() => undefined)));

/** What no other try of the same call can change, and the next note would only meet again. */
const isFinal = (error: unknown): boolean => error instanceof OfflineError || error instanceof SignedOutError || [TEXT.planFull, TEXT.noPermission, TEXT.tooMany, TEXT.noCli].includes(message(error));

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Does it, and once more after a rest when Proton got too many requests. */
async function patiently<T>(work: () => Promise<T>, transfer: Transfer): Promise<T> {
  for (let rests = 0; ; rests++) {
    try {
      return await work();
    } catch (error) {
      if (message(error) !== TEXT.tooMany || rests >= MAX_RESTS) throw error;
      for (let waited = 0; waited < REST_MS && !transfer.isStopped(); waited += 1000) await pause(1000);
      if (transfer.isStopped()) throw error;
    }
  }
}

export interface Imported {
  shareId: string;
  notes: number;
  files: number;
  /** The notes that were there already. */
  same: number;
  /** The files no note has in its text. */
  left: number;
  failures: Failure[];
}

/** The folders of the vault by their path, with the ones the notes need made. */
async function readyFolders(shareId: string, paths: readonly string[], transfer: Transfer): Promise<Map<string, string>> {
  const { folders } = store.current.contents[shareId] ?? { folders: [] };
  const known = new Map(folders.map((folder) => [folderPath(folders, folder.id).map(({ name }) => name).join("/"), folder.id]));
  for (const path of paths) {
    if (known.has(path) || transfer.isStopped()) continue;
    const cut = path.lastIndexOf("/");
    const parent = cut < 0 ? null : (known.get(path.slice(0, cut)) ?? null);
    const local = addFolder(shareId, parent, path.slice(cut + 1));
    const { folderId } = await placeReady(shareId, local);
    if (folderId) known.set(path, folderId);
  }
  return known;
}

type Sent = { file: FolderFile; prepared: Prepared<FolderFile> };

const keyOf = ({ folder, title, text }: Prepared<FolderFile>): string => sameness(folder, title || TEXT.untitled, text);

/** Makes notes of the files in a folder in a vault, which can be one that is just being made. What was taken over before is not made twice. */
export async function importInto(source: ImportSource, vault: string, transfer: Transfer): Promise<Imported> {
  const { shareId } = await placeReady(vault, null);
  await readVault(shareId);
  if (!store.current.contents[shareId]) throw new Error(store.current.offline ? TEXT.offline : TEXT.refreshFailed);
  const result: Imported = { shareId, notes: 0, files: 0, same: 0, left: 0, failures: [] };
  /** The ids of the notes in the vault, by what they are. */
  const present = (): Map<string, string | null> => {
    const { notes, folders } = store.current.contents[shareId]!;
    return new Map(notes.map((note) => [sameness(folderPath(folders, note.folderId).map(({ name }) => name).join("/"), note.title, note.text), note.itemId]));
  };
  const there = present();
  const folders = await readyFolders(shareId, source.folders, transfer);
  const places = new Places([...source.notes, ...source.others]);
  const enclosed = new Set<number>();
  let done = 0;
  const step = (count: number): void => transfer.step({ done: (done += count), total: source.notes.length });
  const fail = (name: string, error: unknown): void => void result.failures.push({ name, why: message(error) });

  /** The files of a note come after it, one by one. */
  const enclose = async ({ files }: Prepared<FolderFile>, itemId: string, has: readonly string[] = []): Promise<void> => {
    for (const { file, name } of files) {
      if (transfer.isStopped()) return;
      if (has.includes(name)) continue;
      try {
        await patiently(() => attachFile(shareId, itemId, file.id, name), transfer);
        result.files++;
      } catch (error) {
        if (error instanceof OfflineError || error instanceof SignedOutError) throw error;
        fail(file.place, error);
      }
    }
  };

  const settle = async ({ prepared }: Sent, id: string): Promise<void> => {
    result.notes++;
    await enclose(prepared, id);
    step(1);
  };

  const send = async (part: readonly Sent[]): Promise<void> => {
    if (transfer.isStopped()) return;
    const notes = part.map(({ file, prepared }): ImportedNote => ({ title: prepared.title || TEXT.untitled, note: prepared.text, folderId: folders.get(prepared.folder) ?? null, created: file.created, modified: file.modified }));
    let ids: string[];
    try {
      ids = await patiently(() => importNotes(shareId, notes), transfer);
    } catch (error) {
      if (isFinal(error) || transfer.isStopped()) throw error;
      if (part.length === 1) {
        fail(part[0]!.file.place, error);
        return step(1);
      }
      // (some of them can be there in spite of the error, and would be made twice)
      await readVault(shareId);
      const made = present();
      const left: Sent[] = [];
      for (const one of part) {
        const id = made.get(keyOf(one.prepared));
        if (id) await settle(one, id);
        else left.push(one);
      }
      const half = Math.ceil(left.length / 2);
      if (left.length) await send(left.slice(0, half));
      if (left.length > half) await send(left.slice(half));
      return;
    }
    for (const [index, id] of ids.entries()) await settle(part[index]!, id);
  };

  const waiting: Sent[] = [];
  for (const file of source.notes) {
    if (transfer.isStopped()) break;
    try {
      const prepared = prepare(file.place, decodeText(await readPicked(file.id)), places);
      for (const { file: one } of prepared.files) enclosed.add(one.id);
      const same = keyOf(prepared);
      if (there.has(same)) {
        const itemId = there.get(same);
        if (prepared.files.length && itemId) await enclose(prepared, itemId, (await listAttachments(shareId, itemId)).map(({ name }) => name));
        result.same++;
        step(1);
      } else if (new TextEncoder().encode(prepared.text).length > MAX_NOTE_BYTES) {
        fail(file.place, new Error(TEXT.tooLong));
        step(1);
      } else waiting.push({ file, prepared });
    } catch (error) {
      if (isFinal(error)) throw error;
      fail(file.place, error);
      step(1);
    }
  }
  try {
    for (const part of batches(waiting, ({ prepared }) => prepared.text.length, MAX_BATCH, MAX_BATCH_CHARS)) await send(part);
  } finally {
    result.left = source.others.filter(({ id }) => !enclosed.has(id)).length;
    await readVault(shareId);
  }
  return result;
}

export interface Exported {
  notes: number;
  files: number;
  /** Secrets and one-time code keys that were left out. */
  secrets: number;
  failures: Failure[];
}

/** Writes the notes of a vault to a new folder where the user says; null when nothing was chosen. */
export async function exportVault(shareId: string, name: string, transfer: Transfer): Promise<Exported | null> {
  const content = store.current.contents[shareId];
  if (!content) return null;
  const folder = await exportHost.open(fileName(name, "", new Set()));
  if (folder === null) return null;
  const laidOut = layOut(content);
  const names = new Map(laidOut.map(({ note, names }) => [note.id, names]));
  const index = new NoteIndex(content.notes);
  const taken = new Set<string>();
  const result: Exported = { notes: 0, files: 0, secrets: countSecrets(laidOut.map(({ note }) => note)), failures: [] };
  /** The files of a note must not hold back its text: what goes wrong with them is only listed. */
  const attempt = async <T>(name: string, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await patiently(work, transfer);
    } catch (error) {
      if (error instanceof OfflineError || error instanceof SignedOutError) throw error;
      result.failures.push({ name: name || TEXT.untitled, why: message(error) });
      return null;
    }
  };
  for (const [at, { note, names: place }] of laidOut.entries()) {
    if (transfer.isStopped()) break;
    transfer.step({ done: at, total: laidOut.length });
    try {
      const { itemId } = note;
      const files = note.hasFiles && itemId ? await attempt(note.title, () => listAttachments(shareId, itemId)) : [];
      const stored: (Attachment & { stored: string })[] = [];
      for (const file of files ?? []) {
        const [ending = ""] = /(?<=.)\.[\p{L}\p{N}]{1,10}$/u.exec(file.name) ?? [];
        const own = fileName(file.name.slice(0, file.name.length - ending.length), ending, taken);
        const isSaved = await attempt(file.name, () => exportHost.file(folder, [FILES_FOLDER, own], shareId, itemId!, file.id).then(() => true));
        if (!isSaved) continue;
        stored.push({ ...file, stored: own });
        result.files++;
      }
      const modified = readDate(note.modified);
      await exportHost.note(folder, place, fileText(note, index, names, stored), modified && Math.floor(modified.getTime() / 1000));
      result.notes++;
    } catch (error) {
      if (error instanceof OfflineError || error instanceof SignedOutError) throw error;
      result.failures.push({ name: note.title || TEXT.untitled, why: message(error) });
    }
  }
  return result;
}
