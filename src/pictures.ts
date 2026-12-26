import { fileIn, isPicture, shownAs } from "./pass/files";
import type { Note } from "./pass/model";
import { shownFiles } from "./pass/waiting";
import type { Files } from "./state";
import type { Picture } from "./ui/text-world";
import { readAttached } from "./waiting";

/** A bigger picture is only opened by itself. */
const MAX_BYTES = 30_000_000;
/** The pictures of notes looked at before are kept in memory up to this much, and only this long. */
const MAX_KEPT_BYTES = 80_000_000;
const KEPT_MS = 5 * 60_000;
const LOOK_EVERY_MS = 60_000;
const AT_ONCE = 2;

interface Kept {
  url: string;
  size: number;
  noteId: string;
  /** When its note was open last. */
  seen: number;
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

function letGo(key: string): void {
  const old = kept.get(key);
  if (old) URL.revokeObjectURL(old.url);
  kept.delete(key);
}

function keep(key: string, noteId: string, name: string, bytes: Uint8Array<ArrayBuffer>): void {
  letGo(key);
  kept.set(key, { url: URL.createObjectURL(new Blob([bytes], { type: shownAs(name)!.mime })), size: bytes.length, noteId, seen: Date.now() });
}

/** Shows a picture that is only on its way to Proton. */
export function holdPicture(noteId: string, name: string, bytes: Uint8Array<ArrayBuffer>): void {
  keep(heldKey(noteId, name), noteId, name, bytes);
  draw();
}

export function dropPicture(noteId: string, name: string): void {
  letGo(heldKey(noteId, name));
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

function fetchPicture(note: Note, fileId: string, name: string): void {
  if (coming.has(fileId)) return;
  coming.add(fileId);
  waiting.push(async () => {
    try {
      keep(fileId, note.id, name, await readAttached(note, fileId));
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
  const { list, rest } = shownFiles(note, files);
  const file = fileIn(list, target);
  if (!file && rest === "loading") return "loading";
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
    letGo(key);
    size -= picture.size;
  }
}

/** Lets go of the pictures whose note was left a while ago. */
export function forgetPictures(openNoteId: string | null, now: number): void {
  for (const [key, picture] of kept) {
    if (picture.noteId === openNoteId) picture.seen = now;
    else if (now - picture.seen >= KEPT_MS) letGo(key);
  }
}

export const watchPictures = (openNoteId: () => string | null): void => void setInterval(() => forgetPictures(openNoteId(), Date.now()), LOOK_EVERY_MS);
