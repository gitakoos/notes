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
  /** The numbers of the icon and the colour chosen in Proton Pass, from 1. */
  icon?: number;
  color?: number;
  /** What somebody else who shares the vault lets this account do: only look, or change things but not share them. Without it everything can be done. */
  access?: "view" | "edit";
}

/** What can be changed of a vault. */
export type VaultChange = Partial<Pick<Vault, "name" | "icon" | "color">>;

/** The kinds of extra field a Proton Pass item has: plain text, hidden text, a TOTP secret, a date. */
export type FieldKind = "text" | "hidden" | "totp" | "timestamp";

/** The fixed fields of an SSH key and a Wi-Fi network. The security of a network is only shown. */
export const FIXED_PLACES = ["ssid", "password", "security", "public-key", "private-key"] as const;
export type FixedPlace = (typeof FIXED_PLACES)[number];

export interface ExtraField {
  name: string;
  kind: FieldKind;
  /** For a date the seconds since 1970, at midnight in UTC. */
  value: string;
  /** Proton has the field without a value. */
  isEmpty?: true;
  /** Where it stands when it is not among the extra fields: a fixed field, or `s0` for the first section. */
  place?: string;
  /** The name of its section. */
  section?: string;
}

export const isFixed = ({ place }: ExtraField): boolean => FIXED_PLACES.includes(place as FixedPlace);

/** What is longer than this, or has lines, is read as a text and not as a value. */
const VALUE_CHARS = 80;

/** Whether a field is a section of its note, with a title and a text: every text of a note, of other items only a long one. */
export const isSection = (field: ExtraField, { kind }: Pick<Note, "kind">): boolean => field.kind === "text" && !isFixed(field) && (!kind || field.value.length > VALUE_CHARS || field.value.trim().includes("\n"));

/** Whether a new field can have this name: two with the same one could not be told apart. */
export const isFreeName = (name: string, fields: readonly ExtraField[]): boolean => !fields.some((field) => field.name.trim().toLowerCase() === name.trim().toLowerCase());

/** This name, with a number after it when it is used already. */
export function freeName(name: string, fields: readonly ExtraField[]): string {
  let free = name;
  for (let number = 2; !isFreeName(free, fields); number++) free = `${name} ${number}`;
  return free;
}

/** What a date is without a value. */
const NO_DATE = "0";

/** A field with nothing in it, as Proton has the ones that were not filled in. */
export const emptied = (field: ExtraField): ExtraField => ({ ...field, value: field.kind === "timestamp" ? NO_DATE : "", isEmpty: true });

/** The items of Proton Pass that are much like a note and can be shown beside them. API credentials, servers and databases are custom items. */
export const ITEM_KINDS = ["custom", "ssh-key", "wifi"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

const KIND_NAMES: Record<string, ItemKind> = { Custom: "custom", SshKey: "ssh-key", Wifi: "wifi" };

const FIELD_KINDS: Record<string, FieldKind> = { Text: "text", Hidden: "hidden", Totp: "totp", Timestamp: "timestamp" };

/**
 * Where a note stands compared to Proton: "draft" was just opened and has nothing in it to save, "dirty" waits to be
 * saved, "pending" is on its way, "failed" was refused. Without one it is saved.
 */
export type LocalMark = "draft" | "dirty" | "pending" | "failed";

interface Waiting {
  id: string;
  /** On its way, or refused; without one it waits. */
  mark?: "pending" | "failed";
  /** Why it was refused the last time, in the words of the window. */
  problem?: string;
  /** It was sent once: Proton may have it already, though the answer was lost. */
  tried?: boolean;
}

/** A field that is new without `from` and deleted without `to`. */
export type FieldChange = Waiting & {
  kind: "field";
  from: ExtraField | null;
  to: ExtraField | null;
  /** What was sent before it was changed again, when the answer to that was lost: Proton has it instead of `from`, or not. */
  sent?: ExtraField;
  /** One step of a restored version: that is told as a whole, not field by field. */
  isQuiet?: true;
};

/** A change of what a note has besides its title and text. It shows at once and waits for Proton, over a restart too; an attached file waits under its id, encrypted. */
export type NoteChange = (FieldChange | (Waiting & { kind: "attach"; name: string; size: number }) | (Waiting & { kind: "detach"; file: Attachment })) & {
  /** The ids of the files there were when a file was sent. */
  known?: string[];
};

export type NoteVersion = Pick<Note, "title" | "text">;

export interface Note {
  /** The app's own name of the note; it stays the same when a new note gets its Proton id. */
  id: string;
  /** Proton's id, or null until Proton has the note. */
  itemId: string | null;
  /** What it is when it is not a note. */
  kind?: ItemKind;
  shareId: string;
  /** The folder the note is in, or null at the top of the vault. */
  folderId: string | null;
  title: string;
  text: string;
  /** The fields and files as Proton has them; `waiting` is what changed here since. */
  fields: ExtraField[];
  hasFiles: boolean;
  waiting?: NoteChange[];
  /** When Proton last took such a change (`moment`), so an older reading does not undo it. */
  partsAt?: number;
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

const isChoice = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;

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
    if (shareId) vaults.push({ name: text(item.name) || shareId, shareId, ...(isChoice(item.icon) && { icon: item.icon }), ...(isChoice(item.color) && { color: item.color }), ...((item.access === "view" || item.access === "edit") && { access: item.access }) });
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

/** The note in the CLI's answer about one item; null when it is in the trash and not wanted from there. */
export function parseNote(json: string, evenTrashed = false): Note | null {
  const data: unknown = JSON.parse(json);
  if (!isObject(data) || !isObject(data.item)) throw new Error("unexpected answer");
  return notesOf([data.item], evenTrashed)[0] ?? null;
}

/** The answer of `item list`, with what the CLI complained about beside it. */
export function parseReading(json: string, complaints: string): VaultReading {
  const data: unknown = JSON.parse(json);
  return { notes: notesOf(listIn(data, "items")), folders: isObject(data) && Array.isArray(data.folders) ? foldersOf(data.folders) : null, unopened: unopenedIn(complaints) };
}

function fieldsIn(list: unknown, where: Pick<ExtraField, "place" | "section"> = {}): ExtraField[] {
  return (Array.isArray(list) ? list : []).flatMap((field: unknown) => {
    if (!isObject(field) || !isObject(field.content)) return [];
    return Object.entries(field.content).flatMap(([key, raw]) => {
      const kind = FIELD_KINDS[key];
      if (!kind) return [];
      const read: ExtraField = { name: text(field.name), kind, value: typeof raw === "number" ? String(raw) : text(raw), ...where };
      return read.value === emptied(read).value ? emptied(read) : read;
    });
  });
}

const fixedField = (place: FixedPlace, kind: FieldKind, value: unknown): ExtraField => {
  const field: ExtraField = { name: place, kind, value: text(value), place };
  return field.value ? field : emptied(field);
};

const WITHOUT_SECURITY = "UnspecifiedWifiSecurity";

/** What an item that is not a note has of its own: its fixed fields and its sections. */
function ownFields(content: unknown): [ItemKind | undefined, ExtraField[]] {
  const [name, own] = isObject(content) ? (Object.entries(content)[0] ?? []) : [];
  const kind = KIND_NAMES[name ?? ""];
  if (!kind || !isObject(own)) return [kind, []];
  const fixed = {
    custom: [],
    "ssh-key": [fixedField("public-key", "text", own.public_key), fixedField("private-key", "hidden", own.private_key)],
    wifi: [fixedField("ssid", "text", own.ssid), fixedField("password", "hidden", own.password), ...(own.security && own.security !== WITHOUT_SECURITY ? [fixedField("security", "text", own.security)] : [])],
  }[kind];
  const sections = (Array.isArray(own.sections) ? own.sections : []).flatMap((section: unknown, at) => (isObject(section) ? fieldsIn(section.section_fields, { place: `s${at}`, section: text(section.section_name) }) : []));
  return [kind, [...fixed, ...sections]];
}

/** The fields an SSH key or a network starts with. */
export const newFixedFields = (kind: ItemKind): ExtraField[] => ownFields({ [Object.entries(KIND_NAMES).find(([, one]) => one === kind)![0]]: {} })[1];

function notesOf(list: readonly unknown[], evenTrashed = false): Note[] {
  const notes: Note[] = [];
  for (const item of list) {
    if (!isObject(item) || !isObject(item.content)) continue;
    if (!evenTrashed && text(item.state).toLowerCase() === "trashed") continue;
    const [kind, own] = ownFields(item.content.content);
    const fields = [...own, ...fieldsIn(item.content.extra_fields)];
    notes.push({
      id: text(item.id),
      itemId: text(item.id),
      ...(kind && { kind }),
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
  fields: ExtraField[];
}

export interface History {
  versions: PastVersion[];
  /** How many versions the CLI could not open. */
  unopened: number;
}

export function parseHistory(json: string): History {
  const data: unknown = JSON.parse(json);
  const versions = listIn(data, "versions").flatMap((entry) =>
    isObject(entry) && typeof entry.revision === "number" && typeof entry.time === "number"
      ? [{ revision: entry.revision, time: entry.time, title: text(entry.title), text: text(entry.note).replace(/\r\n?/g, "\n"), fields: [...ownFields(entry.content)[1], ...fieldsIn(listIn(entry, "extra_fields"))] }]
      : [],
  );
  return { versions, unopened: isObject(data) && typeof data.unopened === "number" ? data.unopened : 0 };
}

/** The ids of notes made at once; anything but one for each of them is an error. */
export function parseImported(json: string, count: number): string[] {
  const ids = listIn(JSON.parse(json), "ids").map(text);
  if (ids.length !== count || !ids.every(Boolean)) throw new Error("unexpected answer");
  return ids;
}

/** How each of the files attached at once went: `true`, why it failed, or null when it was not reached. */
export function parseOutcomes(json: string, count: number): (true | string | null)[] {
  const outcomes: unknown = JSON.parse(json);
  const isOutcome = (one: unknown): one is true | string | null => one === true || one === null || typeof one === "string";
  if (!Array.isArray(outcomes) || outcomes.length !== count || !outcomes.every(isOutcome)) throw new Error("unexpected answer");
  return outcomes;
}

/** The id `item create` prints, or null when the output is something else. */
export function parseCreatedId(stdout: string): string | null {
  const id = stdout.trim();
  return /^[A-Za-z0-9_-]{20,200}={0,2}$/.test(id) ? id : null;
}
