import { branchesOf, folderIn, type Branch, type Surveyed } from "./choice";
import type { Found } from "./import";

/** A row of the picture of a vault as an import will make it. */
export interface LookRow {
  kind: "folder" | "note";
  name: string;
  depth: number;
  /** How many notes are in a folder and in the ones in it. */
  count?: number;
}

/** So many notes of a folder are shown: enough to see that they are in it. */
const NOTES_SHOWN = 2;

const countIn = ({ notes, branches }: Branch): number => branches.reduce((sum, branch) => sum + countIn(branch), notes);

/** The first rows of what an import makes of the chosen notes, and how many folders and notes at the top are not in them. The first folder is shown open. */
export function lookOf<T extends Found>(notes: readonly Surveyed<T>[], most: number): { rows: LookRow[]; more: number } {
  const inside = (path: string): Surveyed<T>[] => notes.filter(({ file }) => folderIn(file.place) === path);
  const noteRows = (path: string, depth: number, count: number): LookRow[] => inside(path).slice(0, count).map(({ title, file }) => ({ kind: "note", name: title || file.place, depth }));
  const open = (branch: Branch, depth: number): LookRow[] => [
    { kind: "folder", name: branch.name, depth, count: countIn(branch) },
    ...branch.branches.flatMap((under, index) => (index ? [{ kind: "folder" as const, name: under.name, depth: depth + 1, count: countIn(under) }] : open(under, depth + 1))),
    ...noteRows(branch.path, depth + 1, NOTES_SHOWN),
  ];
  const branches = branchesOf(notes.map(({ file }) => file));
  const others: LookRow[] = [...branches.slice(1).map((branch) => ({ kind: "folder" as const, name: branch.name, depth: 0, count: countIn(branch) })), ...noteRows("", 0, notes.length)];
  const first = branches[0] ? open(branches[0], 0) : [];
  const kept = Math.max(most - first.length, Math.min(others.length, Math.floor(most / 2)));
  const rows = [...first.slice(0, most - Math.min(kept, others.length)), ...others.slice(0, kept)];
  return { rows, more: Math.max(0, others.length - kept) };
}
