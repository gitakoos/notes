import { readFile } from "./pass/api";
import { fileIn, isPicture, shownAs } from "./pass/files";
import type { Note } from "./pass/model";
import type { Files } from "./state";
import type { Picture } from "./ui/text-world";

/** A bigger picture is only opened by itself. */
const MAX_BYTES = 30_000_000;
/** The pictures of notes looked at before are kept in memory up to this much. */
const MAX_KEPT_BYTES = 80_000_000;
const AT_ONCE = 2;

interface Kept {
  url: string;
  size: number;
  noteId: string;
}

/** The pictures shown in the texts, only in memory: by the file's id, or while Proton does not have it by its note and name. */
const kept = new Map<string, Kept>();
/** The files on their way, and the ones that could not be read since their note was opened. */
const coming = new Set<string>();
const failed = new Set<string>();
const waiting: (() => Promise<void>)[] = [];
let running = 0;
let draw: () => void = () => undefined;

/** Calls this when a picture arrived. */
export const whenPictured = (drawAgain: () => void): void => void (draw = drawAgain);

const heldKey = (noteId: string, name: string): string => `${noteId}/${name.toLowerCase()}`;

function keep(key: string, noteId: string, name: string, bytes: Uint8Array<ArrayBuffer>): void {
  const old = kept.get(key);
  if (old) URL.revokeObjectURL(old.url);
  kept.set(key, { url: URL.createObjectURL(new Blob([bytes], { type: shownAs(name)!.mime })), size: bytes.length, noteId });
}

/** Shows a picture that is only on its way to Proton. */
export function holdPicture(noteId: string, name: string, bytes: Uint8Array<ArrayBuffer>): void {
  keep(heldKey(noteId, name), noteId, name, bytes);
  draw();
}

export function dropPicture(noteId: string, name: string): void {
  const key = heldKey(noteId, name);
  const old = kept.get(key);
  if (old) URL.revokeObjectURL(old.url);
  kept.delete(key);
  draw();
}

function runNext(): void {
  const next = running < AT_ONCE ? waiting.shift() : undefined;
  if (!next) return;
  running++;
  void next().finally(() => {
    running--;
    runNext();
    draw();
  });
}

function fetchPicture({ id: noteId, shareId, itemId }: Note, fileId: string, name: string): void {
  if (!itemId || coming.has(fileId)) return;
  coming.add(fileId);
  waiting.push(async () => {
    try {
      keep(fileId, noteId, name, await readFile(shareId, itemId, fileId));
    } catch {
      failed.add(fileId);
    } finally {
      coming.delete(fileId);
    }
  });
  runNext();
}

/** The picture a mark in the text of a note means; read when it is asked for the first time. Null when it is no picture. */
export function pictureOf(note: Note, files: Files | undefined, target: string): Picture | null {
  if (!isPicture(target)) return null;
  const held = kept.get(heldKey(note.id, target));
  if (held) return { url: held.url };
  if (files === undefined || files === "loading") return note.hasFiles ? "loading" : "missing";
  const file = files === "failed" ? undefined : fileIn(files, target);
  if (!file || failed.has(file.id) || file.size > MAX_BYTES) return "missing";
  const known = kept.get(file.id);
  if (known) return { url: known.url };
  fetchPicture(note, file.id, file.name);
  return "loading";
}

/** A note is opened: what could not be read before is tried again, and the oldest pictures of the others are let go when there are too many. */
export function openPictures(noteId: string): void {
  failed.clear();
  let size = [...kept.values()].reduce((sum, picture) => sum + picture.size, 0);
  for (const [key, picture] of kept) {
    if (size <= MAX_KEPT_BYTES) return;
    if (picture.noteId === noteId) continue;
    URL.revokeObjectURL(picture.url);
    kept.delete(key);
    size -= picture.size;
  }
}
