import type { Account, Attachment, Folder, Note, Vault, VaultContent } from "./model";
import type { Upload } from "./uploads";
import { keptChange } from "./waiting";

/** What the app keeps on this computer, encrypted: the last reading and the notes not saved yet. */
export interface Snapshot {
  account: Account;
  vaults: Vault[];
  contents: Record<string, VaultContent>;
  /** The notes opened last, the newest first. */
  recent: string[];
  /** What reached Proton from here, the newest first. */
  uploads: Upload[];
  /** When each vault was last read. */
  readAt: Record<string, number>;
  /** The files of the notes that were open, so they show at once. */
  files: Record<string, Attachment[]>;
  /** The vaults the assistant may work in. */
  assistantVaults: "all" | string[];
}

type Stamped<T> = T & {
  format: number;
  /** Which writing of everything this is, or belongs to. */
  stamp?: string;
};

/** What became different since everything was written. */
type Changes = Omit<Snapshot, "contents"> & {
  /** Every vault there is; one without something of its own here did not change. */
  shareIds: string[];
  contents: Record<string, { folders: Folder[]; notes: Note[]; gone: string[] }>;
};

const FORMAT = 1;

/** Hidden values and one-time code secrets Proton has are never kept: they come back with the next reading. One changed here is in `waiting` until Proton has it. */
const withoutSecrets = (note: Note): Note => ({ ...note, fields: note.fields.map((field) => (field.kind === "hidden" || field.kind === "totp" ? { ...field, value: "" } : field)) });

/** What was on its way when the app stopped waits again. */
const stopped = (note: Note): Note => ({
  ...note,
  ...(note.local === "pending" && { local: "dirty" }),
  ...(note.waiting && { waiting: note.waiting.map(keptChange) }),
});

const kept = (note: Note): Note => withoutSecrets(stopped(note));

const isKept = (note: Note): boolean => note.local !== "draft";

const keptContent = ({ folders, notes }: VaultContent): VaultContent => ({ folders, notes: notes.filter(isKept).map(kept) });

const mapValues = <T, U>(record: Record<string, T>, change: (value: T, key: string) => U): Record<string, U> => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, change(value, key)]));

export const packSnapshot = (snapshot: Snapshot, stamp: string): string => JSON.stringify({ ...snapshot, format: FORMAT, stamp, contents: mapValues(snapshot.contents, keptContent) } satisfies Stamped<Snapshot>);

/** What is different from the contents that were written with everything: a change of one note does not write all the others again. */
export function packChanges({ contents, ...rest }: Snapshot, before: Snapshot["contents"], stamp: string): string {
  const changed = Object.entries(contents).filter(([shareId, content]) => content !== before[shareId]);
  const changes: Stamped<Changes> = {
    ...rest,
    format: FORMAT,
    stamp,
    shareIds: Object.keys(contents),
    contents: Object.fromEntries(
      changed.map(([shareId, { folders, notes }]) => {
        const old = before[shareId]?.notes ?? [];
        const [had, has] = [new Set(old), new Set(notes.filter(isKept).map((note) => note.id))];
        return [shareId, { folders, notes: notes.filter((note) => isKept(note) && !had.has(note)).map(kept), gone: old.filter((note) => !has.has(note.id)).map((note) => note.id) }];
      }),
    ),
  };
  return JSON.stringify(changes);
}

function parse<T>(json: string): Stamped<T> {
  const data = JSON.parse(json) as Stamped<T>;
  if (data.format !== FORMAT) throw new Error("unknown format");
  return data;
}

/** When something was saved counts only until the app stops: the next start has no reading from before it. */
const fresh = <T extends Vault | Folder | Note>({ savedAt: _, ...thing }: T): T => thing as T;

const freshContent = ({ folders, notes }: VaultContent): VaultContent => ({ folders: folders.map(fresh), notes: notes.map((note) => ({ ...fresh(note), movedAt: undefined, partsAt: undefined })) });

function withChanges(contents: Snapshot["contents"], changes: Changes): Snapshot["contents"] {
  const vaults = changes.shareIds.map((shareId): [string, VaultContent] => {
    const content = contents[shareId] ?? { folders: [], notes: [] };
    const change = changes.contents[shareId];
    if (!change) return [shareId, content];
    const { folders, notes } = freshContent(change);
    const changed = new Map(notes.map((note) => [note.id, note]));
    const gone = new Set(change.gone);
    const before = content.notes.filter((note) => !gone.has(note.id));
    const known = new Set(before.map((note) => note.id));
    return [shareId, { folders, notes: [...notes.filter((note) => !known.has(note.id)), ...before.map((note) => changed.get(note.id) ?? note)] }];
  });
  return Object.fromEntries(vaults);
}

export interface Unpacked {
  snapshot: Snapshot;
  /** What was written with everything, to tell from it what changes; null when that has to be written again. */
  whole: { contents: Snapshot["contents"]; stamp: string } | null;
}

/** The kept data, or null when there is none; throws when it is broken or from a format this app does not know. */
export function unpackSnapshot(json: string | null, changesJson: string | null): Unpacked | null {
  if (!json) return null;
  const { stamp, contents: written, ...rest } = parse<Snapshot>(json);
  const contents = mapValues(written, freshContent);
  const changes = changesJson ? parse<Changes>(changesJson) : null;
  // (changes of an earlier writing are in this one already)
  const last = changes && changes.stamp === stamp ? { ...changes, contents: withChanges(contents, changes) } : { ...rest, contents };
  return {
    snapshot: { account: last.account, vaults: last.vaults.map(fresh), contents: last.contents, recent: last.recent, uploads: last.uploads ?? [], readAt: last.readAt ?? {}, files: last.files ?? {}, assistantVaults: last.assistantVaults ?? [] },
    whole: stamp ? { contents, stamp } : null,
  };
}
