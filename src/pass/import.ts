import { freeName } from "./files";
import { linksIn, marksIn, NoteIndex } from "./links";
import type { Folder, Note } from "./model";
import { splitNote, type Split } from "./split";
import { cleanTitle } from "./title";

/** A file of the chosen folder, with its place in it, `/` between the names. */
export interface Found {
  id: number;
  place: string;
  size: number;
  created: number | null;
  modified: number | null;
}

/** A file that goes with a note, under the name its text has for it. */
export interface Enclosed<T extends Found = Found> {
  file: T;
  name: string;
}

export interface Prepared<T extends Found = Found> {
  title: string;
  /** The folder it goes to, as "Plants/Beds"; empty for the top. */
  folder: string;
  text: string;
  files: Enclosed<T>[];
}

const NOTE = /\.(md|markdown)$/i;

const splitPlace = (place: string): { folder: string; name: string } => {
  const cut = place.lastIndexOf("/");
  return { folder: place.slice(0, Math.max(0, cut)), name: place.slice(cut + 1) };
};

/** The folder a file goes to, its names as Proton keeps them. */
export const folderOf = (place: string): string =>
  splitPlace(place)
    .folder.split("/")
    .filter(Boolean)
    .map((name) => cleanTitle(name) || "_")
    .join("/");

/** What in a folder are notes, and the folders they need, each after the one it is in. */
export function sorted<T extends Found>(files: readonly T[]): { notes: T[]; others: T[]; folders: string[] } {
  const notes = files.filter(({ place }) => NOTE.test(place));
  return { notes, others: files.filter(({ place }) => !NOTE.test(place)), folders: withUpper(notes.map(({ place }) => folderOf(place))) };
}

/** Folders with all the ones above them, the upper ones first. */
export function withUpper(paths: readonly string[]): string[] {
  const all = new Set(paths.flatMap((path) => path.split("/").filter(Boolean).map((_, index, names) => names.slice(0, index + 1).join("/"))));
  return [...all].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
}

export const titleOf = (place: string): string => cleanTitle(splitPlace(place).name.replace(NOTE, ""));

/** "Plants/../Pictures/bed.png" as "Pictures/bed.png". */
function normal(place: string): string {
  const parts: string[] = [];
  for (const part of place.split(/[\\/]/)) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

function decoded(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

const asNote = ({ id, place }: Found): Note => ({ id: String(id), itemId: null, shareId: "", folderId: folderOf(place) || null, title: titleOf(place), text: "", created: "", modified: "", fields: [], hasFiles: false });

/** The files of the folder by the ways a text can mean them: from the note, from the top, or by the name alone. */
export class Places<T extends Found> {
  private readonly byPlace = new Map<string, T>();
  private readonly byName = new Map<string, T[]>();
  private readonly index: NoteIndex;

  constructor(files: readonly T[]) {
    for (const file of files) {
      const { name } = splitPlace(file.place);
      this.byPlace.set(keyOf(file.place), file);
      this.byName.set(keyOf(name), [...(this.byName.get(keyOf(name)) ?? []), file]);
    }
    const { notes, folders } = sorted(files);
    this.index = new NoteIndex(
      notes.map(asNote),
      folders.map((path): Folder => ({ id: path, name: splitPlace(path).name, parentId: splitPlace(path).folder || null })),
    );
  }

  /** What a link to a note is called in the note at a place. */
  nameOf(file: T, place: string): string {
    return this.index.nameOf(asNote(file), folderOf(place) || null);
  }

  /** The file with a name anywhere; of more the one whose folders end as the path before the name does. */
  private named(path: string): T | undefined {
    const same = this.byName.get(keyOf(splitPlace(path).name));
    return same?.find(({ place }) => keyOf(`/${place}`).endsWith(keyOf(`/${path}`))) ?? same?.[0];
  }

  find(target: string, folder: string): T | undefined {
    const names = [...(target.startsWith("/") ? [] : [normal(`${folder}/${target}`)]), normal(target)].flatMap((place) => [place, `${place}.md`]);
    const at = names.map((place) => this.byPlace.get(keyOf(place))).find(Boolean);
    return at ?? this.named(normal(target)) ?? this.named(`${normal(target)}.md`);
  }
}

const keyOf = (place: string): string => place.normalize("NFC").toLowerCase();

/** What stands between two lines of `---` at the start of a file is kept as a code block, so that it reads as what it is. */
const withFrontMatter = (text: string): string => text.replace(/^---\n([\s\S]*?)\n?---[ \t]*(?:\n|$)/, (_, lines: string) => (lines.trim() ? `\`\`\`yaml\n${lines}\n\`\`\`\n` : ""));

const isElsewhere = (address: string): boolean => /^[a-z][a-z0-9+.-]*:/i.test(address) || address.startsWith("//");

/** A note as it was in a file, for Proton: links and pictures are written as this app writes them, and the files they mean come with it. */
export function prepare<T extends Found>(place: string, raw: string, places: Places<T>): Prepared<T> {
  const { folder } = splitPlace(place);
  const text = withFrontMatter(raw.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n")).trimEnd();
  const files: Enclosed<T>[] = [];
  const nameFor = (file: T): string => {
    const known = files.find((enclosed) => enclosed.file === file);
    if (known) return known.name;
    const name = freeName(splitPlace(file.place).name, files.map((enclosed) => enclosed.name));
    files.push({ file, name });
    return name;
  };
  /** The mark in this app's writing, or null when it stays as it is. */
  const written = (target: string, words: string, isShown: boolean): string | null => {
    const [path = "", ...rest] = target.split("#");
    const heading = rest.length ? `#${rest.join("#")}` : "";
    const file = places.find(target, folder) ?? (path ? places.find(path, folder) : undefined);
    if (!file) return null;
    if (!NOTE.test(file.place)) return `![[${nameFor(file)}${isShown && /^\d+(x\d+)?$/.test(words) ? `|${words}` : ""}]]`;
    const title = places.nameOf(file, place) + heading.replace(/[[\]|]/g, " ");
    return words && words !== title ? `[[${title}|${words}]]` : `[[${title}]]`;
  };
  let out = text;
  for (const { kind, from, to, innerFrom, innerTo, target, written: inPlace } of marksIn(text).reverse()) {
    if (!target || !["link", "image", "web"].includes(kind) || (kind === "web" && (isElsewhere(target) || target.startsWith("#")))) continue;
    const words = text.slice(innerFrom, innerTo);
    const hasWords = kind === "web" || words !== target;
    const next = written(kind === "web" ? decoded(target) : target, hasWords ? words : "", kind === "image" || text[from] === "!");
    if (next !== null) out = out.slice(0, from) + inPlace(next) + out.slice(to);
  }
  return { title: titleOf(place), folder: folderOf(place), text: out, files: files.reverse() };
}

/** A long note as more notes, each with the files its own text has. */
export function split<T extends Found>(prepared: Prepared<T>, how: Exclude<Split, "whole">): Prepared<T>[] {
  const pieces = splitNote(prepared.title, prepared.text, how);
  if (pieces.length < 2) return [prepared];
  return pieces.map(({ title, text }) => {
    const names = new Set(linksIn(text).flatMap(({ kind, target }) => (kind === "image" && target ? [target.toLowerCase()] : [])));
    return { title, text, folder: prepared.folder, files: prepared.files.filter(({ name }) => names.has(name.toLowerCase())) };
  });
}

/** How a note is known again when the same folder is taken over once more. */
export const sameness = (folder: string, title: string, text: string): string => JSON.stringify([folder, title, text.trimEnd()]);

/** Parts small enough for one call: no more than so many notes and so many characters. */
export function batches<T>(items: readonly T[], sizeOf: (item: T) => number, maxCount: number, maxSize: number): T[][] {
  const parts: T[][] = [];
  let size = 0;
  for (const item of items) {
    const next = sizeOf(item);
    if (!parts.length || parts.at(-1)!.length >= maxCount || size + next > maxSize) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)!.push(item);
    size += next;
  }
  return parts;
}

