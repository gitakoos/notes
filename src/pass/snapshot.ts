import type { Account, Note, Vault, VaultContent } from "./model";

/** What the app keeps on this computer, encrypted: the last reading and the notes not saved yet. */
export interface Snapshot {
  account: Account;
  vaults: Vault[];
  contents: Record<string, VaultContent>;
  /** The notes opened last, the newest first. */
  recent: string[];
}

const FORMAT = 1;

/** Hidden values and one-time code secrets are never kept: they come back with the next reading. */
const withoutSecrets = (note: Note): Note => ({ ...note, fields: note.fields.map((field) => (field.kind === "hidden" || field.kind === "totp" ? { ...field, value: "" } : field)) });

const kept = (note: Note): Note => withoutSecrets(note.local === "pending" ? { ...note, local: "dirty" } : note);

export function packSnapshot({ account, vaults, contents, recent }: Snapshot): string {
  const packed = Object.fromEntries(Object.entries(contents).map(([shareId, content]) => [shareId, { folders: content.folders, notes: content.notes.filter((note) => note.local !== "draft").map(kept) }]));
  return JSON.stringify({ format: FORMAT, account, vaults, contents: packed, recent });
}

/** The kept data, or null when there is none; throws when it is broken or from a format this app does not know. */
export function unpackSnapshot(json: string | null): Snapshot | null {
  if (!json) return null;
  const data = JSON.parse(json) as Snapshot & { format: number };
  if (data.format !== FORMAT) throw new Error("unknown format");
  return { account: data.account, vaults: data.vaults, contents: data.contents, recent: data.recent };
}
