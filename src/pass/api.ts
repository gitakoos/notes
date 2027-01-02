import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { version } from "../../package.json";
import { rest, TOO_MANY } from "../refusals";
import type { WidgetView } from "./widget";
import type { AssistantSettings, Service } from "../settings";
import type { ChatMessage } from "../assistant/question";
import type { Tool } from "../assistant/tools";
import { demo } from "./demo";
import { newFixedFields, parseAccount, parseAttachments, parseCreatedId, parseHistory, parseImported, parseNote, parseOutcomes, parseReading, parseVaults, unopenedIn, type Account, type Attachment, type ExtraField, type History, type ItemKind, type Note, type Vault, type VaultChange, type VaultReading } from "./model";
import { parseLink, parseShared, type Person, type Role, type SecureLink, type Shared } from "./sharing";

interface CliResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

/** Proton cannot be reached: nothing is wrong with what was asked, it can go again later. */
export class OfflineError extends Error {}

/** Proton refused what was asked; `said` is its reason, in its own words. */
export class RefusedError extends Error {
  constructor(line: string, cause: string, readonly said: string) {
    super(line, { cause });
  }
}

/** Nobody is signed in to the CLI. */
export class SignedOutError extends Error {}

const OFFLINE = /error sending request|failed to connect|dns|timed? ?out|connection (?:closed|refused|reset)|network/i;
const SIGNED_OUT = /requires an authenticated client|session has been invalidated|local encryption key not found/i;
/** A path the CLI names can have any word in it. */
const FILE_PATH = /(?<=Cannot open file ).*/g;
const ANSI = /\u001b\[[0-9;]*m/g;

/** A line of the CLI's log, which stands among its complaints. */
const LOG_LINE = /^(?:\S*\d:\d\S*\s+)?(?:ERROR|WARN|INFO|DEBUG|TRACE)\s/;

const SAID = /^.*\bWARN\b.*?Proton says: (.+)$/gm;

const linesOf = (words: string): string[] =>
  words
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !LOG_LINE.test(line));

/** The CLI's complaint as an error with one line for the screen (it prints no note texts there); its `cause` has all of it. */
export function failure(stderr: string): Error {
  const plain = stderr.replace(ANSI, "");
  const lines = linesOf(plain);
  const words = lines.join("\n");
  const line = lines.find((l) => l.startsWith("Error:"))?.slice("Error:".length).trim() ?? lines[0] ?? "pass-cli failed";
  if (SIGNED_OUT.test(words)) return new SignedOutError(line);
  if (OFFLINE.test(words.replace(FILE_PATH, ""))) return new OfflineError(line);
  const said = [...plain.matchAll(SAID)].at(-1)?.[1]?.trim();
  return said ? new RefusedError(line, words, said) : new Error(line, { cause: words });
}

/** The complaint as an error. After "too many requests" nothing goes to Proton by itself for a while, whatever it was asked for. */
function refusal(stderr: string): Error {
  const error = failure(stderr);
  if (TOO_MANY.test(String(error.cause))) rest();
  return error;
}

const inApp = (): boolean => "__TAURI_INTERNALS__" in window;

async function ask(command: string, args: Record<string, unknown> = {}): Promise<CliResult> {
  const result = await invoke<CliResult>(command, args);
  if (!result.ok) throw refusal(result.stderr);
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
  const reason = linesOf(complaint.replace(ANSI, "")).at(-1)?.replace(/^\s*(?:\d+:|Error:)\s*/, "");
  return new Error(reason || error.message, { cause: error.cause });
}

/** Gives the sign-in the extra password it asked for. */
export const giveExtraPassword = async (password: string): Promise<void> => (inApp() ? invoke("pass_login_extra_password", { password }) : undefined);

/** The web sign-in; false when it was given up. `askExtra` is called when it wants the extra password of Proton Pass, again after a wrong one. */
export async function signIn(askExtra: () => void): Promise<boolean> {
  if (!inApp()) return true;
  const onExtraPassword = new Channel<null>();
  onExtraPassword.onmessage = askExtra;
  return invoke<boolean>("pass_login", { onExtraPassword }).catch((error: unknown) => {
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

/** Gives a vault another name, icon or colour; what is not given stays. */
export async function changeVault(shareId: string, change: VaultChange): Promise<void> {
  if (inApp()) await run("pass_change_vault", { shareId, ...change });
  else demo.changeVault(shareId, change);
}

/** Every note and folder of a vault and the items of these kinds, in one call. */
export async function readContent(shareId: string, kinds: readonly ItemKind[]): Promise<VaultReading> {
  if (!inApp()) return { ...demo.content(shareId, kinds), unopened: new Set() };
  const { stdout, stderr } = await ask("pass_notes", { shareId, kinds });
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

/** Makes an item of another kind than a note, with the fields it starts with, and gives its Proton id. */
export async function createItem(shareId: string, folderId: string | null, kind: ItemKind, title: string, note: string, fields: readonly ExtraField[]): Promise<string> {
  if (!inApp()) return demo.createNote(shareId, folderId, title, note, { kind, fields: [...newFixedFields(kind), ...fields] });
  return parseImported(await run("pass_create_item", { shareId, folderId, kind, title, note, fields }).catch(orFailure), 1)[0]!;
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

/** Who can open an item, who is invited, and the links to it. */
export const readShared = async (shareId: string, itemId: string): Promise<Shared> => (inApp() ? parseShared(await run("pass_shared", { shareId, itemId })) : demo.shared(itemId));

/** Makes a link that opens an item for `expiresIn` seconds, `maxReads` times or without a limit. */
export const createLink = async (shareId: string, itemId: string, expiresIn: number, maxReads: number | null): Promise<SecureLink> =>
  inApp() ? parseLink(await run("pass_link", { shareId, itemId, expiresIn, maxReads }).catch(orFailure)) : demo.createLink(itemId, expiresIn, maxReads);

export async function deleteLink(shareId: string, itemId: string, linkId: string): Promise<void> {
  if (inApp()) await run("pass_unlink", { shareId, itemId, linkId });
  else demo.deleteLink(itemId, linkId);
}

/** Shares an item with somebody through Proton, who gets an invitation. */
export async function invite(shareId: string, itemId: string, email: string, role: Role): Promise<void> {
  if (inApp()) await run("pass_invite", { shareId, itemId, email, role }).catch(orFailure);
  else demo.invite(itemId, email, role);
}

/** Takes an item away from somebody, or the invitation back. */
export async function removePerson(shareId: string, itemId: string, { id, state }: Person): Promise<void> {
  if (!inApp()) demo.removePerson(itemId, id);
  else if (state === "member") await run("pass_expel", { shareId, memberShareId: id });
  else await run("pass_uninvite", { shareId, itemId, inviteId: id, isNew: state === "new" });
}

/** Opens the phone's list of apps that take a text. */
export const sendText = async (text: string): Promise<void> => (inApp() ? invoke("share_text", { text }) : undefined);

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

/** A note that may be in the trash. */
export const readTrashed = async (shareId: string, itemId: string): Promise<Note | null> => (inApp() ? parseNote(await run("pass_item", { shareId, itemId }), true) : null);

export async function listAttachments(shareId: string, itemId: string): Promise<Attachment[]> {
  return inApp() ? parseAttachments(await run("pass_item", { shareId, itemId })) : demo.files(itemId);
}

/** One note with its attached files, in one call; no note when it is in the trash. */
export async function readItem(shareId: string, itemId: string): Promise<{ note: Note | null; files: Attachment[] }> {
  if (!inApp()) return { note: demo.item(shareId, itemId), files: demo.files(itemId) };
  const answer = await run("pass_item", { shareId, itemId });
  return { note: parseNote(answer), files: parseAttachments(answer) };
}

/** What the host refuses comes as plain words, like the CLI's complaints. */
const orFailure = (error: unknown): never => {
  throw typeof error === "string" ? refusal(error) : error;
};

/** A file the user chose or dropped on the window. */
export interface PickedFile {
  /** Its number in the host, which knows where it is. */
  id: number;
  name: string;
  size: number;
}

/** Lets the user choose files, or only one; none when nothing was chosen. */
export const pickFiles = async (many = true): Promise<PickedFile[]> => (inApp() ? invoke<PickedFile[]>("pass_pick_files", { many }) : demo.picked.slice(0, many ? undefined : 1));

/** A chosen file, the note it goes to, and its name there. */
export interface FileToSend {
  itemId: string;
  fileId: number;
  name: string;
}

/** How a file went: attached, why not, or null when something before it failed. */
export type FileOutcome = true | Error | null;

const outcomesOf = (answer: string, count: number): FileOutcome[] => parseOutcomes(answer, count).map((outcome) => (typeof outcome === "string" ? refusal(outcome) : outcome));

/** Attaches chosen files to notes of a vault with one call, which ends at the first failure. */
export async function attachFiles(shareId: string, files: readonly FileToSend[]): Promise<FileOutcome[]> {
  if (!inApp()) {
    for (const { itemId, fileId, name } of files) await demo.attach(shareId, itemId, fileId, name);
    return files.map(() => true);
  }
  return outcomesOf(await run("pass_attach_files", { shareId, files }), files.length);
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
export const readPicked = async (fileId: number): Promise<Uint8Array<ArrayBuffer>> => (inApp() ? readBytes("read_picked_file", { fileId }) : demo.readPicked(fileId));

/** A file another app asked the app to open, once. */
export const takeOpened = async (): Promise<PickedFile | null> => (inApp() ? invoke<PickedFile | null>("take_opened_file") : null);

/** What a widget on the phone's home screen asks for: the search, today's note or where that one belongs, which note or vault to show, or to open one or write a new note there. */
export interface Errand {
  kind: "search" | "daily" | "place" | "choose-note" | "choose-vault" | "note" | "vault" | "new";
  widget: number;
  /** Where the widget puts today's notes, or what it shows; null until it was chosen. */
  shareId: string | null;
  folderId: string | null;
  noteId: string | null;
}

/** What a widget asked for, once. */
export const takeErrand = async (): Promise<Errand | null> => (inApp() ? invoke<Errand | null>("take_errand") : null);

/** Gives a widget the place of today's notes, and the name it shows for it. */
export const setWidgetPlace = async (widget: number, shareId: string, folderId: string | null, name: string): Promise<void> => (inApp() ? invoke("set_widget_place", { widget, shareId, folderId, name }) : undefined);

/** A widget on the home screen that shows a note or a vault; without ids until one was chosen. */
export interface PlacedWidget {
  widget: number;
  kind: "note" | "vault";
  shareId: string | null;
  noteId: string | null;
  /** It says that a tick was lost, until it is told again what to show. */
  isStale: boolean;
}

/** A task ticked on a widget; `isSaved` once Proton has it. */
export interface WidgetTick {
  number: number;
  shareId: string;
  isSaved: boolean;
}

const NO_WIDGETS = { widgets: [], ticks: [] };

/** The widgets with something of the notes, and the ticks made on them that the page has not taken over. */
export const contentWidgets = async (): Promise<{ widgets: PlacedWidget[]; ticks: WidgetTick[] }> => ((inApp() ? await invoke<{ widgets: PlacedWidget[]; ticks: WidgetTick[] } | null>("content_widgets") : null) ?? NO_WIDGETS);

/** What widgets show from now on. The notes were read after the ticks up to `seen`, so those are in it. */
export const showWidgets = async (views: readonly ({ widget: number } & WidgetView)[], seen: number): Promise<void> => (inApp() ? invoke("show_widgets", { views: JSON.stringify(views), seen }) : undefined);

/** Asks the home screen for a new widget; false when it cannot be asked. */
export const pinWidget = async (view: WidgetView): Promise<boolean> => inApp() && invoke<boolean>("pin_widget", { view: JSON.stringify(view) });

/** Shows the keyboard of the phone for the field that has the cursor: without a tap Android does not. */
export const showKeyboard = async (): Promise<void> => (inApp() ? invoke("show_keyboard") : undefined);

/** A reminder as the system keeps it: what its notification says, and when it comes. */
export interface SystemReminder {
  id: string;
  noteId: string;
  /** On the clock of the device, which can move to another zone, and as it is now. */
  at: string;
  ms: number;
  title: string;
  text: string;
}

/** What can be done with a notification, in the language of the app. */
export interface ReminderLabels {
  open: string;
  later: string;
  soon: string;
  hour: string;
}

/** Gives the system the reminders that come next, in the place of the ones it has. */
export const setReminders = async (reminders: readonly SystemReminder[], labels: ReminderLabels): Promise<void> => (inApp() ? invoke("reminders_set", { reminders, labels }) : undefined);

/** Whether the system shows notifications of the app; a phone asks the user first. */
export const mayNotify = async (): Promise<boolean> => !inApp() || invoke<boolean>("reminders_allowed");

/** The note of a notification that was clicked, once. */
export const takeReminder = async (): Promise<string | null> => (inApp() ? invoke<string | null>("take_reminder") : null);

/** Only on Windows: hides the window in the tray, and lets its page sleep there. */
export const trayHost = {
  hide: (labels: { open: string; newNote: string; quit: string }): Promise<void> => invoke("tray_hide", { labels }),
  sleep: (): Promise<void> => invoke("tray_sleep"),
};

/** Tells when the window comes back from the tray, and whether a new note was asked for there. */
export const onTrayOpened = (opened: (wantsNote: boolean) => void): void => void (inApp() && listen<boolean>("tray-opened", ({ payload }) => opened(payload)));

/** Tells when a notification was clicked while the app runs. */
export function onReminder(clicked: () => void): void {
  if (inApp()) void listen("reminder-opened", clicked);
  // (on a phone it comes from `PhonePlugin.kt`)
  window.addEventListener("reminder-opened", clicked);
}

/** The bytes of a chosen file, to show it. */
export const readOpened = async (fileId: number): Promise<Uint8Array<ArrayBuffer>> => (inApp() ? readBytes("read_opened_file", { fileId }) : demo.readPicked(fileId));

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

/** The bytes a command of the host hands over; they can come after its answer. */
const readBytes = (command: string, args: Record<string, unknown>): Promise<Uint8Array<ArrayBuffer>> =>
  new Promise((resolve, reject) => {
    const bytes = new Channel<ArrayBuffer>((all) => resolve(new Uint8Array(all)));
    invoke(command, { ...args, bytes }).catch(reject);
  });

/** The files of a note the window wants: by their ids, or by the names its text has. */
export interface WantedFiles {
  ids: readonly string[];
  names?: readonly string[];
}

/** What comes of them, each as soon as it is there. */
export interface FileReader {
  /** The list of all files of the note, and the ids of the ones that follow. It comes when a name was asked for, or no id. */
  listed?(files: Attachment[], coming: string[]): void;
  /** The bytes of a file, or why it could not be read. */
  read(id: string, bytes: Uint8Array<ArrayBuffer> | Error): void;
}

/** Reads files of a note with one call; one that was read before comes from its encrypted copy on this device. */
export async function readFiles(account: string, shareId: string, itemId: string, { ids, names = [] }: WantedFiles, reader: FileReader): Promise<void> {
  const withList = names.length > 0 || !ids.length;
  if (!inApp()) return demo.readFiles(itemId, ids, names, withList, reader);
  const files = new Channel<ArrayBuffer | { id?: string; error?: string; attachments?: unknown; coming?: string[] }>();
  await new Promise<void>((resolve, reject) => {
    let id = "";
    files.onmessage = (told) => {
      if (told instanceof ArrayBuffer) return reader.read(id, new Uint8Array(told));
      if (told.attachments) return void (withList && reader.listed?.(parseAttachments(JSON.stringify(told)), told.coming ?? []));
      if (told.id === undefined) return resolve();
      id = told.id;
      if (told.error !== undefined) reader.read(id, refusal(told.error));
    };
    invoke("pass_read_files", { account: accountKey(account), shareId, itemId, ids, names, withList, files }).catch(reject);
  }).catch(orFailure);
}

/** Asks where to save an attached file and saves it there; false when no place was chosen. */
export const saveFile = async (account: string, shareId: string, itemId: string, { id, name }: Attachment): Promise<boolean> => inApp() && invoke<boolean>("pass_save_file", { account: accountKey(account), shareId, itemId, attachmentId: id, name }).catch(orFailure);

/** The text on the clipboard. In the app the host reads it, because the page would have to ask for a permission. */
export const readClipboard = async (): Promise<string> => (inApp() ? invoke<string>("clipboard_read") : navigator.clipboard.readText());

/** Copies a secret: it stays out of the clipboard history and goes away after a minute. */
export const copySecret = async (text: string): Promise<void> => (inApp() ? invoke("clipboard_copy_secret", { text }) : navigator.clipboard.writeText(text));

/** Gives the bars of the phone the colours of the page. */
export const setLook = (background: string, isDark: boolean): Promise<void> => invoke("set_look", { background, isDark });

/** Puts the app in the background, as Android's back does at the first page of an app. */
export const hideApp = async (): Promise<void> => (inApp() ? invoke("hide_app") : undefined);

/** Keeps a phone from stopping the app in the background while something is being saved. When Android does not allow it, that goes at the next start. With `isSaved` a notification tells how it ended. */
export const stayAwake = async (isSaving: boolean, isSaved?: boolean): Promise<void> => {
  if (inApp()) await invoke("stay_awake", { isSaving, isSaved }).catch(() => undefined);
};

/** The pages the app can open in the browser. */
export type WebPage = "author" | "site" | "source" | "releases";

export const openPage = async (page: WebPage): Promise<void> => {
  if (inApp()) await invoke("open_page", { page });
};

/** Opens the page of a link in a note in the browser. */
export const openLink = async (address: string): Promise<void> => {
  if (inApp()) await invoke("open_link", { address });
  else window.open(address, "_blank", "noopener,noreferrer");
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

export type LogFields = Readonly<Record<string, string | number | boolean>>;

/** The log of the host: it lets in only numbers and words that look like a code. */
export const logHost = {
  note(area: string, event: string, fields: LogFields): void {
    if (inApp()) void invoke("log_note", { area, event, fields, offset: -new Date().getTimezoneOffset() }).catch(() => undefined);
  },
  text: async (header: readonly string[]): Promise<string> => (inApp() ? invoke<string>("log_text", { header }) : demo.log(header)),
  /** Asks for a place and saves it there; false when none was chosen. */
  save: async (header: readonly string[], name: string): Promise<boolean> => inApp() && invoke<boolean>("log_save", { header, name }).catch(orFailure),
  clear: async (): Promise<void> => (inApp() ? invoke("log_clear") : undefined),
};

/** Something in the folder of the app. */
export interface StoragePlace {
  what: "notes" | "session" | "lumoKey" | "log" | "window";
  name: string;
  bytes: number;
}

/** The folder with everything the app keeps on this device. */
export interface Storage {
  folder: string;
  places: StoragePlace[];
}

export const storageHost = {
  read: async (): Promise<Storage> => (inApp() ? invoke<Storage>("storage_places") : demo.storage),
  /** Shows the folder of the app in Windows' file manager. */
  open: async (): Promise<void> => (inApp() ? invoke("storage_open") : undefined),
};

type Asked = Exclude<Service, "off">;

/** The language model: the host keeps the Lumo key and does the talking, the page never sees the key again. */
export const assistantHost = {
  hasKey: async (): Promise<boolean> => (inApp() ? invoke<boolean>("assistant_has_key") : demo.assistant.hasKey),
  setKey: async (key: string): Promise<void> => (inApp() ? invoke("assistant_set_key", { key }) : void (demo.assistant.hasKey = key !== "")),
  models: async (service: Asked, url: string): Promise<string> => (inApp() ? invoke<string>("assistant_models", { service, url }) : demo.assistant.models),
  ask(id: number, service: Asked, { lumoModel, localUrl, localModel }: AssistantSettings, messages: readonly ChatMessage[], tools: readonly Tool[], onLine: (line: string) => void): Promise<void> {
    if (!inApp()) return demo.assistant.ask(messages, tools, onLine);
    const channel = new Channel<string>();
    channel.onmessage = onLine;
    return invoke("assistant_ask", { id, service, url: localUrl, model: service === "lumo" ? lumoModel : localModel, messages, tools, onLine: channel });
  },
  stop: async (id: number): Promise<void> => (inApp() ? invoke("assistant_stop", { id }) : undefined),
};

const accountKey = (account: string): string => account.replace(/[^\w=-]/g, "");

/** The files that wait on this device, encrypted, until Proton has them. */
export const waitingStore = {
  /** Keeps a copy of a chosen or pasted file under an id. */
  keep: async (account: string, id: string, fileId: number): Promise<void> => (inApp() ? invoke<void>("waiting_keep", { account: accountKey(account), id, fileId }).catch(orFailure) : demo.waiting.keep(id, fileId)),
  read: async (account: string, id: string): Promise<Uint8Array<ArrayBuffer>> => (inApp() ? readBytes("waiting_read", { account: accountKey(account), id }).catch(orFailure) : demo.waiting.read(id)),
  async attach(account: string, id: string, shareId: string, itemId: string, name: string): Promise<void> {
    if (inApp()) await run("waiting_attach", { account: accountKey(account), id, shareId, itemId, name }).catch(orFailure);
    else await demo.attach(shareId, itemId, demo.waiting.picked(id), name);
  },
  /** Attaches several with one call, which ends at the first failure. */
  async attachFiles(account: string, shareId: string, itemId: string, files: readonly { id: string; name: string }[]): Promise<FileOutcome[]> {
    if (inApp()) return outcomesOf(await run("waiting_attach_files", { account: accountKey(account), shareId, itemId, files: files.map(({ id, name }) => ({ id, name })) }).catch(orFailure), files.length);
    for (const { id, name } of files) await demo.attach(shareId, itemId, demo.waiting.picked(id), name);
    return files.map(() => true);
  },
  drop: async (account: string, id: string): Promise<void> => (inApp() ? invoke("waiting_drop", { account: accountKey(account), id }) : undefined),
  /** Proton has the file under this id: its copy stays as one of a file that was read. */
  settle: async (account: string, id: string, attachmentId: string): Promise<void> => (inApp() ? invoke("waiting_settle", { account: accountKey(account), id, attachmentId }) : undefined),
  /** Deletes all but these. */
  keepOnly: async (account: string, ids: readonly string[]): Promise<void> => (inApp() ? invoke("waiting_keep_only", { account: accountKey(account), ids }) : undefined),
};

/** The encrypted copies of the files that were read from Proton. */
export const seenStore = {
  drop: async (account: string, id: string): Promise<void> => (inApp() ? invoke("seen_drop", { account: accountKey(account), id }) : undefined),
  /** Deletes all but these. */
  keepOnly: async (account: string, ids: readonly string[]): Promise<void> => (inApp() ? invoke("seen_keep_only", { account: accountKey(account), ids }) : undefined),
};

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
