import type { Account, Attachment, Folder, Note, Vault, VaultContent } from "./pass/model";
import { folderPath } from "./pass/tree";
import type { Upload } from "./pass/uploads";
import { placeName } from "./pass/widget";

export type Phase = "loading" | "login" | "ready" | "error";

/** A note's attached files: still loading, not readable, or read. */
export type Files = "loading" | "failed" | Attachment[];

export interface Toast {
  id: number;
  /** "busy" stays until what it tells about is done. */
  kind: "ok" | "error" | "busy";
  text: string;
}

export interface AppState {
  phase: Phase;
  account: Account | null;
  vaults: Vault[];
  /** Where the window is: the vault, the folder in it, the note. All null: choosing a vault. On a computer the folder is the one listed beside the note, null for all notes of the vault. */
  vaultId: string | null;
  folderId: string | null;
  noteId: string | null;
  /** On a computer: the notes in tabs, also from other vaults. Without an open note an empty tab stands after them. */
  tabs: readonly string[];
  /** On a phone: the page with all vaults is open, not the first page. */
  showsVaults: boolean;
  /** Whether the open note is written or only read. */
  editing: boolean;
  /** The notes and folders of every vault read so far. */
  contents: Record<string, VaultContent>;
  /** The notes opened last, the newest first. */
  recent: readonly string[];
  /** What reached Proton from here, the newest first. */
  uploads: readonly Upload[];
  /** When each vault was last read, by the computer's clock. */
  readAt: Readonly<Record<string, number>>;
  /** The vaults the assistant may work in, chosen for this account; "all" has later ones too. */
  assistantVaults: "all" | readonly string[];
  /** The notes selected in the list to move or trash together. */
  selected: ReadonlySet<string>;
  /** The vaults made since the app started: they are listed although they have no notes yet. */
  madeHere: ReadonlySet<string>;
  /** The folders whose new name or place is on its way to Proton; a reading does not undo it. */
  changing: ReadonlySet<string>;
  /** The folders open in the sidebar. */
  expanded: ReadonlySet<string>;
  files: Record<string, Files>;
  /** The sign-in waits for the browser, or it is done and the vaults are on their way. */
  signingIn: "browser" | "done" | null;
  /** The sign-in asks for the extra password of Proton Pass: for the first time, after a wrong one, or it has it and checks it. */
  extraPassword: "wanted" | "wrong" | "given" | null;
  /** The vaults whose notes are read for the first time in this round; empty when it is over. */
  indexing: ReadonlySet<string>;
  refreshing: boolean;
  /** When the open vault was last read. */
  refreshedAt: number | null;
  /** Proton could not be reached the last time. */
  offline: boolean;
  /** Why the encrypted copy on this computer cannot be written, if it cannot. */
  keepError: string;
  /** An import or an export that runs, or that ended and was not looked at. */
  transfer: { title: string; part: number; isOver: boolean } | null;
  /** The lock stands over everything. */
  locked: boolean;
  toast: Toast | null;
  error: string;
}

export const INITIAL_STATE: AppState = {
  phase: "loading",
  account: null,
  vaults: [],
  vaultId: null,
  folderId: null,
  noteId: null,
  tabs: [],
  showsVaults: false,
  editing: false,
  contents: {},
  recent: [],
  uploads: [],
  readAt: {},
  assistantVaults: [],
  selected: new Set(),
  madeHere: new Set(),
  changing: new Set(),
  expanded: new Set(),
  files: {},
  signingIn: null,
  extraPassword: null,
  indexing: new Set(),
  refreshing: false,
  refreshedAt: null,
  offline: false,
  keepError: "",
  transfer: null,
  locked: false,
  toast: null,
  error: "",
};

/** What the page before the vaults is about: the sign-in, what is waited for, or what went wrong. */
export type Stage = "sign-in" | "browser" | "extra-password" | "proton" | "vaults" | "error";

export function stageOf({ phase, signingIn, extraPassword, account }: Pick<AppState, "phase" | "signingIn" | "extraPassword" | "account">): Stage {
  if (phase === "error") return "error";
  if (signingIn === "browser" && extraPassword) return extraPassword === "given" ? "proton" : "extra-password";
  if (signingIn) return signingIn === "browser" ? "browser" : "vaults";
  if (phase === "login") return "sign-in";
  return account ? "vaults" : "proton";
}

const NOTHING: VaultContent = { notes: [], folders: [] };

/** The open vault's notes and folders; empty until they are read. */
export const openContent = (state: AppState): VaultContent => state.contents[state.vaultId ?? ""] ?? NOTHING;

export const openVault = (state: AppState): Vault | undefined => state.vaults.find((vault) => vault.shareId === state.vaultId);

export const openNote = (state: AppState): Note | undefined => openContent(state).notes.find((note) => note.id === state.noteId);

/** The folders from the top of the vault to the open one. */
export const openPath = (state: AppState): Folder[] => folderPath(openContent(state).folders, state.folderId);

/** The folder listed beside a note on a computer: the open one when the note is in it, otherwise the note's own. */
export function folderBeside({ vaultId, folderId, contents }: Pick<AppState, "vaultId" | "folderId" | "contents">, shareId: string, noteFolder: string | null): string | null {
  const isListed = folderId === null || folderPath(contents[shareId]?.folders ?? [], noteFolder).some(({ id }) => id === folderId);
  return vaultId === shareId && isListed ? folderId : noteFolder;
}

/** Whether things can be made and changed in a vault: one shared to be looked at stays as it is. */
export const canWrite = ({ vaults }: Pick<AppState, "vaults">, id: string | null): boolean => vaults.find(({ shareId }) => shareId === id)?.access !== "view";

/** Whether the items of a vault can be shared on: only its owner and its managers may. */
export const canShare = ({ vaults }: Pick<AppState, "vaults">, id: string): boolean => vaults.find(({ shareId }) => shareId === id)?.access === undefined;

/** A note is only written once its vault is read: before that today's note could be made twice. */
export const isRead = (state: AppState): boolean => state.contents[state.vaultId ?? ""] !== undefined;

export const allNotes = (state: AppState): Note[] => Object.values(state.contents).flatMap((content) => content.notes);

/** Where a note is, as "Home › Flat"; empty when its vault is gone. */
export function placeOf(state: AppState, note: Pick<Note, "shareId" | "folderId">): string {
  const vault = state.vaults.find(({ shareId }) => shareId === note.shareId);
  return vault ? placeName(vault, state.contents[note.shareId]?.folders ?? [], note.folderId) : "";
}

/** The notes to go on with: the ones opened last, then the ones changed last. */
export function lastNotes(state: AppState, limit: number): Note[] {
  const changed = allNotes(state)
    .filter((note) => note.local !== "draft")
    .sort((a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : 0));
  const opened = state.recent.map((id) => changed.find((note) => note.id === id)).filter((note) => note !== undefined);
  return [...new Set([...opened, ...changed])].slice(0, limit);
}

export const findNote = (state: AppState, id: string): Note | undefined => allNotes(state).find((note) => note.id === id);

/** The notes Proton does not have as they are here. */
export const unsavedNotes = (state: AppState): Note[] => allNotes(state).filter((note) => note.local && note.local !== "draft");

/** The notes with fields or files Proton does not have as they are here. */
export const waitingNotes = (state: AppState): Note[] => allNotes(state).filter((note) => note.waiting);

/** The notes that are in some way not in Proton as they are here. */
export const notSentNotes = (state: AppState): Note[] => [...new Set([...unsavedNotes(state), ...movingNotes(state), ...waitingNotes(state)])];

/** Whether a note is in a vault that is gone from Proton, or not shared with this account any more: it stays only while it is not saved. */
export const isHomeless = ({ phase, vaults }: AppState, { shareId }: Note): boolean => phase === "ready" && !vaults.some((vault) => vault.shareId === shareId);

/** The notes not in Proton as they are here, and with nowhere to go. */
export const homelessNotes = (state: AppState): Note[] => notSentNotes(state).filter((note) => isHomeless(state, note));

/** The notes whose new folder Proton does not know yet; one still to be made goes into its folder at once. */
export const movingNotes = (state: AppState): Note[] => allNotes(state).filter((note) => note.moving && note.itemId);

/** The vaults and folders Proton does not have yet. */
export const localPlaces = (state: AppState): { vaults: Vault[]; folders: Folder[] } => ({
  vaults: state.vaults.filter((vault) => vault.local),
  folders: Object.values(state.contents).flatMap((content) => content.folders.filter((folder) => folder.local)),
});

/** How many notes, folders and vaults Proton does not have as they are here. */
export const countUnsaved = (state: AppState): number => {
  const { vaults, folders } = localPlaces(state);
  return notSentNotes(state).length + vaults.length + folders.length + state.changing.size;
};

/** The selected notes that are still in the open vault, in its order. */
export const selectedNotes = (state: AppState): Note[] => openContent(state).notes.filter((note) => state.selected.has(note.id));

export class Store {
  private state: AppState = { ...INITIAL_STATE };
  private readonly listeners = new Set<(state: AppState) => void>();
  private batches = 0;
  private isWaiting = false;

  get current(): AppState {
    return this.state;
  }

  set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    if (this.batches) this.isWaiting = true;
    else this.tell();
  }

  /** Makes many changes and tells about them once. */
  batch<T>(work: () => T): T {
    this.batches++;
    try {
      return work();
    } finally {
      if (--this.batches === 0 && this.isWaiting) {
        this.isWaiting = false;
        this.tell();
      }
    }
  }

  private tell(): void {
    for (const listener of this.listeners) listener(this.state);
  }

  subscribe(listener: (state: AppState) => void): void {
    this.listeners.add(listener);
  }
}
