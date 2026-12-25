import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { version } from "../../package.json";
import type { AssistantSettings, Service } from "../settings";
import type { ChatMessage } from "../assistant/question";
import { demo } from "./demo";
import { parseAccount, parseAttachments, parseCreatedId, parseHistory, parseImported, parseNote, parseReading, parseVaults, unopenedIn, type Account, type Attachment, type ExtraField, type History, type Note, type Vault, type VaultReading } from "./model";

interface CliResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

/** Proton cannot be reached: nothing is wrong with what was asked, it can go again later. */
export class OfflineError extends Error {}

/** Nobody is signed in to the CLI. */
export class SignedOutError extends Error {}

const OFFLINE = /error sending request|failed to connect|dns|timed? ?out|connection (?:closed|refused|reset)|network/i;
const SIGNED_OUT = /requires an authenticated client|session has been invalidated|local encryption key not found/i;
const ANSI = /\u001b\[[0-9;]*m/g;

/** The CLI's complaint as an error with one line for the screen (it prints no note texts there); its `cause` has all of it. */
export function failure(stderr: string): Error {
  const words = stderr.replace(ANSI, "");
  const lines = words
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const line = lines.find((l) => l.startsWith("Error:"))?.slice("Error:".length).trim() ?? lines[0] ?? "pass-cli failed";
  if (SIGNED_OUT.test(words)) return new SignedOutError(line);
  return OFFLINE.test(words) ? new OfflineError(line) : new Error(line, { cause: words });
}

const inApp = (): boolean => "__TAURI_INTERNALS__" in window;

async function ask(command: string, args: Record<string, unknown> = {}): Promise<CliResult> {
  const result = await invoke<CliResult>(command, args);
  if (!result.ok) throw failure(result.stderr);
  return result;
}

const run = async (command: string, args?: Record<string, unknown>): Promise<string> => (await ask(command, args)).stdout;

/** The signed-in account; throws `SignedOutError` without one. */
export const readAccount = async (): Promise<Account> => (inApp() ? parseAccount(await run("pass_info")) : demo.account);

/** Ends the sign-in that waits for the browser; `signIn` then gives false. */
export const giveUpSignIn = (): Promise<void> => invoke("pass_login_give_up");

/** Why a sign-in failed: the first line only says that it did, the reason stands in the last one. */
export function signInFailure(complaint: string): Error {
  const error = failure(complaint);
  if (error instanceof OfflineError) return error;
  const reason = complaint.replace(ANSI, "").trim().split(/\r?\n/).at(-1)?.replace(/^\s*(?:\d+:|Error:)\s*/, "");
  return new Error(reason || error.message, { cause: error.cause });
}

/** The web sign-in; false when it was given up. */
export async function signIn(): Promise<boolean> {
  if (!inApp()) return true;
  return invoke<boolean>("pass_login").catch((error: unknown) => {
    throw typeof error === "string" ? signInFailure(error) : error;
  });
}

export async function signOut(): Promise<void> {
  if (inApp()) await run("pass_logout");
}

/** The vaults, and the ids of the ones the CLI could not open: they are not gone. */
export async function listVaults(): Promise<{ vaults: Vault[]; unopened: ReadonlySet<string> }> {
  if (!inApp()) return { vaults: demo.vaults(), unopened: new Set() };
  const { stdout, stderr } = await ask("pass_vaults");
  return { vaults: parseVaults(stdout), unopened: unopenedIn(stderr) };
}

export const createVault = async (name: string): Promise<string | null> => (inApp() ? parseCreatedId(await run("pass_create_vault", { name })) : demo.createVault(name));

/** Every note and folder of a vault, in one call. */
export async function readContent(shareId: string): Promise<VaultReading> {
  if (!inApp()) return { ...demo.content(shareId), unopened: new Set() };
  const { stdout, stderr } = await ask("pass_notes", { shareId });
  return parseReading(stdout, stderr);
}

export async function createFolder(shareId: string, parentId: string | null, name: string): Promise<string | null> {
  return inApp() ? parseCreatedId(await run("pass_create_folder", { shareId, parentId, name })) : demo.createFolder(shareId, parentId, name);
}

export async function renameFolder(shareId: string, folderId: string, name: string): Promise<void> {
  if (inApp()) await run("pass_rename_folder", { shareId, folderId, name });
  else demo.renameFolder(shareId, folderId, name);
}

/** Moves a folder with everything in it into another one, or to the top of the vault. */
export async function moveFolder(shareId: string, folderId: string, parentId: string | null): Promise<void> {
  if (inApp()) await run("pass_move_folder", { shareId, folderId, parentId });
  else demo.moveFolder(shareId, folderId, parentId);
}

export async function deleteFolder(shareId: string, folderId: string): Promise<void> {
  if (inApp()) await run("pass_delete_folder", { shareId, folderId });
  else demo.deleteFolder(shareId, folderId);
}

/** Makes a note and gives its Proton id, or null when the CLI did not print it. */
export async function createNote(shareId: string, folderId: string | null, title: string, note: string): Promise<string | null> {
  return inApp() ? parseCreatedId(await run("pass_create_note", { shareId, folderId, title, note })) : demo.createNote(shareId, folderId, title, note);
}

export async function updateNote(shareId: string, itemId: string, title: string, note: string): Promise<void> {
  if (inApp()) await run("pass_update_note", { shareId, itemId, title, note });
  else demo.updateNote(shareId, itemId, title, note);
}

export async function trashNote(shareId: string, itemId: string): Promise<void> {
  if (inApp()) await run("pass_trash_note", { shareId, itemId });
  else demo.trashNote(shareId, itemId);
}

export async function moveNote(shareId: string, itemId: string, folderId: string | null): Promise<void> {
  if (inApp()) await run("pass_move_note", { shareId, itemId, folderId });
  else demo.moveNote(shareId, itemId, folderId);
}

/** Adds a field without `from`, deletes one without `to`, or puts `to` in the place of `from`. The rest of the note stays, with its files and versions. */
export async function changeField(shareId: string, itemId: string, from: ExtraField | null, to: ExtraField | null): Promise<void> {
  if (inApp()) await run("pass_change_field", { shareId, itemId, from, to }).catch(orFailure);
  else demo.changeField(shareId, itemId, from, to);
}

/** The older versions of a note, the newest first. */
export const noteHistory = async (shareId: string, itemId: string): Promise<History> => (inApp() ? parseHistory(await run("pass_note_history", { shareId, itemId })) : demo.history(shareId, itemId));

/** A note that comes from a file, with the dates it had (Unix seconds). */
export interface ImportedNote {
  title: string;
  note: string;
  folderId: string | null;
  created: number | null;
  modified: number | null;
}

/** Makes many notes with one call; the ids come in the order of the notes. */
export async function importNotes(shareId: string, notes: readonly ImportedNote[]): Promise<string[]> {
  return inApp() ? parseImported(await run("pass_import_notes", { shareId, notes }).catch(orFailure), notes.length) : demo.importNotes(shareId, notes);
}

/** Takes an attached file off a note, for good. */
export async function detachFile(shareId: string, itemId: string, attachmentId: string): Promise<void> {
  if (inApp()) await run("pass_detach", { shareId, itemId, attachmentId });
  else demo.detach(shareId, itemId, attachmentId);
}

/** One note as Proton has it now; null when it is in the trash. */
export const readNote = async (shareId: string, itemId: string): Promise<Note | null> => (inApp() ? parseNote(await run("pass_item", { shareId, itemId })) : demo.item(shareId, itemId));

export async function listAttachments(shareId: string, itemId: string): Promise<Attachment[]> {
  return inApp() ? parseAttachments(await run("pass_item", { shareId, itemId })) : demo.files(itemId);
}

/** What the host refuses comes as plain words, like the CLI's complaints. */
const orFailure = (error: unknown): never => {
  throw typeof error === "string" ? failure(error) : error;
};

/** A file the user chose or dropped on the window. */
export interface PickedFile {
  /** Its number in the host, which knows where it is. */
  id: number;
  name: string;
  size: number;
}

/** Lets the user choose a file; null when nothing was chosen. */
export const pickFile = async (): Promise<PickedFile | null> => (inApp() ? invoke<PickedFile | null>("pass_pick_file") : demo.picked);

/** Attaches a chosen file under a name of its own. */
export async function attachFile(shareId: string, itemId: string, fileId: number, name: string): Promise<void> {
  if (inApp()) await run("pass_attach", { shareId, itemId, fileId, name });
  else await demo.attach(shareId, itemId, fileId, name);
}

/** A file in a folder the user chose. */
export interface FolderFile {
  id: number;
  /** Its place in the folder, with `/` between the names. */
  place: string;
  size: number;
  created: number | null;
  modified: number | null;
}

export interface PickedFolder {
  name: string;
  files: FolderFile[];
}

/** Lets the user choose a folder and lists what is in it; null when nothing was chosen. */
export const pickFolder = async (): Promise<PickedFolder | null> => (inApp() ? invoke<PickedFolder | null>("pick_folder").catch(orFailure) : demo.folder());

/** Hands a picture from the clipboard to the host, which can then attach it like a chosen file. `closeOpened` lets go of it. */
export const keepPasted = async (bytes: Uint8Array<ArrayBuffer>): Promise<number> => (inApp() ? invoke<number>("keep_pasted", bytes).catch(orFailure) : demo.keepPasted(bytes));

/** The new folder notes are exported to, somewhere the user says; nothing of it is encrypted. */
export const exportHost = {
  /** Its number, or null when nothing was chosen. */
  open: async (name: string): Promise<number | null> => (inApp() ? invoke<number | null>("export_open", { name }).catch(orFailure) : demo.exports.open(name)),
  note: async (folder: number, names: readonly string[], text: string, modified: number | null): Promise<void> => (inApp() ? invoke<void>("export_note", { folder, names, text, modified }).catch(orFailure) : demo.exports.note(names, text)),
  file: async (folder: number, names: readonly string[], shareId: string, itemId: string, attachmentId: string): Promise<void> => (inApp() ? invoke<void>("export_file", { folder, names, shareId, itemId, attachmentId }).catch(orFailure) : undefined),
};

/** The bytes of a file the user chose or dropped, for a question or an import. */
export const readPicked = async (fileId: number): Promise<Uint8Array<ArrayBuffer>> => (inApp() ? new Uint8Array(await invoke<ArrayBuffer>("read_picked_file", { fileId })) : demo.readPicked(fileId));

/** A file another app asked the app to open, once. */
export const takeOpened = async (): Promise<PickedFile | null> => (inApp() ? invoke<PickedFile | null>("take_opened_file") : null);

/** What a widget on the phone's home screen asks for: the search, today's note, or where that one belongs. */
export interface Errand {
  kind: "search" | "daily" | "place";
  widget: number;
  /** Where the widget puts today's notes; null until it was chosen. */
  shareId: string | null;
  folderId: string | null;
}

/** What a widget asked for, once. */
export const takeErrand = async (): Promise<Errand | null> => (inApp() ? invoke<Errand | null>("take_errand") : null);

/** Gives a widget the place of today's notes, and the name it shows for it. */
export const setWidgetPlace = async (widget: number, shareId: string, folderId: string | null, name: string): Promise<void> => (inApp() ? invoke("set_widget_place", { widget, shareId, folderId, name }) : undefined);

/** Shows the keyboard of the phone for the field that has the cursor: without a tap Android does not. */
export const showKeyboard = async (): Promise<void> => (inApp() ? invoke("show_keyboard") : undefined);

/** The bytes of a chosen file, to show it. */
export const readOpened = async (fileId: number): Promise<Uint8Array<ArrayBuffer>> => (inApp() ? new Uint8Array(await invoke<ArrayBuffer>("read_opened_file", { fileId })) : demo.readPicked(fileId));

/** Asks where to save a copy of a chosen file and saves it there; false when no place was chosen. */
export const saveOpened = async (fileId: number, name: string): Promise<boolean> => inApp() && invoke<boolean>("save_opened_file", { fileId, name }).catch(orFailure);

/** A chosen file is not shown any more; Android made a copy of it, which goes now. */
export const closeOpened = async (fileId: number): Promise<void> => (inApp() ? invoke("close_opened_file", { fileId }) : undefined);

/** Files from outside held over the window or dropped on it, in the window's pixels. */
export interface FileDrag {
  over(x: number, y: number): void;
  dropped(x: number, y: number, files: PickedFile[]): void;
  left(): void;
}

export function onFiles(drag: FileDrag): void {
  if (!inApp()) return demo.onFiles(drag);
  void listen<{ x: number; y: number }>("files-over", ({ payload }) => drag.over(payload.x, payload.y));
  void listen<{ x: number; y: number; files: PickedFile[] }>("files-dropped", ({ payload }) => drag.dropped(payload.x, payload.y, payload.files));
  void listen("files-left", () => drag.left());
}

/** The bytes of an attached file, only in memory. */
export async function readFile(shareId: string, itemId: string, attachmentId: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!inApp()) return demo.read(attachmentId);
  return new Uint8Array(await invoke<ArrayBuffer>("pass_read_file", { shareId, itemId, attachmentId }).catch(orFailure));
}

/** Asks where to save an attached file and saves it there; false when no place was chosen. */
export const saveFile = async (shareId: string, itemId: string, { id, name }: Attachment): Promise<boolean> => inApp() && invoke<boolean>("pass_save_file", { shareId, itemId, attachmentId: id, name }).catch(orFailure);

/** The text on the clipboard. In the app the host reads it, because the page would have to ask for a permission. */
export const readClipboard = async (): Promise<string> => (inApp() ? invoke<string>("clipboard_read") : navigator.clipboard.readText());

/** Copies a secret: it stays out of the clipboard history and goes away after a minute. */
export const copySecret = async (text: string): Promise<void> => (inApp() ? invoke("clipboard_copy_secret", { text }) : navigator.clipboard.writeText(text));

/** Gives the bars of the phone the colours of the page. */
export const setLook = (background: string, isDark: boolean): Promise<void> => invoke("set_look", { background, isDark });

/** Puts the app in the background, as Android's back does at the first page of an app. */
export const hideApp = async (): Promise<void> => (inApp() ? invoke("hide_app") : undefined);

/** Keeps a phone from stopping the app in the background while something is being saved. When Android does not allow it, that goes at the next start. */
export const stayAwake = async (isSaving: boolean): Promise<void> => {
  if (inApp()) await invoke("stay_awake", { isSaving }).catch(() => undefined);
};

/** The pages the app can open in the browser. */
export type WebPage = "author" | "site" | "source" | "releases";

export const openPage = async (page: WebPage): Promise<void> => {
  if (inApp()) await invoke("open_page", { page });
};

/** The number of the newest version on GitHub; asked only when the user wants to know. */
export const newestVersion = async (): Promise<string> => (inApp() ? invoke<string>("newest_version") : version);

/** How the app asks who opens it: Windows Hello, the screen lock of a phone, a password of its own on Linux, or nothing that is set up. */
export type LockKind = "hello" | "device" | "password" | "none";
/** "unavailable": what was asked before is not set up any more. */
export type LockAnswer = "verified" | "refused" | "unavailable";

export const lockHost = {
  kind: async (): Promise<LockKind> => (inApp() ? invoke<LockKind>("lock_kind") : demo.lock.kind()),
  verify: async (reason: string): Promise<LockAnswer> => (inApp() ? invoke<LockAnswer>("lock_verify", { reason }) : "verified"),
  checkPassword: async (password: string): Promise<LockAnswer> => (inApp() ? invoke<LockAnswer>("lock_check_password", { password }) : password === demo.lock.password ? "verified" : "refused"),
  setPassword: async (password: string): Promise<void> => (inApp() ? invoke("lock_set_password", { password }) : void (demo.lock.password = password)),
  hidePreview: async (on: boolean): Promise<void> => (inApp() ? invoke("lock_hide_preview", { on }) : undefined),
  /** Shows the page that Android hid when the locked app was left, once it has drawn itself. */
  showPage: async (): Promise<void> => (inApp() ? invoke("lock_show_page") : undefined),
};

type Asked = Exclude<Service, "off">;

/** The language model: the host keeps the Lumo key and does the talking, the page never sees the key again. */
export const assistantHost = {
  hasKey: async (): Promise<boolean> => (inApp() ? invoke<boolean>("assistant_has_key") : demo.assistant.hasKey),
  setKey: async (key: string): Promise<void> => (inApp() ? invoke("assistant_set_key", { key }) : void (demo.assistant.hasKey = key !== "")),
  models: async (service: Asked, url: string): Promise<string> => (inApp() ? invoke<string>("assistant_models", { service, url }) : demo.assistant.models),
  ask(id: number, service: Asked, { lumoModel, localUrl, localModel }: AssistantSettings, messages: readonly ChatMessage[], onLine: (line: string) => void): Promise<void> {
    if (!inApp()) return demo.assistant.ask(messages, onLine);
    const channel = new Channel<string>();
    channel.onmessage = onLine;
    return invoke("assistant_ask", { id, service, url: localUrl, model: service === "lumo" ? lumoModel : localModel, messages, onLine: channel });
  },
  stop: async (id: number): Promise<void> => (inApp() ? invoke("assistant_stop", { id }) : undefined),
};

const accountKey = (account: string): string => account.replace(/[^\w=-]/g, "");

/** The two files of the encrypted copy: everything, and what changed since that was written. */
export interface KeptFiles {
  whole: string | null;
  changes: string | null;
}

/** The encrypted store of an account on this computer. */
export const localStore = {
  read: async (account: string): Promise<KeptFiles> => (inApp() ? invoke<KeptFiles>("store_read", { account: accountKey(account) }) : { whole: null, changes: null }),
  /** Writes everything, or only what changed since that. */
  write: async (account: string, part: keyof KeptFiles, data: string): Promise<void> => (inApp() ? invoke("store_write", { account: accountKey(account), isWhole: part === "whole", data }) : undefined),
  setAside: async (account: string): Promise<void> => (inApp() ? invoke("store_set_aside", { account: accountKey(account) }) : undefined),
  clear: async (account: string): Promise<void> => (inApp() ? invoke("store_clear", { account: accountKey(account) }) : undefined),
};
