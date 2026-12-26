import { fileIn } from "./files";
import { linkName, linksIn, NoteIndex } from "./links";
import type { Attachment, Folder, Note, VaultContent } from "./model";
import { folderPath } from "./tree";
import { isoDay } from "./day";
import { fieldsOf } from "./waiting";

const MAX_STEM = 100;
const DEVICE = /^(con|prn|aux|nul|com.|lpt.)(\.|$)/i;
/** The folder the files of the notes go to. */
export const FILES_FOLDER = "attachments";

/** A name every system can have for a file, and nobody else in its folder has yet. `safe_name` in the Rust host has to leave it as it is. */
export function fileName(wanted: string, extension: string, taken: Set<string>): string {
  const clean = [
    ...wanted
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
      .replace(/[\p{Cc}\\/:*?"<>|]/gu, "_"),
  ]
    .slice(0, MAX_STEM)
    .join("")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  const stem = !clean || DEVICE.test(clean) ? `file_${clean}` : clean;
  let name = stem + extension;
  for (let count = 2; taken.has(name.toLowerCase()); count++) name = `${stem} ${count}${extension}`;
  taken.add(name.toLowerCase());
  return name;
}

export interface NoteFile {
  note: Note;
  /** The folders and the name of its file. */
  names: string[];
}

/** Where the folders and notes of a vault go. */
export function layOut({ notes, folders }: VaultContent): NoteFile[] {
  const taken = new Map<string, Set<string>>([["", new Set([FILES_FOLDER])]]);
  const inside = (place: string): Set<string> => taken.get(place) ?? taken.set(place, new Set()).get(place)!;
  const known = new Map<string, string[]>();
  const placeOf = (folder: Folder, above: readonly string[]): string[] => {
    const names = known.get(folder.id) ?? [...above, fileName(folder.name, "", inside(above.join("/")))];
    known.set(folder.id, names);
    return names;
  };
  return notes
    .filter((note) => note.local !== "draft")
    .map((note) => {
      const place = folderPath(folders, note.folderId).reduce<string[]>((above, folder) => placeOf(folder, above), []);
      return { note, names: [...place, fileName(note.title, ".md", inside(place.join("/")))] };
    });
}

/** Names that a system without a difference of case takes for one. */
const sameKey = (name: string): string => name.normalize("NFC").toLowerCase();

/** The text of a note as a file: its links go to the names of the files, and its plain fields stand under it. */
export function fileText(note: Note, index: NoteIndex, names: ReadonlyMap<string, readonly string[]>, files: readonly (Attachment & { stored: string })[]): string {
  let out = note.text;
  for (const { kind, from, to, innerFrom, innerTo, target, written: inPlace } of linksIn(note.text).reverse()) {
    const words = note.text.slice(innerFrom, innerTo);
    if (kind === "image") {
      const stored = fileIn(files, target!)?.stored;
      if (stored && stored !== target) out = out.slice(0, from) + inPlace(`![[${stored}${words === target ? "" : `|${words}`}]]`) + out.slice(to);
      continue;
    }
    const linked = index.look(target!, note.folderId);
    const place = linked && names.get(linked.note.id)?.join("/").replace(/\.md$/, "");
    if (!linked || !place) continue;
    const stem = place.split("/").at(-1)!;
    const isShared = [...names.values()].filter((other) => sameKey(other.at(-1)!) === sameKey(`${stem}.md`)).length > 1;
    if (!isShared && linkName(linked.note.title) === stem) continue;
    const name = `${isShared ? (place.includes("/") ? place : `/${place}`) : stem}${linked.heading}`;
    out = out.slice(0, from) + inPlace(`[[${name}${words === name ? "" : `|${words}`}]]`) + out.slice(to);
  }
  const unseen = files.filter(({ name }) => !linksIn(note.text).some(({ kind, target }) => kind === "image" && fileIn(files, target!)?.name === name));
  const fields = fieldsOf(note).filter(({ kind, isEmpty }) => !isEmpty && (kind === "text" || kind === "timestamp")).map(({ name, kind, value }) => `**${name}:** ${kind === "timestamp" ? isoDay(value) : value}`);
  const front = /^```yaml\n([\s\S]*?)\n```(?:\n|$)/.exec(out);
  const body = front ? `---\n${front[1]}\n---\n${out.slice(front[0].length)}` : out;
  return `${[body.trimEnd(), fields.join("\n"), unseen.map(({ stored }) => `![[${stored}]]`).join("\n")].filter(Boolean).join("\n\n")}\n`;
}

/** How many secrets and one-time code keys stay out of the files. */
export const countSecrets = (notes: readonly Note[]): number => notes.flatMap(fieldsOf).filter(({ kind, isEmpty }) => !isEmpty && (kind === "hidden" || kind === "totp")).length;
