/** Who is signed in. */
export interface Account {
  id: string;
  name: string;
}

/** A vault or folder made here that Proton does not have yet: on its way, or refused. */
export type PlaceMark = "pending" | "failed";

/** What a vault and a folder carry while they are made here. */
interface MadeHere {
  local?: PlaceMark;
  /** Why it was refused the last time, in the words of the window. */
  problem?: string;
  /** The name (and for a folder its place) that was sent to make it while its answer has not come, and the ids there were before: it may be in Proton already. */
  sent?: { name: string; known: string[]; parentId?: string | null };
  /** When this app last saved it (`moment`), so an older reading does not undo it. */
  savedAt?: number;
}

export interface Vault extends MadeHere {
  name: string;
  shareId: string;
}

/** The kinds of extra field a Proton Pass item has: plain text, hidden text, a TOTP secret, a date. */
export type FieldKind = "text" | "hidden" | "totp" | "timestamp";

export interface ExtraField {
  name: string;
  kind: FieldKind;
  value: string;
}

/** Whether a new field can have this name: two with the same one could not be told apart. */
export const isFreeName = (name: string, fields: readonly ExtraField[]): boolean => !fields.some((field) => field.name.trim().toLowerCase() === name.trim().toLowerCase());

const FIELD_KINDS: Record<string, FieldKind> = { Text: "text", Hidden: "hidden", Totp: "totp", Timestamp: "timestamp" };

/**
 * Where a note stands compared to Proton: "draft" was just opened and has nothing in it to save, "dirty" waits to be
 * saved, "pending" is on its way, "failed" was refused. Without one it is saved.
 */
export type LocalMark = "draft" | "dirty" | "pending" | "failed";

export type NoteVersion = Pick<Note, "title" | "text">;

export interface Note {
  /** The app's own name of the note; it stays the same when a new note gets its Proton id. */
  id: string;
  /** Proton's id, or null until Proton has the note. */
  itemId: string | null;
  shareId: string;
  /** The folder the note is in, or null at the top of the vault. */
  folderId: string | null;
  title: string;
  text: string;
  fields: ExtraField[];
  hasFiles: boolean;
  local?: LocalMark;
  /** Why it was refused the last time, in the words of the window. */
  problem?: string;
  /** What was sent to make the note while its answer has not come, and the ids there were before: it may be in Proton already. */
  sent?: { title: string; text: string; known: string[] };
  /** While it is not saved: the versions of the note Proton can have that are known here. Any other one was written somewhere else. */
  known?: NoteVersion[];
  /** When this app last saved the note (`moment`), so an older reading does not undo it. */
  savedAt?: number;
  /** The note was put in another folder here and Proton does not know it yet. */
  moving?: boolean;
  /** When Proton last took such a move (`moment`). */
  movedAt?: number;
  created: string;
  modified: string;
}

export interface Folder extends MadeHere {
  id: string;
  name: string;
  /** The folder it is in, or null at the top of the vault. */
  parentId: string | null;
}

export interface VaultContent {
  notes: Note[];
  folders: Folder[];
}

/** A vault as the CLI just gave it. */
export interface VaultReading {
  notes: Note[];
  /** Null when the CLI could not list them: then the ones known here stay. */
  folders: Folder[] | null;
  /** The ids of the notes and folders the CLI left out because it could not open them. They are still in Proton. */
  unopened: ReadonlySet<string>;
}

export interface Attachment {
  id: string;
  name: string;
  mime: string;
  size: number;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** A list the CLI always gives, also when it is empty: without it nothing is known, which is not the same as nothing being there. */
function listIn(data: unknown, key: string): unknown[] {
  if (!isObject(data) || !Array.isArray(data[key])) throw new Error("unexpected answer");
  return data[key];
}

const UNOPENED = /(?:for item|opening folder|opening share) ([\w-]{8,}={0,2}):|dangling folder \[folder_id=([\w-]{8,}={0,2})\]/g;

/** The ids of what the CLI left out of a list. It only complains about them on the side and still counts the call as a success. */
export const unopenedIn = (complaints: string): ReadonlySet<string> => new Set([...complaints.matchAll(UNOPENED)].map(([, id, dangling]) => id ?? dangling!));

const LOOKS_LIKE_ANOTHER = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** A file's name without the marks that turn the direction of the text: with one of them a program can look like a picture. */
const fileName = (value: unknown): string => text(value).replace(LOOKS_LIKE_ANOTHER, "");

/** The order of names, as the language of the system has it. */
export const names = new Intl.Collator(undefined, { numeric: true });

/** The order of vaults and folders. */
export const byName = (a: { name: string }, b: { name: string }): number => names.compare(a.name, b.name);

export function parseAccount(json: string): Account {
  const data: unknown = JSON.parse(json);
  const info = isObject(data) ? data : {};
  const name = text(info.username) || text(info.personal_access_token_name) || "Proton Pass";
  // (every sign-in with a token gives the same id)
  return { id: info.id === "N/A" ? `token-${name}` : text(info.id), name };
}

export function parseVaults(json: string): Vault[] {
  const list = listIn(JSON.parse(json), "vaults");
  const vaults: Vault[] = [];
  for (const item of list) {
    if (!isObject(item)) continue;
    const shareId = text(item.share_id);
    if (shareId) vaults.push({ name: text(item.name) || shareId, shareId });
  }
  return vaults.sort(byName);
}

/** The files attached to one item, from `pass-cli item view --output json`. */
export function parseAttachments(json: string): Attachment[] {
  const data: unknown = JSON.parse(json);
  const list = isObject(data) && Array.isArray(data.attachments) ? data.attachments : [];
  const files: Attachment[] = [];
  for (const entry of list) {
    if (!isObject(entry)) continue;
    const content = isObject(entry.content) ? entry.content : {};
    const id = text(entry.id);
    if (id) files.push({ id, name: fileName(content.name) || id, mime: text(content.mime_type), size: typeof entry.size === "number" ? entry.size : 0 });
  }
  return files;
}

/** The note in the CLI's answer about one item; null when it is in the trash. */
export function parseNote(json: string): Note | null {
  const data: unknown = JSON.parse(json);
  if (!isObject(data) || !isObject(data.item)) throw new Error("unexpected answer");
  return notesOf([data.item])[0] ?? null;
}

/** The answer of `item list`, with what the CLI complained about beside it. */
export function parseReading(json: string, complaints: string): VaultReading {
  const data: unknown = JSON.parse(json);
  return { notes: notesOf(listIn(data, "items")), folders: isObject(data) && Array.isArray(data.folders) ? foldersOf(data.folders) : null, unopened: unopenedIn(complaints) };
}

function notesOf(list: readonly unknown[]): Note[] {
  const notes: Note[] = [];
  for (const item of list) {
    if (!isObject(item) || !isObject(item.content)) continue;
    if (text(item.state).toLowerCase() === "trashed") continue;
    const fields: ExtraField[] = [];
    if (Array.isArray(item.content.extra_fields)) {
      for (const field of item.content.extra_fields) {
        if (!isObject(field) || !isObject(field.content)) continue;
        for (const [key, raw] of Object.entries(field.content)) {
          const kind = FIELD_KINDS[key];
          const value = typeof raw === "string" ? raw : typeof raw === "number" ? String(raw) : "";
          if (kind && value) fields.push({ name: text(field.name), kind, value });
        }
      }
    }
    notes.push({
      id: text(item.id),
      itemId: text(item.id),
      shareId: text(item.share_id),
      folderId: text(item.folder_id) || null,
      title: text(item.content.title),
      text: text(item.content.note).replace(/\r\n?/g, "\n"),
      fields,
      hasFiles: Array.isArray(item.flags) && item.flags.includes("ItemHasFiles"),
      created: text(item.create_time),
      modified: text(item.modify_time),
    });
  }
  return notes.sort((a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : 0));
}

function foldersOf(list: readonly unknown[]): Folder[] {
  const folders: Folder[] = [];
  for (const entry of list) {
    if (!isObject(entry)) continue;
    const id = text(entry.folder_id);
    if (id) folders.push({ id, name: text(entry.folder_name) || id, parentId: text(entry.parent_id) || null });
  }
  return folders.sort(byName);
}

/** One older version of a note. */
export interface PastVersion extends NoteVersion {
  revision: number;
  /** When it was saved, in Unix seconds. */
  time: number;
}

export interface History {
  versions: PastVersion[];
  /** How many versions the CLI could not open. */
  unopened: number;
}

export function parseHistory(json: string): History {
  const data: unknown = JSON.parse(json);
  const versions = listIn(data, "versions").flatMap((entry) =>
    isObject(entry) && typeof entry.revision === "number" && typeof entry.time === "number" ? [{ revision: entry.revision, time: entry.time, title: text(entry.title), text: text(entry.note).replace(/\r\n?/g, "\n") }] : [],
  );
  return { versions, unopened: isObject(data) && typeof data.unopened === "number" ? data.unopened : 0 };
}

/** The ids of notes made at once; anything but one for each of them is an error. */
export function parseImported(json: string, count: number): string[] {
  const ids = listIn(JSON.parse(json), "ids").map(text);
  if (ids.length !== count || !ids.every(Boolean)) throw new Error("unexpected answer");
  return ids;
}

/** The id `item create` prints, or null when the output is something else. */
export function parseCreatedId(stdout: string): string | null {
  const id = stdout.trim();
  return /^[A-Za-z0-9_-]{20,200}={0,2}$/.test(id) ? id : null;
}
