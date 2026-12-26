import { busy, findFolder, message, store } from "./app-store";
import { readDate } from "./format";
import { attachFile, closeOpened, exportHost, importNotes, listAttachments, OfflineError, pickFolder, readPicked, SignedOutError, type FolderFile, type ImportedNote, type PickedFolder } from "./pass/api";
import { countSecrets, fileName, fileText, FILES_FOLDER, layOut } from "./pass/export";
import { choose, type Choice, type Chosen, type Surveyed } from "./pass/choice";
import { decodeText, freeName } from "./pass/files";
import { batches, folderOf, Places, prepare, sameness, sorted, split, withUpper, type Prepared } from "./pass/import";
import { MAX_ITEM_BYTES, MAX_TEXT, weightOf } from "./pass/lengths";
import { NoteIndex } from "./pass/links";
import type { Attachment } from "./pass/model";
import { folderPath } from "./pass/tree";
import { shownFiles, waitingFiles } from "./pass/waiting";
import { addFolder, dropFolder, dropVault, placeReady } from "./places";
import { isReading, readVault } from "./reading";
import { sendFile } from "./sending";
import { TEXT } from "./text";

/** What one call takes: less than the CLI allows, so that a lost answer is not much. */
const MAX_BATCH = 50;
const MAX_BATCH_CHARS = 1_000_000;
/** After "too many requests" the next try waits this long, so many times. */
const REST_MS = 60_000;
const MAX_RESTS = 10;

/** How much of something is done. */
export interface Count {
  label: string;
  done: number;
  total: number;
}

/** How far a transfer is, for its window: what it does now, and how much of each thing is done. */
export interface Progress {
  now: string;
  counts: readonly Count[];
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
  /** Tells that it waits, because Proton got too many requests, or that it goes on. */
  rests(isResting: boolean): void;
}

export interface ImportSource {
  folder: PickedFolder;
  notes: Surveyed<FolderFile>[];
  others: FolderFile[];
}

/** Lets the user choose a folder; null when nothing was chosen. */
export async function chooseSource(): Promise<ImportSource | null> {
  const folder = await busy(TEXT.importReading, pickFolder);
  return folder && busy(TEXT.importReading, () => survey(folder));
}

/** Looks through the notes of a folder before anything is made, so that the user can choose what comes over. */
export async function survey(folder: PickedFolder): Promise<ImportSource> {
  const found = sorted(folder.files);
  const places = new Places(folder.files);
  const notes: Surveyed<FolderFile>[] = [];
  for (const file of found.notes) {
    try {
      const { title, text, files } = prepare(file.place, decodeText(await readPicked(file.id)), places);
      notes.push({ file, title, length: text.length, fitsWhole: weightOf({ title, text }) <= MAX_ITEM_BYTES, files: files.map((enclosed) => enclosed.file) });
    } catch {
      notes.push({ file, title: "", length: 0, fitsWhole: true, files: [] }); // (the import tells that it cannot be read)
    }
  }
  return { folder, notes, others: found.others };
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
      transfer.rests(true);
      for (let waited = 0; waited < REST_MS && !transfer.isStopped(); waited += 1000) await pause(1000);
      transfer.rests(false);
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
  /** The notes it did not get to, because it was stopped. */
  rest: number;
  failures: Failure[];
}

/** Where the notes of a folder go: the folder itself, or the nearest one above it that Proton let be made. */
interface Target {
  id: string | null;
  path: string;
}

const TOP: Target = { id: null, path: "" };

/** The folders of the vault by their path, with the ones the notes need made. Proton allows only so many: what was in a refused one goes to the folder above it. */
async function readyFolders(shareId: string, paths: readonly string[], transfer: Transfer, refuse: (path: string, error: unknown) => void, begin: (path: string, index: number) => void): Promise<Map<string, Target>> {
  const { folders } = store.current.contents[shareId] ?? { folders: [] };
  const known = new Map<string, Target>(folders.map((folder) => folderPath(folders, folder.id).map(({ name }) => name).join("/")).map((path, index) => [path, { id: folders[index]!.id, path }]));
  for (const [index, path] of paths.entries()) {
    begin(path, index);
    const here = known.get(path);
    if ((here && !(here.id && findFolder(here.id)?.folder.local)) || transfer.isStopped()) continue;
    const cut = path.lastIndexOf("/");
    const above = path.slice(0, Math.max(0, cut));
    const parent = known.get(above) ?? TOP;
    known.set(path, parent);
    if (parent.path !== above) continue;
    const local = here?.id ?? addFolder(shareId, parent.id, path.slice(cut + 1));
    try {
      const { folderId } = await patiently(() => placeReady(shareId, local), transfer);
      if (folderId) known.set(path, { id: folderId, path });
    } catch (error) {
      if (!here) dropFolder(local);
      if (transfer.isStopped()) break;
      if (isFinal(error) && message(error) !== TEXT.planFull) throw error;
      refuse(path, error);
    }
  }
  begin("", paths.length);
  return known;
}

/** Reads a vault as it is now. What is there already is only known from a reading that worked: without one, notes could be made twice. */
async function reread(shareId: string): Promise<void> {
  if (isReading(shareId)) await readVault(shareId); // (it began before what is looked for)
  if (!(await readVault(shareId))) throw new Error(store.current.offline ? TEXT.offline : TEXT.refreshFailed);
}

/** A note on its way, with the file it comes from. */
interface Sent {
  name: string;
  created: number | null;
  modified: number | null;
  prepared: Prepared<FolderFile>;
}

/** Reads the chosen notes, cuts the long ones, and puts the files no note has into notes of their own. */
async function readSent(source: ImportSource, chosen: Chosen<FolderFile>, { split: how }: Choice, transfer: Transfer, fail: (name: string, error: unknown) => void): Promise<Sent[]> {
  const places = new Places(source.folder.files);
  const taken = new Set(chosen.linked);
  const out: Sent[] = [];
  for (const [index, file] of chosen.notes.entries()) {
    if (transfer.isStopped()) return out;
    transfer.step({ now: file.place, counts: [{ label: TEXT.importRead, done: index, total: chosen.notes.length }] });
    try {
      const whole = prepare(file.place, decodeText(await readPicked(file.id)), places);
      const prepared = { ...whole, files: whole.files.filter((enclosed) => taken.has(enclosed.file)) };
      const isLong = prepared.text.length > MAX_TEXT || weightOf(prepared) > MAX_ITEM_BYTES;
      const { place: name, created, modified } = file;
      for (const piece of isLong && how !== "whole" ? split(prepared, how) : [prepared]) {
        if (weightOf({ ...piece, title: piece.title || TEXT.untitled }) > MAX_ITEM_BYTES) fail(name, new Error(TEXT.tooLong));
        else out.push({ name, created, modified, prepared: piece });
      }
    } catch (error) {
      if (isFinal(error)) throw error;
      fail(file.place, error);
    }
  }
  for (const [home, files] of chosen.unlinked) {
    const names: string[] = [];
    const enclosed = files.map((file) => {
      const name = freeName(file.place.slice(file.place.lastIndexOf("/") + 1), names);
      names.push(name);
      return { file, name };
    });
    out.push({ name: home || TEXT.attachments, created: null, modified: null, prepared: { title: TEXT.attachments, folder: folderOf(`${home}/`), text: "", files: enclosed } });
  }
  return out;
}

/** Makes notes of the chosen files of a folder in a vault, which can be one that is just being made. What was taken over before is not made twice. */
export async function importInto(source: ImportSource, choice: Choice, vault: string, transfer: Transfer): Promise<Imported> {
  const chosen = choose(source.notes, source.others, choice);
  const result: Imported = { shareId: vault, notes: 0, files: 0, same: 0, left: 0, rest: 0, failures: [] };
  const fail = (name: string, error: unknown): void => void result.failures.push({ name, why: message(error) });
  const all = await readSent(source, chosen, choice, transfer, fail);
  if (transfer.isStopped()) return { ...result, rest: chosen.notes.length };

  const paths = withUpper(all.map(({ prepared }) => prepared.folder));
  const counts = {
    folders: { label: TEXT.foldersWord, done: 0, total: paths.length },
    notes: { label: TEXT.notes, done: 0, total: all.length },
    files: { label: TEXT.attachments, done: 0, total: all.reduce((sum, { prepared }) => sum + prepared.files.length, 0) },
  };
  const tell = (now: string): void => transfer.step({ now, counts: Object.values(counts).filter(({ total }) => total) });
  tell(TEXT.importChecks);

  const { shareId } = await placeReady(vault, null);
  result.shareId = shareId;
  await reread(shareId);
  /** The ids of the notes in the vault, by what they are. */
  const present = (): Map<string, string | null> => {
    const { notes, folders } = store.current.contents[shareId]!;
    return new Map(notes.filter(({ kind }) => !kind).map((note) => [sameness(folderPath(folders, note.folderId).map(({ name }) => name).join("/"), note.title, note.text), note.itemId]));
  };
  const there = present();
  const folders = await readyFolders(shareId, paths, transfer, fail, (path, index) => {
    counts.folders.done = index;
    tell(path);
  });
  const targetOf = ({ folder }: Prepared<FolderFile>): Target => folders.get(folder) ?? TOP;
  const keyOf = (prepared: Prepared<FolderFile>): string => sameness(targetOf(prepared).path, prepared.title || TEXT.untitled, prepared.text);

  /** The files of a note come after it, one by one. False when it was stopped before the last. */
  const enclose = async ({ files }: Prepared<FolderFile>, itemId: string, has: readonly string[] = []): Promise<boolean> => {
    for (const { file, name } of files) {
      if (!has.includes(name)) {
        if (transfer.isStopped()) return false;
        tell(name);
        try {
          await patiently(() => sendFile(shareId, itemId, () => attachFile(shareId, itemId, file.id, name)), transfer);
          result.files++;
        } catch (error) {
          if (error instanceof OfflineError || error instanceof SignedOutError) throw error;
          fail(file.place, error);
        }
      }
      counts.files.done++;
    }
    return true;
  };

  const settle = async ({ prepared }: Sent, id: string): Promise<void> => {
    result.notes++;
    if (await enclose(prepared, id)) counts.notes.done++;
  };

  const send = async (part: readonly Sent[]): Promise<void> => {
    if (transfer.isStopped()) return;
    tell(part[0]!.prepared.title);
    const notes = part.map(({ created, modified, prepared }): ImportedNote => ({ title: prepared.title || TEXT.untitled, note: prepared.text, folderId: targetOf(prepared).id, created, modified }));
    let ids: string[];
    try {
      ids = await patiently(() => importNotes(shareId, notes), transfer);
    } catch (error) {
      if (transfer.isStopped()) return;
      if (isFinal(error)) throw error;
      if (part.length === 1) {
        fail(part[0]!.name, error);
        counts.notes.done++;
        counts.files.done += part[0]!.prepared.files.length;
        return;
      }
      // (some of them can be there in spite of the error, and would be made twice)
      await reread(shareId);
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

  try {
    const waiting: Sent[] = [];
    for (const one of all) {
      if (transfer.isStopped()) break;
      const same = keyOf(one.prepared);
      if (!there.has(same)) {
        waiting.push(one);
        continue;
      }
      const itemId = there.get(same);
      const { files } = one.prepared;
      const isWhole = !files.length || !itemId || (await enclose(one.prepared, itemId, (await listAttachments(shareId, itemId)).map(({ name }) => name)));
      result.same++;
      if (isWhole) counts.notes.done++;
    }
    for (const part of batches(waiting, ({ prepared }) => prepared.text.length, MAX_BATCH, MAX_BATCH_CHARS)) await send(part);
  } finally {
    result.rest = all.length - counts.notes.done;
    const taken = new Set([...chosen.linked, ...[...chosen.unlinked.values()].flat()]);
    const inNotes = new Set(source.notes.flatMap(({ files }) => files));
    result.left = source.others.filter((file) => !taken.has(file) && !inNotes.has(file)).length;
    await readVault(shareId);
  }
  return result;
}

/** Forgets a vault made for an import when Proton refused it and nothing is in it. */
export function dropRefused(shareId: string): void {
  const isRefused = store.current.vaults.some((vault) => vault.shareId === shareId && vault.local === "failed");
  if (isRefused && !store.current.contents[shareId]?.notes.length) dropVault(shareId);
}

export interface Exported {
  notes: number;
  files: number;
  /** Secrets and one-time code keys that were left out. */
  secrets: number;
  /** The notes it did not get to, because it was stopped or broke off. */
  rest: number;
  /** Why it broke off. */
  problem: string;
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
  const index = new NoteIndex(content.notes, content.folders);
  const taken = new Set<string>();
  const result: Exported = { notes: 0, files: 0, secrets: countSecrets(laidOut.map(({ note }) => note)), rest: 0, problem: "", failures: [] };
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
    result.rest = laidOut.length - at;
    if (transfer.isStopped()) return result;
    transfer.step({ now: note.title, counts: [{ label: TEXT.notes, done: at, total: laidOut.length }] });
    try {
      const { itemId } = note;
      const files = note.hasFiles && itemId ? await attempt(note.title, () => listAttachments(shareId, itemId)) : [];
      const dropped = note.waiting?.filter(({ kind }) => kind === "detach");
      for (const { name } of waitingFiles(note)) result.failures.push({ name, why: TEXT.notSaved });
      const stored: (Attachment & { stored: string })[] = [];
      for (const file of shownFiles({ hasFiles: false, waiting: dropped }, files ?? []).list) {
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
      if (error instanceof OfflineError || error instanceof SignedOutError) return { ...result, problem: message(error) };
      result.failures.push({ name: note.title || TEXT.untitled, why: message(error) });
    }
  }
  return { ...result, rest: 0 };
}
