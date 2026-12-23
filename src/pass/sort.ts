import { byName, names, type Folder, type Note } from "./model";

export const NOTE_ORDERS = ["modified", "created", "title"] as const;
export const VAULT_ORDERS = ["name", "recent", "notes"] as const;

export type NoteOrder = (typeof NOTE_ORDERS)[number];
export type VaultOrder = (typeof VAULT_ORDERS)[number];

export interface Sort<By extends string> {
  by: By;
  asc: boolean;
}

/** The direction an order starts with: names from A, everything else with the newest or the most first. */
export const naturalSort = <By extends NoteOrder | VaultOrder>(by: By): Sort<By> => ({ by, asc: by === "title" || by === "name" });

export function sortNotes(notes: readonly Note[], { by, asc }: Sort<NoteOrder>): Note[] {
  const compare = by === "title" ? (a: Note, b: Note) => names.compare(a.title, b.title) : (a: Note, b: Note) => (a[by] < b[by] ? -1 : a[by] > b[by] ? 1 : 0);
  return [...notes].sort(asc ? compare : (a, b) => compare(b, a));
}

/** Folders stand by their names; only a list from Z turns them round. */
export const sortFolders = (folders: readonly Folder[], { by, asc }: Sort<NoteOrder>): readonly Folder[] => (by === "title" && !asc ? [...folders].reverse() : folders);

/** Sorts what has a name by a number, or by the name when there is none; equal ones stand by their names. */
export function sortNamed<T extends { name: string }>(items: readonly T[], asc: boolean, rank: ((item: T) => number) | null): T[] {
  const turn = asc ? 1 : -1;
  return [...items].sort((a, b) => (rank ? turn * (rank(a) - rank(b)) || byName(a, b) : turn * byName(a, b)));
}
