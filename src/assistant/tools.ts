import type { Asks, Rights } from "../settings";
import type { ToolCall } from "./question";

/** A function of the app as an OpenAI-compatible service takes it. */
export interface Tool {
  type: "function";
  function: { name: ToolName; description: string; parameters: object };
}

export type ToolName = "search_notes" | "list_notes" | "read_note" | "create_note" | "create_folder" | "add_to_note" | "replace_in_note" | "rewrite_note" | "move_note";

const words = (description: string): object => ({ type: "string", description });
const ID = words('The id of the note, like "n3", from an earlier result or the open note');
const FOLDER = 'the folder path inside the vault, like "House/Bills"';

const tool = (name: ToolName, description: string, properties: Record<string, object>, required: readonly string[] = []): Tool => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});

/** What the assistant may use now. Without the right to make notes it can still suggest one, which the user has to allow. */
export function toolsFor({ search, make, change }: Rights, vaults: readonly string[], writable: readonly string[], files: readonly string[] = []): Tool[] {
  const vault = (names: readonly string[], description: string): object => ({ type: "string", enum: names, description });
  const canMake = make && writable.length > 0;
  const file: Record<string, object> = files.length ? { file: { type: "string", enum: files, description: "Optional: a file or pasted text of the user that goes in after the text, whole and as it is. Use it instead of repeating its words." } } : {};
  return [
    ...(search && vaults.length
      ? [
          tool("search_notes", "Finds notes by words in their title or text. Best matches first, each with its id, date, place and a part of the text. Try other words or word stems when nothing fits.", { query: words("One to four words to look for"), vault: vault(vaults, "Only in this vault; leave it out for all") }, ["query"]),
          tool("list_notes", "Lists folders and the titles of notes, the last changed first.", { vault: vault(vaults, "Only in this vault; leave it out for all"), folder: words(`Only in ${FOLDER}`) }),
          tool("read_note", "Gives the whole text of a note.", { id: ID }, ["id"]),
        ]
      : []),
    tool(
      "create_note",
      "Makes a new note in the app. Use it whenever the user wants a note made or something saved as a note.",
      {
        title: words("A short title"),
        text: words("The whole text of the note, without repeating the title"),
        ...file,
        ...(canMake && { vault: vault(writable, "The vault; leave it out for the open one"), folder: words(`Optional: ${FOLDER}. Missing folders are made.`) }),
      },
      ["title", "text"],
    ),
    ...(canMake ? [tool("create_folder", "Makes an empty folder, with the ones above it.", { vault: vault(writable, "The vault; leave it out for the open one"), folder: words(`Required: ${FOLDER}`) }, ["folder"])] : []),
    ...(change && writable.length
      ? [
          tool("add_to_note", "Adds text at the end of a note and leaves the rest as it is.", { id: ID, text: words("The text to add"), ...file }, ["id", "text"]),
          tool("replace_in_note", "Replaces one part of a note. Read the note first.", { id: ID, old_text: words("The exact text that stands in the note once, with its marks"), new_text: words("What stands there after; empty deletes it") }, ["id", "old_text", "new_text"]),
          tool("rewrite_note", "Gives a note a new title, a new text, or both. Read the note first. The new text replaces all of the old one.", { id: ID, title: words("The new title"), text: words("The whole new text") }, ["id"]),
          tool("move_note", "Moves a note to another folder of its vault.", { id: ID, folder: words(`Where to: ${FOLDER}; empty for the top of the vault. Missing folders are made.`) }, ["id", "folder"]),
        ]
      : []),
  ];
}

export type DeedKind = "make" | "folder" | "add" | "edit" | "move";

/** Whether the user is asked before something is done. In a vault of somebody else others see it, so what is new is asked there too. */
export function isAsked(asks: Asks, kind: DeedKind, isOthers: boolean): boolean {
  if (asks !== "changes") return asks === "always";
  return kind === "edit" || kind === "move" || isOthers;
}

/** What a model wants done, with its words as they came; nothing in them is sure to be there. */
export function argumentsOf({ function: { arguments: json } }: ToolCall): Record<string, string | undefined> {
  let data: unknown;
  try {
    data = JSON.parse(json || "{}");
  } catch {
    throw new Error("The arguments are not valid JSON.");
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("The arguments must be a JSON object.");
  return Object.fromEntries(Object.entries(data).map(([name, value]) => [name, typeof value === "string" ? value : value === null || value === undefined ? undefined : String(value)]));
}
