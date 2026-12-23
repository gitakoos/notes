import { OfflineError, SignedOutError } from "./pass/api";
import { byName, type Folder, type Note, type Vault } from "./pass/model";
import { findNote, Store } from "./state";
import { TEXT } from "./text";

/** An error stays longer: it has more to read. */
const TOAST_MS = { ok: 3_500, error: 8_000 };

export const store = new Store();
let toastCount = 0;

/** What the host and the CLI can say, in the words of the window; the first that fits counts. */
const KNOWN: readonly (readonly [RegExp, string])[] = [
  [/^pass-cli did not start/, TEXT.noCli],
  [/^no keyring/, TEXT.noKeyring],
  [/^no browser/, TEXT.noBrowser],
  [/^pass-cli failed/, TEXT.cliFailed],
  [/the note is too long/, TEXT.tooLong],
  [/the title must be/, TEXT.badName],
  [/the folder is not empty/, TEXT.folderNotEmpty],
  [/invalid field name/, TEXT.badFieldName],
  [/the file is too big to show/, TEXT.tooBigToShow],
  [/the file cannot be read/, TEXT.notShown],
  [/extra password/, TEXT.extraPassword],
  [/the file could not be written/, TEXT.fileNotWritten],
  [/^the clipboard/, TEXT.clipboardFailed],
  [/due to permissions|PermissionDenied/, TEXT.noPermission],
  [/attachments are not allowed/, TEXT.noAttachments],
  [/exceeds the maximum allowed size|PayloadTooLarge/, TEXT.fileTooBig],
  [/NoQuotaLeft|ResourceLimitExceeded/, TEXT.planFull],
  [/\b429\b|too many requests/i, TEXT.tooMany],
];

/** An error in the words of the window. */
export function message(error: unknown): string {
  if (error instanceof OfflineError) return TEXT.offline;
  if (error instanceof SignedOutError) return TEXT.sessionOver;
  const text = error instanceof Error ? error.message : String(error);
  const all = error instanceof Error && typeof error.cause === "string" ? `${text}\n${error.cause}` : text;
  return KNOWN.find(([words]) => words.test(all))?.[1] ?? text;
}

const hideToast = (id: number): void => {
  if (store.current.toast?.id === id) store.set({ toast: null });
};

export function notify(kind: "ok" | "error", text: string): void {
  const id = ++toastCount;
  store.set({ toast: { id, kind, text } });
  setTimeout(() => hideToast(id), TOAST_MS[kind]);
}

/** Shows that something runs until it is done. */
export async function busy<T>(text: string, work: () => Promise<T>): Promise<T> {
  const id = ++toastCount;
  store.set({ toast: { id, kind: "busy", text } });
  try {
    return await work();
  } finally {
    hideToast(id);
  }
}

export function setNotes(shareId: string, change: (notes: Note[]) => Note[]): void {
  const content = store.current.contents[shareId] ?? { notes: [], folders: [] };
  store.set({ contents: { ...store.current.contents, [shareId]: { ...content, notes: change(content.notes) } } });
}

export function patchNote(id: string, change: Partial<Note>): void {
  const note = findNote(store.current, id);
  if (note) setNotes(note.shareId, (notes) => notes.map((n) => (n.id === id ? { ...n, ...change } : n)));
}

export const dropNote = (note: Note): void => setNotes(note.shareId, (notes) => notes.filter((n) => n.id !== note.id));

export function setFolders(shareId: string, change: (folders: Folder[]) => Folder[]): void {
  const content = store.current.contents[shareId];
  if (content) store.set({ contents: { ...store.current.contents, [shareId]: { ...content, folders: change(content.folders) } } });
}

/** A folder by its id, with the vault it is in. */
export function findFolder(id: string): { shareId: string; folder: Folder } | null {
  for (const [shareId, { folders }] of Object.entries(store.current.contents)) {
    const folder = folders.find((f) => f.id === id);
    if (folder) return { shareId, folder };
  }
  return null;
}

export function patchFolder(id: string, change: Partial<Folder>): void {
  const here = findFolder(id);
  if (here) setFolders(here.shareId, (folders) => folders.map((folder) => (folder.id === id ? { ...folder, ...change } : folder)).sort(byName));
}

export const patchVault = (shareId: string, change: Partial<Vault>): void => store.set({ vaults: store.current.vaults.map((vault) => (vault.shareId === shareId ? { ...vault, ...change } : vault)) });
