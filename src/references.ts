import { store } from "./app-store";
import type { Refer } from "./assistant/references";
import { named } from "./assistant/worker";
import { chosenVaults } from "./assistant-reach";
import { linkName, NoteIndex } from "./pass/links";
import type { Folder, Note } from "./pass/model";
import { fold } from "./pass/search";
import { findNote } from "./state";

const isSame = (name: string, other: string): boolean => fold(linkName(name)) === fold(linkName(other));

/** The folder at a path below another one; undefined when there is none. */
function folderAt(folders: readonly Folder[], path: readonly string[], parentId: string | null = null): string | null | undefined {
  const [name, ...rest] = path;
  if (name === undefined) return parentId;
  const folder = folders.find((one) => one.parentId === parentId && isSame(one.name, name));
  return folder && folderAt(folders, rest, folder.id);
}

/** Finds what the assistant means: a note by its short id or its title, or a folder by its path from the name of its vault. */
export const referIn = (ids: ReadonlyMap<string, string>): Refer => (target) => {
  const at = target.indexOf("#");
  const [head, words] = at < 0 ? [target, ""] : [target.slice(0, at), target.slice(at + 1)];
  const note = findNote(store.current, ids.get(head.trim()) ?? "");
  if (note) return { kind: "note", key: head.trim(), note, words: words.trim() };
  for (const [key, id] of ids) {
    const titled = findNote(store.current, id);
    if (titled?.title.trim() && isSame(titled.title, target)) return { kind: "note", key, note: titled, words: "" };
  }
  const [first = "", ...path] = target.split("/").map((name) => name.trim()).filter(Boolean);
  const vault = [...named(chosenVaults(store.current))].find(([name]) => isSame(name, first))?.[1];
  const folders = store.current.contents[vault?.shareId ?? ""]?.folders ?? [];
  const folderId = folderAt(folders, path);
  if (!vault || folderId === undefined) return null;
  return { kind: "folder", key: target, shareId: vault.shareId, folderId, name: folders.find(({ id }) => id === folderId)?.name ?? vault.name };
};

/** What a link to a note is called in a vault, or null when it is in another one. */
export function nameIn(shareId: string | null, folderId: string | null = null): (note: Note) => string | null {
  const content = shareId === null ? undefined : store.current.contents[shareId];
  const index = content && new NoteIndex(content.notes, content.folders);
  return (note) => (index && note.shareId === shareId && linkName(note.title) ? index.nameOf(note, folderId) : null);
}
