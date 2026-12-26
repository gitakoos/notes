import { shownAs, type FileKind } from "./files";
import type { Found } from "./import";
import { MAX_NAME, MAX_TEXT } from "./lengths";
import type { Split } from "./split";

/** The largest file Proton Pass takes (https://proton.me/pass/file-attachment). */
export const MAX_FILE_BYTES = 100_000_000;

export const FILE_SORTS = ["pictures", "media", "pdfs", "others"] as const;
export type FileSort = (typeof FILE_SORTS)[number];

const SORTS: Record<FileKind, FileSort> = { image: "pictures", audio: "media", video: "media", pdf: "pdfs", text: "others" };
const VIDEOS = /\.(mkv|avi|wmv|mpe?g)$/i;

export const sortOf = (place: string): FileSort => (VIDEOS.test(place) ? "media" : SORTS[shownAs(place)?.kind ?? "text"]);

/** What of a folder is taken over, and how. */
export interface Choice {
  /** The folders left out, each by itself; "" stands for the notes at the top. */
  without: ReadonlySet<string>;
  /** The files that come along with the notes they are in. */
  sorts: ReadonlySet<FileSort>;
  /** The files no note has in its text come too, in one more note for each folder. */
  unlinked: boolean;
  split: Split;
}

export const EVERYTHING: Choice = { without: new Set(), sorts: new Set(FILE_SORTS), unlinked: false, split: "parts" };

export const folderIn = (place: string): string => place.slice(0, Math.max(0, place.lastIndexOf("/")));

/** A folder with notes in it or in a folder of it. */
export interface Branch {
  path: string;
  name: string;
  /** How many notes are in it, without the folders in it. */
  notes: number;
  branches: Branch[];
}

/** The folders of the notes as a tree. */
export function branchesOf(notes: readonly Found[]): Branch[] {
  const top: Branch = { path: "", name: "", notes: 0, branches: [] };
  const known = new Map([["", top]]);
  const reach = (path: string): Branch => {
    const there = known.get(path);
    if (there) return there;
    const branch: Branch = { path, name: path.slice(path.lastIndexOf("/") + 1), notes: 0, branches: [] };
    known.set(path, branch);
    reach(folderIn(path)).branches.push(branch);
    return branch;
  };
  for (const { place } of notes) reach(folderIn(place)).notes++;
  for (const { branches } of known.values()) branches.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return top.branches;
}

/** The paths of a branch and of all in it. */
export const pathsOf = ({ path, branches }: Branch): string[] => [path, ...branches.flatMap(pathsOf)];

/** The nearest folder with notes a file is in. */
function homeIn(folders: ReadonlySet<string>, place: string): string {
  let path = folderIn(place);
  while (path && !folders.has(path)) path = folderIn(path);
  return path;
}

/** What is known of a note before anything is taken over. */
export interface Surveyed<T extends Found = Found> {
  file: T;
  title: string;
  length: number;
  /** Proton takes it as one note. */
  fitsWhole: boolean;
  /** The files in its text. */
  files: readonly T[];
}

export interface Chosen<T extends Found = Found> {
  notes: T[];
  /** The files that come with a note, of the chosen sorts. */
  linked: T[];
  /** The files in the chosen folders that no note has, by the folder their note goes to. */
  unlinked: Map<string, T[]>;
  /** How many files of each sort there are to choose from, and their size. */
  sorts: Record<FileSort, { count: number; size: number }>;
  /** The files no note has that could come too. */
  others: { count: number; size: number };
  /** Notes too long for Proton Pass's own apps. */
  long: { name: string; length: number; fitsWhole: boolean }[];
  titles: { name: string; length: number }[];
  /** Files Proton does not take. */
  big: { name: string; size: number }[];
}

const isTaken = ({ size }: Found): boolean => size <= MAX_FILE_BYTES;

/** What a choice takes of the notes and the other files of a folder. */
export function choose<T extends Found>(notes: readonly Surveyed<T>[], others: readonly T[], { without, sorts, unlinked }: Choice): Chosen<T> {
  const chosen = notes.filter(({ file }) => !without.has(folderIn(file.place)));
  const linked = [...new Set(chosen.flatMap(({ files }) => files))];
  const inAnyNote = new Set(notes.flatMap(({ files }) => files));
  const folders = new Set(notes.flatMap(({ file }) => file.place.split("/").map((_, index, names) => names.slice(0, index).join("/"))));
  const loose = others.filter((file) => !inAnyNote.has(file) && !without.has(homeIn(folders, file.place)));
  const possible = [...linked, ...(unlinked ? loose : [])];
  const count = (files: readonly T[]): { count: number; size: number } => ({ count: files.length, size: files.reduce((sum, { size }) => sum + size, 0) });
  const isWanted = (file: T): boolean => isTaken(file) && sorts.has(sortOf(file.place));
  const byHome = new Map<string, T[]>();
  for (const file of unlinked ? loose.filter(isWanted) : []) {
    const home = homeIn(folders, file.place);
    byHome.set(home, [...(byHome.get(home) ?? []), file]);
  }
  return {
    notes: chosen.map(({ file }) => file),
    linked: linked.filter(isWanted),
    unlinked: byHome,
    sorts: Object.fromEntries(FILE_SORTS.map((sort) => [sort, count(possible.filter((file) => isTaken(file) && sortOf(file.place) === sort))])) as Chosen["sorts"],
    others: count(loose.filter(isTaken)),
    long: chosen.filter(({ length, fitsWhole }) => length > MAX_TEXT || !fitsWhole).map(({ file, length, fitsWhole }) => ({ name: file.place, length, fitsWhole })),
    titles: chosen.filter(({ title }) => title.length > MAX_NAME).map(({ file, title }) => ({ name: file.place, length: title.length })),
    big: possible.filter((file) => !isTaken(file)).map(({ place, size }) => ({ name: place, size })),
  };
}
