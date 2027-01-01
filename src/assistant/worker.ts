import { fold, rankNotes, snippetOf } from "../pass/search";
import type { Folder, Note, Vault, VaultContent } from "../pass/model";
import { folderPath } from "../pass/tree";
import { readDate } from "../format";
import { dailyTitle } from "../pass/title";
import type { Asks, Rights } from "../settings";
import { toNoteText } from "./answer";
import { inside, type AskedFile, type ToolCall } from "./question";
import { argumentsOf, isAsked, toolsFor, type DeedKind, type Tool } from "./tools";

const MAX_FOUND = 20;
const MAX_LISTED = 150;
/** One question may read this many letters of notes: more would not fit in the memory of the model. */
const MAX_READ_CHARS = 250_000;
/** After this many changes the user has to ask again. */
const MAX_DEEDS = 30;

/** What the assistant did, wants to do, or looked at; shown in the talk. */
export interface Deed {
  kind: DeedKind;
  title: string;
  place: string;
  /** The text of a new note, or of one before and after a change. */
  before?: { title: string; text: string };
  after?: { title: string; text: string };
}

export type Step =
  | { kind: "searched"; words: string; count: number }
  | { kind: "listed"; place: string }
  | { kind: "read"; id: string; title: string }
  | { kind: "refused"; deed: Deed }
  /** `id` is the note to open; `undo` is there when it can be taken back. */
  | { kind: "done"; deed: Deed; id: string | null; undo: (() => void) | null };

/** The window: it shows the steps, and asks the user. */
export interface Audience {
  tell(step: Step): void;
  /** Whether the user allows it. With `vaults` one of them is chosen too; null is a no. */
  allow(deed: Deed, vaults?: readonly Vault[]): Promise<{ shareId?: string } | null>;
}

/** Whether Proton has a change, it is only kept here until then, or Proton does not take it. */
export type Saved = "saved" | "waits" | "refused";

/** What the app does for the assistant: the same as when the user does it. */
export interface Hands {
  /** The notes and folders of vaults, read when what is known of them is old. */
  contents(shareIds: readonly string[]): Promise<Record<string, VaultContent>>;
  /** A note as it is now, with what is being typed in it. */
  note(id: string): Note | undefined;
  makeNote(shareId: string, path: readonly string[], title: string, text: string): Promise<{ id: string; saved: Saved }>;
  makeFolder(shareId: string, path: readonly string[]): void;
  change(id: string, change: { title: string; text: string }): Promise<Saved>;
  move(id: string, path: readonly string[]): Promise<Saved>;
  /** Puts an earlier title and text back, unless the note was changed since. */
  putBack(id: string, written: { title: string; text: string }, before: { title: string; text: string }): void;
  /** Moves a note back to the folder it was in. */
  moveBack(id: string, path: readonly string[]): void;
  trash(id: string): void;
  /** The text the model wrote for a note of this vault, with the names of notes in the place of its short ids. */
  withNames(text: string, ids: ReadonlyMap<string, string>, shareId: string | null): string;
}

export interface Reach {
  rights: Rights;
  asks: Asks;
  /** The vaults the user chose for it. */
  vaults: readonly Vault[];
  /** The ones a new note can go to when none was chosen, the likeliest first. */
  others: readonly Vault[];
  /** The open vault, folder and note. */
  open: { shareId: string; folderId: string | null; noteId: string | null } | null;
}

const isWritable = ({ access }: Vault): boolean => access !== "view";

/** Vaults by names that differ, because a model can only name them. */
export function named(vaults: readonly Vault[]): Map<string, Vault> {
  const names = new Map<string, Vault>();
  for (const vault of vaults) {
    let name = vault.name;
    for (let count = 2; names.has(name); count++) name = `${vault.name} (${count})`;
    names.set(name, vault);
  }
  return names;
}

export const pathOf = (path: string | undefined): string[] => (path ?? "").split(/[/›]/).map((name) => name.trim()).filter(Boolean);

const placeWords = (vault: string, path: readonly string[]): string => [vault, ...path].join(" › ");

const isShown = (note: Note): boolean => !note.kind && note.local !== "draft";

const day = (moment: string): string => {
  const date = readDate(moment);
  return date ? dailyTitle(date) : "";
};

/** Whether what is added goes on with the list at the end of a text. */
const goesOn = (before: string, added: string): boolean => /(?:^|\n)\s*(?:[-*]|\d+\.) [^\n]*$/.test(before) && /^\s*(?:[-*]|\d+\.) /.test(added);

/** What stays from one question of a talk to the next. */
export class Memory {
  /** The ids of notes by the short ones the model knows. */
  readonly ids = new Map<string, string>();
  /** The texts of the files that went with the questions, by their names. */
  readonly files = new Map<string, string>();
}

/** Does what the model asks for with one question, inside of what the user allowed. The model only knows notes by short ids. */
export class Worker {
  /** The texts the model has, by the ids of their notes: only a note it knows as it is now can be rewritten. */
  private readonly known = new Map<string, string>();
  private readChars = 0;
  private deeds = 0;
  private isStopped = false;
  private giveUp: (reason: Error) => void = () => undefined;
  private readonly stopped = new Promise<never>((_, reject) => (this.giveUp = reject));

  constructor(
    private readonly hands: Hands,
    private readonly audience: Audience,
    /** What is allowed at the moment: the user can change it during a talk. */
    private readonly reach: () => Reach,
    private readonly memory: Memory,
    files: readonly AskedFile[] = [],
  ) {
    this.stopped.catch(() => undefined);
    for (const { name, text } of files) if (text !== undefined) memory.files.set(name, text);
  }

  /** Nothing more is read or changed; what is on its way to Proton already is finished. */
  stop(): void {
    this.isStopped = true;
    this.giveUp(new Error(STOPPED));
  }

  private contents(vaults: readonly { shareId: string }[]): Promise<Record<string, VaultContent>> {
    return Promise.race([this.hands.contents(vaults.map(({ shareId }) => shareId)), this.stopped]);
  }

  /** The folders of a vault something is put in: one that was never read here cannot take it. */
  private async foldersOf(shareId: string): Promise<Folder[]> {
    const content = (await this.contents([{ shareId }]))[shareId];
    if (!content) throw new Error("This vault could not be read now, so nothing was done. Tell the user to try it later.");
    return content.folders;
  }

  tools(): Tool[] {
    const { rights, vaults } = this.reach();
    return toolsFor(rights, [...named(vaults).keys()], [...named(vaults)].flatMap(([name, vault]) => (isWritable(vault) ? [name] : [])), [...this.memory.files.keys()]);
  }

  /** What the model has to know of where it works, for its rules. */
  about(): string {
    const { rights, vaults, open } = this.reach();
    const names = [...named(vaults)];
    const note = open?.noteId ? this.hands.note(open.noteId) : undefined;
    const here = names.find(([, { shareId }]) => shareId === open?.shareId)?.[0];
    const off = [!rights.search && "search or read notes", !rights.make && "make a note without the user confirming it", !rights.change && "change or move existing notes"].filter(Boolean);
    return [
      vaults.length && (rights.search || rights.make || rights.change) ? `You can work in these vaults: ${names.map(([name, vault]) => `"${inside(name)}"${isWritable(vault) ? "" : " (read only)"}`).join(", ")}.` : "",
      here && `The open vault is "${inside(here)}".`,
      note && this.canHandle(note) && `The open note is ${this.idOf(note)}.`,
      this.canRead() && LINKS,
      off.length || !vaults.length ? `You cannot ${(vaults.length ? off : ["search, read or change notes"]).join(", or ")}. If the user wants that, say it can be turned on in the settings of the assistant.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }

  /** The short id of a note that goes with the question, when the assistant may work with it. */
  introduce(note: Note): string | null {
    if (!this.canHandle(note)) return null;
    this.known.set(note.id, note.text);
    return this.idOf(note);
  }

  private canRead(): boolean {
    const { rights, vaults } = this.reach();
    return vaults.length > 0 && (rights.search || rights.change);
  }

  private canHandle(note: Note): boolean {
    const { vaults } = this.reach();
    return this.canRead() && isShown(note) && vaults.some(({ shareId }) => shareId === note.shareId);
  }

  /** Does one thing and says in words for the model how it went. */
  async run(call: ToolCall): Promise<string> {
    try {
      if (this.isStopped) return STOPPED;
      if (!this.tools().some((tool) => tool.function.name === call.function.name)) return "Error: there is no such function, or the user has turned it off.";
      return await this.perform(call.function.name, argumentsOf(call));
    } catch (error) {
      return `Error: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  private perform(name: string, args: Record<string, string | undefined>): Promise<string> {
    switch (name) {
      case "search_notes":
        return this.search(args.query ?? "", args.vault);
      case "list_notes":
        return this.list(args.vault, pathOf(args.folder));
      case "read_note":
        return this.read(this.find(args.id));
      case "create_note":
        return this.make((args.title ?? "").trim(), this.withFile(args), args.vault, pathOf(args.folder));
      case "create_folder":
        return this.makeFolder(args.vault, pathOf(args.folder));
      case "add_to_note":
        return this.add(this.find(args.id, true), this.withFile(args));
      case "replace_in_note":
        return this.replace(this.find(args.id, true), args.old_text ?? "", args.new_text ?? "");
      case "rewrite_note":
        return this.rewrite(this.find(args.id, true), args.title?.trim(), args.text === undefined ? undefined : toNoteText(args.text));
      default: // (move_note: `run` lets no other name in)
        return this.move(this.find(args.id, true), pathOf(args.folder));
    }
  }

  /** The text the model wrote with the file it named. */
  private withFile({ text, file }: Record<string, string | undefined>): string {
    const whole = file ? this.memory.files.get(file) : "";
    if (whole === undefined) throw new Error(`There is no such file. Files: ${[...this.memory.files.keys()].join(", ")}`);
    return [toNoteText(text ?? ""), whole.trim()].filter(Boolean).join("\n\n");
  }

  private idOf({ id }: Note): string {
    const known = [...this.memory.ids].find(([, own]) => own === id)?.[0];
    if (known) return known;
    const next = `n${this.memory.ids.size + 1}`;
    this.memory.ids.set(next, id);
    return next;
  }

  /** The vault with this name, or the open one when it is allowed, or the only one. */
  private vault(name: string | undefined, forWriting: boolean): Vault {
    const { vaults, open } = this.reach();
    const allowed = [...named(vaults)].filter(([, vault]) => !forWriting || isWritable(vault));
    const found = name ? allowed.find(([own]) => own === name) ?? allowed.find(([own]) => fold(own) === fold(name)) : (allowed.find(([, { shareId }]) => shareId === open?.shareId) ?? (allowed.length === 1 ? allowed[0] : undefined));
    if (found) return found[1];
    throw new Error(`${name ? "There is no such vault here." : "Say which vault."} Vaults: ${allowed.map(([own]) => own).join(", ")}`);
  }

  private nameOf(shareId: string): string {
    return [...named(this.reach().vaults)].find(([, vault]) => vault.shareId === shareId)?.[0] ?? "";
  }

  private find(id: string | undefined, forWriting = false): Note {
    const own = this.memory.ids.get((id ?? "").trim());
    const note = own === undefined ? undefined : this.hands.note(own);
    const vault = this.reach().vaults.find(({ shareId }) => shareId === note?.shareId);
    if (!note || !vault) throw new Error("There is no note with this id. Use an id from a search or a list.");
    if (forWriting && !isWritable(vault)) throw new Error("This vault can only be read.");
    return note;
  }

  private place(note: Note, folders: readonly Folder[]): string {
    return [this.nameOf(note.shareId), ...folderPath(folders, note.folderId).map(({ name }) => name)].join("/");
  }

  private line(note: Note, folders: readonly Folder[]): string {
    return `${this.idOf(note)} | ${day(note.modified)} | ${this.place(note, folders)} | ${note.title.trim() || "(no title)"}`;
  }

  private async search(query: string, vaultName: string | undefined): Promise<string> {
    if (!query.trim()) throw new Error("Say what to look for.");
    const vaults = vaultName ? [this.vault(vaultName, false)] : this.reach().vaults;
    const contents = await this.contents(vaults);
    const notes = Object.values(contents).flatMap((content) => content.notes.filter(isShown));
    const found = rankNotes(notes, query);
    this.audience.tell({ kind: "searched", words: query.trim(), count: found.length });
    if (!found.length) return `No note has these words. ${notes.length} notes were searched.`;
    const lines = found.slice(0, MAX_FOUND).map((note) => {
      const { before, hit, after } = snippetOf({ ...note, fields: [], waiting: undefined }, query) ?? { before: "", hit: "", after: "" };
      return `${this.line(note, contents[note.shareId]?.folders ?? [])}${hit ? `\n   ${before}${hit}${after}` : ""}`;
    });
    return `${found.length} found${found.length > MAX_FOUND ? `, the best ${MAX_FOUND}` : ""}:\n<notes>\n${inside(lines.join("\n"))}\n</notes>`;
  }

  private async list(vaultName: string | undefined, path: readonly string[]): Promise<string> {
    const vaults = vaultName || path.length ? [this.vault(vaultName, false)] : this.reach().vaults;
    const contents = await this.contents(vaults);
    const under = (folders: readonly Folder[], folderId: string | null): string[] => folderPath(folders, folderId).map(({ name }) => fold(name));
    const isIn = (own: readonly string[]): boolean => path.every((name, at) => own[at] === fold(name));
    const folders = vaults.flatMap(({ shareId }) => (contents[shareId]?.folders ?? []).filter(({ id }, _, all) => isIn(under(all, id))).map(({ id }, _, __) => [this.nameOf(shareId), ...folderPath(contents[shareId]!.folders, id).map(({ name }) => name)].join("/")));
    const notes = vaults.flatMap(({ shareId }) => (contents[shareId]?.notes ?? []).filter((note) => isShown(note) && isIn(under(contents[shareId]!.folders, note.folderId))));
    if (path.length && !folders.length) throw new Error("There is no such folder.");
    this.audience.tell({ kind: "listed", place: vaults.length === 1 ? placeWords(vaults[0]!.name, path) : "" });
    const newest = [...notes].sort((a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : 0));
    const lines = [...folders.sort().map((folder) => `folder ${folder}`), ...newest.slice(0, MAX_LISTED).map((note) => this.line(note, contents[note.shareId]!.folders))];
    return `${notes.length} notes${notes.length > MAX_LISTED ? `, the last ${MAX_LISTED} changed` : ""}:\n<notes>\n${inside(lines.join("\n"))}\n</notes>`;
  }

  private async read(note: Note): Promise<string> {
    if (this.readChars + note.text.length > MAX_READ_CHARS) throw new Error("Too much was read for this question already. Answer with what you have, and say that not everything was read.");
    this.readChars += note.text.length;
    this.known.set(note.id, note.text);
    this.audience.tell({ kind: "read", id: note.id, title: note.title });
    return `<note id="${this.idOf(note)}">\n${inside(note.title)}\n\n${inside(note.text)}\n</note>`;
  }

  /** Asks the user when that is needed. A no is told to the model, which must not try it again. */
  private async allowed(deed: Deed, shareId: string | null, vaults?: readonly Vault[]): Promise<{ shareId?: string } | null> {
    if (++this.deeds > MAX_DEEDS) throw new Error("This is enough for one question. Tell the user what is done and what is left.");
    const isOthers = this.reach().vaults.find((vault) => vault.shareId === shareId)?.access === "edit";
    if (!vaults && !isAsked(this.reach().asks, deed.kind, isOthers)) return {};
    const answer = await this.audience.allow(deed, vaults);
    if (this.isStopped) throw new Error(STOPPED);
    if (!answer) this.audience.tell({ kind: "refused", deed });
    return answer;
  }

  private async make(title: string, written: string, vaultName: string | undefined, path: readonly string[]): Promise<string> {
    if (!title && !written) throw new Error("The note is empty.");
    const { rights, vaults, others, open } = this.reach();
    const isFree = rights.make && vaults.some(isWritable);
    const vault = isFree ? this.vault(vaultName, true) : null;
    if (!vault && !others.length) throw new Error("There is no vault to write in.");
    const text = this.hands.withNames(written, this.memory.ids, vault?.shareId ?? null);
    const isHere = vault && !vaultName && !path.length && vault.shareId === open?.shareId;
    const folders = isHere ? ((await this.contents([vault]))[vault.shareId]?.folders ?? []) : [];
    const own = isHere ? folderPath(folders, open.folderId).map(({ name }) => name) : path;
    const deed: Deed = { kind: "make", title, place: vault ? placeWords(vault.name, own) : "", after: { title, text } };
    const allowed = await this.allowed(deed, vault?.shareId ?? null, vault ? undefined : others);
    if (!allowed) return REFUSED;
    const shareId = allowed.shareId ?? vault!.shareId;
    await this.foldersOf(shareId);
    const { id, saved } = await this.hands.makeNote(shareId, vault ? own : [], title, text);
    this.audience.tell({ kind: "done", deed: { ...deed, place: deed.place || (others.find((other) => other.shareId === shareId)?.name ?? "") }, id, undo: () => this.hands.trash(id) });
    const made = this.hands.note(id);
    if (made && vault) this.known.set(id, made.text);
    return `The note is made${made && vault ? `, its id is ${this.idOf(made)}` : ""}. ${SAVED[saved]}`;
  }

  private async makeFolder(vaultName: string | undefined, path: readonly string[]): Promise<string> {
    if (!path.length) throw new Error("Say the name of the folder.");
    const vault = this.vault(vaultName, true);
    await this.foldersOf(vault.shareId);
    const deed: Deed = { kind: "folder", title: path.at(-1)!, place: placeWords(vault.name, path) };
    if (!(await this.allowed(deed, vault.shareId))) return REFUSED;
    this.hands.makeFolder(vault.shareId, path);
    this.audience.tell({ kind: "done", deed, id: null, undo: null });
    return "The folder is there.";
  }

  private async add(note: Note, text: string): Promise<string> {
    if (!text) throw new Error("There is nothing to add.");
    const old = note.text.trimEnd();
    return this.write(note, "add", { title: note.title, text: old ? `${old}${goesOn(old, text) ? "\n" : "\n\n"}${text}` : text });
  }

  private async replace(note: Note, from: string, to: string): Promise<string> {
    if (!from) throw new Error("old_text is empty.");
    const at = note.text.indexOf(from);
    if (at < 0) throw new Error("old_text is not in the note. Read the note and copy the part exactly.");
    if (note.text.indexOf(from, at + 1) >= 0) throw new Error("old_text is in the note more than once. Give a longer part.");
    return this.write(note, "edit", { title: note.title, text: note.text.slice(0, at) + to + note.text.slice(at + from.length) });
  }

  private async rewrite(note: Note, title: string | undefined, text: string | undefined): Promise<string> {
    if (title === undefined && text === undefined) throw new Error("Give a new title or a new text.");
    if (text !== undefined && this.known.get(note.id) !== note.text) throw new Error("Read the note first: you do not have it as it is now.");
    return this.write(note, "edit", { title: title || note.title, text: text ?? note.text });
  }

  private async write(note: Note, kind: "add" | "edit", written: { title: string; text: string }): Promise<string> {
    const after = { title: written.title, text: this.hands.withNames(written.text, this.memory.ids, note.shareId) };
    const before = { title: note.title, text: note.text };
    if (after.title === before.title && after.text === before.text) return "The note is like that already.";
    const deed: Deed = { kind, title: after.title, place: this.nameOf(note.shareId), before, after };
    if (!(await this.allowed(deed, note.shareId))) return REFUSED;
    const now = this.hands.note(note.id);
    if (!now || now.text !== before.text || now.title !== before.title) throw new Error("The note was changed meanwhile. Read it again.");
    const saved = await this.hands.change(note.id, after);
    this.known.set(note.id, this.hands.note(note.id)?.text ?? "");
    this.audience.tell({ kind: "done", deed, id: note.id, undo: () => this.hands.putBack(note.id, after, before) });
    return `The note is changed. ${SAVED[saved]}`;
  }

  private async move(note: Note, path: readonly string[]): Promise<string> {
    const folders = await this.foldersOf(note.shareId);
    const from = folderPath(folders, note.folderId).map(({ name }) => name);
    if (from.join("/") === path.join("/")) return "The note is there already.";
    const deed: Deed = { kind: "move", title: note.title, place: placeWords(this.nameOf(note.shareId), path) };
    if (!(await this.allowed(deed, note.shareId))) return REFUSED;
    const saved = await this.hands.move(note.id, path);
    if (saved === "refused") throw new Error("Proton refused the move, the note is where it was.");
    this.audience.tell({ kind: "done", deed, id: note.id, undo: () => this.hands.moveBack(note.id, from) });
    return `The note is moved. ${SAVED[saved]}`;
  }
}

const LINKS =
  "When your answer names a note, write it as a link with its id: [[n3]] shows its title. When you tell something from a note, link the words: [[n3|a few words copied exactly from that note]] opens the note there. A folder is [[Vault/Folder]]. Never show an id in any other way.";
const STOPPED = "The user stopped this.";
const REFUSED = "The user did not allow this. Do not try it again.";
const SAVED: Record<Saved, string> = { saved: "Proton has it.", waits: "It is kept on this device and goes to Proton later.", refused: "It is only on this device, because Proton refused it. Tell the user, and do not do it again." };
