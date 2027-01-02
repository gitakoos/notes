import type { Errand } from "./api";
import { lineWords, parseLines } from "./markdown";
import type { Folder, Note, Vault, VaultContent } from "./model";
import { folderPath } from "./tree";

/** Whether today's note can be written where the widget says: "unset" when it has no place or that is gone, "unread" before the vault is read. */
export function placeState({ shareId, folderId }: Pick<Errand, "shareId" | "folderId">, vaults: readonly Vault[], contents: Readonly<Record<string, VaultContent>>): "unset" | "unread" | "ready" {
  if (!shareId || !vaults.some((vault) => vault.shareId === shareId)) return "unset";
  const content = contents[shareId];
  if (!content) return "unread";
  return !folderId || content.folders.some((folder) => folder.id === folderId) ? "ready" : "unset";
}

/** The name of a place as the widget shows it. */
export const placeName = (vault: Vault, folders: readonly Folder[], folderId: string | null): string => [vault.name, ...folderPath(folders, folderId).map((folder) => folder.name)].join(" › ");

/** A line of a note on a widget. A task has what finds it again in the text: its line with an empty box, where the sign in the box is, and which one it is of the lines that say the same. */
export type WidgetLine = { kind: "text" | "heading"; words: string } | { kind: "task"; words: string; isDone: boolean; line: string; boxAt: number; nth: number };

/** The icon of a vault: its shapes on a square of 16, or a letter; the colour has Proton's number. */
export interface VaultShape {
  paths: readonly string[];
  letter: string;
  color: number;
}

/** What a widget shows: all of it, only the name while the app lock covers it, or that it is gone. */
export type WidgetView = { shareId: string } & (
  | { kind: "note"; state: "shown"; itemId: string; noteId: string; title: string; canTick: boolean; lines: WidgetLine[] }
  | { kind: "note"; state: "covered"; itemId: string; noteId: string; title: string }
  | { kind: "vault"; state: "shown"; title: string; icon: VaultShape; canWrite: boolean; notes: { id: string; title: string; words: string }[] }
  | { kind: "vault"; state: "covered"; title: string; icon: VaultShape; canWrite: boolean }
  | { kind: "note" | "vault"; state: "gone"; noteId: string | null }
);

const MAX_LINES = 200;
const MAX_WORDS = 400;
const MAX_NOTES = 50;

/** The lines of a text that have words in them. */
export function widgetLines(text: string): WidgetLine[] {
  const same = new Map<string, number>();
  return parseLines(text)
    .flatMap((line): WidgetLine[] => {
      const { kind, from, to, boxAt, isDone } = line;
      const at = boxAt === undefined ? undefined : boxAt - from;
      const source = text.slice(from, to);
      // (also a line of a code block can look like a task, and the one that is ticked is found by the text alone)
      const box = at ?? source.search(/(?<=^[ \t]*[-*+] \[)[ xX](?=\])/);
      const empty = box < 0 ? source : `${source.slice(0, box)} ${source.slice(box + 1)}`;
      const nth = same.get(empty) ?? 0;
      same.set(empty, nth + 1);
      const words = lineWords(text, line).trim().slice(0, MAX_WORDS);
      if (!words) return [];
      if (kind === "task" && at !== undefined) return [{ kind, words, isDone: isDone === true, line: empty, boxAt: at, nth }];
      return [{ kind: kind === "heading" ? kind : "text", words: kind === "bullet" ? `• ${words}` : kind === "number" ? `${source.trim().split(/\s/, 1)[0]} ${words}` : words }];
    })
    .slice(0, MAX_LINES);
}

export const goneView = (kind: "note" | "vault", shareId: string, noteId: string | null): WidgetView => ({ kind, shareId, noteId, state: "gone" });

export function noteView({ id, itemId, shareId, title, text }: Note, isCovered: boolean, canTick: boolean): WidgetView {
  const own = { kind: "note", shareId, itemId: itemId ?? "", noteId: id, title } as const;
  return isCovered ? { ...own, state: "covered" } : { ...own, state: "shown", canTick, lines: widgetLines(text) };
}

/** The notes of a vault, the last changed first. */
export function vaultView({ shareId, name, access }: Vault, icon: VaultShape, notes: readonly { note: Note; words: string }[], isCovered: boolean, untitled: string): WidgetView {
  const own = { kind: "vault", shareId, title: name, icon, canWrite: access !== "view" } as const;
  if (isCovered) return { ...own, state: "covered" };
  const last = [...notes].sort((a, b) => (a.note.modified < b.note.modified ? 1 : a.note.modified > b.note.modified ? -1 : 0)).slice(0, MAX_NOTES);
  return { ...own, state: "shown", notes: last.map(({ note, words }) => ({ id: note.id, title: note.title || untitled, words: words.slice(0, MAX_WORDS) })) };
}
