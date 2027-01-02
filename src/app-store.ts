import { OfflineError, RefusedError, SignedOutError } from "./pass/api";
import { byName, type Folder, type Note, type Vault } from "./pass/model";
import { withUpload, type Deed, type Thing } from "./pass/uploads";
import { TOO_MANY } from "./refusals";
import { findNote, placeOf, Store, type Files } from "./state";
import { TEXT } from "./text";

/** An error stays longer: it has more to read. */
const TOAST_MS = { ok: 3_500, error: 8_000 };

/** Going on would lose something: it is only done when asked for once more. */
export class LossError extends Error {}

export const store = new Store();
let toastCount = 0;

/** What the host and the CLI can say, in the words of the window; the first that fits counts. */
const KNOWN: readonly (readonly [RegExp, string])[] = [
  [/^pass-cli did not start|unrecognized subcommand|unexpected argument/, TEXT.noCli],
  [/\(os error (?:28|39|112)\)/, TEXT.diskFull],
  [/not included in your current plan/, TEXT.notInPlan],
  [/^no keyring/, TEXT.noKeyring],
  [/^no browser/, TEXT.noBrowser],
  [/^pass-cli failed/, TEXT.cliFailed],
  [/the note is too long/, TEXT.tooLong],
  [/the title must be/, TEXT.badName],
  [/the folder is not empty/, TEXT.folderNotEmpty],
  [/the field is not there any more/i, TEXT.fieldGone],
  [/no public release/, TEXT.noRelease],
  [/the file is too big to show/, TEXT.tooBigToShow],
  [/the file is too big$/, TEXT.tooBig],
  [/the waiting file is gone|the kept file is damaged/, TEXT.fileGone],
  [/the file cannot be read/, TEXT.notShown],
  [/Cannot open file/, TEXT.fileNotRead],
  [/too many incorrect extra password attempts/i, TEXT.extraPasswordFailed],
  [/too many files/, TEXT.tooManyFiles],
  [/the file could not be written|the folder could not be made/, TEXT.fileNotWritten],
  [/^the clipboard/, TEXT.clipboardFailed],
  [/^signing in$/, TEXT.signingInNow],
  [/the folder could not be checked/, TEXT.folderNotChecked],
  [/Cannot create a new vault/, TEXT.noMoreVaults],
  [/does not allow you to create new vaults|organization.*vault/i, TEXT.vaultsByAdmin],
  [/does not include creating this type/, TEXT.noFolders],
  [/due to permissions|not allowed by policy|PermissionDenied/, TEXT.noPermission],
  [/attachments are not allowed/, TEXT.noAttachments],
  [/exceeds the maximum allowed size|PayloadTooLarge/, TEXT.fileTooBig],
  [/NoQuotaLeft|ResourceLimitExceeded/, TEXT.planFull],
  [TOO_MANY, TEXT.tooMany],
  [/\(os error \d+\)/, TEXT.diskError],
  [/^Error [a-z]+ing |^unexpected answer|^unknown format|JSON|^invalid /, TEXT.oddAnswer],
];

/** An error in the words of the window. */
export function message(error: unknown): string {
  if (error instanceof OfflineError) return TEXT.offline;
  if (error instanceof SignedOutError) return TEXT.sessionOver;
  const text = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error && typeof error.cause === "string" ? error.cause : null;
  const all = cause === null ? text : `${text}\n${cause}`;
  const known = KNOWN.find(([words]) => words.test(all))?.[1] ?? (cause === null ? text : TEXT.oddAnswer);
  return known === TEXT.oddAnswer && error instanceof RefusedError ? `${TEXT.refused} ${error.said}` : known;
}

/** Shows in the window what an error says of the connection and the session; whether it was only that. */
export function tellAway(error: unknown): boolean {
  if (error instanceof OfflineError) store.set({ offline: true });
  else if (error instanceof SignedOutError) store.set({ phase: "login" });
  else return false;
  return true;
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

/** Sets what is known of a note's files; nothing without `files`, so they are read again when the note is shown. */
export function setFiles(id: string, files?: Files): void {
  const { [id]: _, ...others } = store.current.files;
  store.set({ files: files === undefined ? others : { ...others, [id]: files } });
}

/** Writes down that a change reached Proton. */
function noteDown(deed: Deed, thing: Thing, id: string, name: string, place: string): void {
  store.set({ uploads: withUpload(store.current.uploads, { at: Date.now(), deed, thing, id, name, place }) });
}

export const uploadedNote = (deed: Deed, note: Note): void => noteDown(deed, "note", note.id, note.title, placeOf(store.current, note));

export const uploadedFolder = (deed: Deed, shareId: string, { id, name, parentId }: Folder): void => noteDown(deed, "folder", id, name, placeOf(store.current, { shareId, folderId: parentId }));

export const uploadedVault = (deed: Deed, { shareId, name }: Vault): void => noteDown(deed, "vault", shareId, name, "");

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
