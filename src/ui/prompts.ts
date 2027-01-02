import { LossError, store } from "../app-store";
import { ICONS } from "../icons";
import type { Folder, Note, Vault, VaultContent } from "../pass/model";
import { canMoveFolder, childFolders } from "../pass/tree";
import { markOf } from "../pass/waiting";
import { realId } from "../places";
import { canShare, canWrite } from "../state";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { ask } from "./dialog";
import type { Dragged } from "./drag";
import { newItemRow } from "./kinds";
import type { ContextMenu, MenuItem } from "./popover";
import { openVaultLook } from "./vault-look";

/** A list that lets its rows be named in place. */
export interface NamingList {
  rename(id: string): void;
  newFolder(parentId: string | null): void;
  /** What changes the open vault. */
  vaultMenu(shareId: string): MenuItem[];
}

/** Signs out; after the warning that a note will be lost, the next try goes on. */
export function signingOut(actions: Actions): () => Promise<void> {
  let isWarned = false;
  return () =>
    actions.signOut(isWarned).catch((error) => {
      isWarned = error instanceof LossError;
      throw error;
    });
}

export const askSignOut = (actions: Actions): void => ask({ title: TEXT.signOut, text: TEXT.signOutAsk, action: TEXT.signOut, isDanger: true, running: TEXT.signingOut, run: signingOut(actions) });

/** Whether trashing the note loses it: Proton does not have it yet. */
export const isLostByTrash = (note: Note): boolean => !note.itemId && Boolean(note.title.trim() || note.text.trim());

/** Asks, then moves a note to Proton's trash; one Proton does not have yet is gone for good. A note with nothing in it is not asked about. */
export function trashNote(actions: Actions, note: Note): void {
  const isEmpty = !note.itemId && !isLostByTrash(note);
  const lossy = note.itemId !== null && markOf(note) === "failed";
  const text = isLostByTrash(note) ? TEXT.trashUnsavedAsk : lossy ? TEXT.trashLossyAsk : TEXT.trashAsk;
  if (isEmpty) actions.trash([note.id]);
  else ask({ title: `${TEXT.trash}: ${note.title || TEXT.untitled}`, text, action: TEXT.trash, isDanger: true, run: async () => actions.trash([note.id], lossy) });
}

/** Asks, then deletes a note whose vault is gone: Proton has no trash for it. */
export const deleteHomeless = (actions: Actions, note: Note): void =>
  ask({ title: `${TEXT.trash}: ${note.title || TEXT.untitled}`, text: `${TEXT.vaultGone} ${TEXT.trashUnsavedAsk}`, action: TEXT.trash, isDanger: true, run: async () => actions.trash([note.id]) });

/** Asks, then trashes the selected notes. */
export function trashSelected(actions: Actions, notes: readonly Note[]): void {
  const lost = notes.filter(isLostByTrash).length;
  const text = lost ? `${TEXT.trashSelectedAsk} ${TEXT.lostByTrash}: ${lost}` : TEXT.trashSelectedAsk;
  ask({ title: `${TEXT.trash} (${notes.length})`, text, action: TEXT.trash, isDanger: true, run: async () => actions.trash(notes.map((note) => note.id)) });
}

/** Asks, then deletes an empty folder; one with something in it is refused without a question. */
function deleteFolder(actions: Actions, { id, name }: Folder, { notes, folders }: VaultContent): void {
  const isEmpty = !notes.some((note) => note.folderId === id) && !folders.some((folder) => folder.parentId === id);
  if (!isEmpty) actions.deleteFolder(id);
  else ask({ title: `${TEXT.deleteFolder}: ${name}`, text: TEXT.deleteFolderAsk, action: TEXT.trash, isDanger: true, run: async () => actions.deleteFolder(id) });
}

/** What changes a folder itself. */
export const folderChanges = (actions: Actions, folder: Folder, content: VaultContent, menu: ContextMenu, rename: () => void): MenuItem[] => [
  { label: TEXT.rename, icon: ICONS.rename, run: rename },
  ...(content.folders.length > 1 ? [{ label: TEXT.moveTo, icon: ICONS.move, run: () => menu.again(folderChoices(content.folders, folder.parentId, (parentId) => actions.moveFolder(folder.id, parentId), folder.id)) }] : []),
  { label: TEXT.deleteFolder, icon: ICONS.trash, run: () => deleteFolder(actions, folder, content), divider: true },
];

/** The folders of a vault as a menu; `from` is where what moves is now, if it is in one place, `without` a folder left out with everything in it. */
export function folderChoices(folders: readonly Folder[], from: string | null | undefined, move: (folderId: string | null) => void, without?: string): MenuItem[] {
  const level = (parentId: string | null, depth: number): MenuItem[] =>
    childFolders(folders, parentId)
      .filter((folder) => folder.id !== without)
      .flatMap((folder) => [{ label: folder.name, icon: ICONS.folder, depth, current: folder.id === from, run: () => move(folder.id) }, ...level(folder.id, depth + 1)]);
  return [{ label: TEXT.topOfVault, icon: ICONS.vaults, current: from === null, run: () => move(null) }, ...level(null, 1)];
}

/** The folders notes can go to; `from` is where they are now, if they are in one place. */
export const noteChoices = (actions: Actions, ids: readonly string[], { folders }: VaultContent, from?: string | null): MenuItem[] => folderChoices(folders, from, (folderId) => actions.moveNotes(ids, folderId));

/** What a place in a list (null: the top of the vault) does with what is dragged onto it. */
export const dropInto = (actions: Actions, { folders }: VaultContent, folderId: string | null): { takes: (dragged: Dragged) => boolean; drop: (dragged: Dragged) => void } => ({
  takes: (dragged) => canWrite(store.current, store.current.vaultId) && ("notes" in dragged || canMoveFolder(folders, realId(dragged.folder), folderId)),
  drop: (dragged) => ("notes" in dragged ? actions.moveNotes(dragged.notes, folderId) : actions.moveFolder(dragged.folder, folderId)),
});

export function noteItems(actions: Actions, note: Note, content: VaultContent, menu: ContextMenu, rename: () => void): MenuItem[] {
  const isWritable = canWrite(store.current, note.shareId);
  return [
    ...(note.local === "failed" ? [{ label: TEXT.retry, icon: ICONS.refresh, run: () => actions.retryNote(note.id) }] : []),
    ...(isWritable ? [{ label: TEXT.rename, icon: ICONS.rename, run: rename }] : []),
    ...(isWritable && content.folders.length ? [{ label: TEXT.moveTo, icon: ICONS.move, run: () => menu.again(noteChoices(actions, [note.id], content, note.folderId)) }] : []),
    ...(canShare(store.current, note.shareId) ? [{ label: TEXT.share, icon: ICONS.share, run: () => actions.openShare(note.id) }] : []),
    ...(isPhone && !note.kind && note.itemId ? [{ label: TEXT.toHomeScreen, icon: ICONS.homeScreen, run: () => actions.pinNote(note.id) }] : []),
    ...(note.kind === "wifi" ? [{ label: TEXT.qrCode, icon: ICONS.qrCode, run: () => actions.openWifiCode(note.id) }] : []),
    { label: TEXT.copyText, icon: ICONS.copy, run: () => actions.copy(note.text) },
    ...(note.itemId ? [{ label: TEXT.versions, icon: ICONS.versions, run: () => actions.openVersions(note.id) }] : []),
    ...(isWritable || isLostByTrash(note) ? [{ label: TEXT.trash, icon: ICONS.trash, run: () => trashNote(actions, note), divider: true }] : []),
  ];
}

/** What can be done with a folder of the open vault. */
export function folderItems(actions: Actions, folder: Folder, content: VaultContent, menu: ContextMenu, list: NamingList): MenuItem[] {
  if (!canWrite(store.current, store.current.vaultId)) return [{ label: TEXT.open, icon: ICONS.folder, run: () => actions.openFolder(folder.id) }];
  return [
    ...(folder.local === "failed" ? [{ label: TEXT.retry, icon: ICONS.refresh, run: () => actions.retryPlace(folder.id) }] : []),
    { label: TEXT.newNoteHere, icon: ICONS.noteAdd, run: () => actions.newNote(folder.id) },
    ...newItemRow(actions, menu, folder.id),
    { label: TEXT.newSubfolder, icon: ICONS.folderAdd, run: () => list.newFolder(folder.id) },
    ...folderChanges(actions, folder, content, menu, () => list.rename(folder.id)),
  ];
}

/** What can be done with a vault. One Proton refused can be tried again or deleted, which is asked about first: it is nowhere else. */
export function vaultItems(actions: Actions, vault: Vault, notes: number, menu: ContextMenu, rename: () => void): MenuItem[] {
  const { shareId, name, local, access } = vault;
  const pin: MenuItem[] = isPhone && !local ? [{ label: TEXT.toHomeScreen, icon: ICONS.homeScreen, run: () => actions.pinVault(shareId) }] : [];
  if (access === "view") return [{ label: TEXT.open, icon: ICONS.vaults, run: () => actions.openVault(shareId) }, ...pin];
  const askFirst = (): void => ask({ title: `${TEXT.trash}: ${name}`, text: `${TEXT.deleteLocalAsk} ${notes}`, action: TEXT.trash, isDanger: true, run: async () => actions.dropVault(shareId) });
  const changes: MenuItem[] = [
    { label: TEXT.newNoteHere, icon: ICONS.noteAdd, run: () => actions.newNoteIn(shareId) },
    { label: TEXT.rename, icon: ICONS.rename, run: rename },
    { label: TEXT.vaultLook, icon: ICONS.look, run: () => openVaultLook(menu, actions, vault) },
    ...pin,
  ];
  if (local !== "failed") return changes;
  return [{ label: TEXT.retry, icon: ICONS.refresh, run: () => actions.retryPlace(shareId) }, ...changes, { label: TEXT.deleteLocal, icon: ICONS.trash, run: askFirst, divider: true }];
}
