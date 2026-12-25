import { message, notify, store } from "./app-store";
import { openKept } from "./keeping";
import { changeLast, last, readLast } from "./last";
import { listVaults, OfflineError, readAccount, readContent, SignedOutError } from "./pass/api";
import { changedElsewhere, mergeFolders, mergeNotes, mergeVaults } from "./pass/merge";
import { isPhone } from "./phone";
import { goneFolders } from "./places";
import { keepOthers, saveAll, trashed } from "./saving";
import { countUnsaved, openNote, openPath, selectedNotes, unsavedNotes } from "./state";
import { TEXT } from "./text";

const RECONNECT_MS = 60_000;
/** Coming back to the app after this long reads the open vault again. */
const STALE_MS = 5 * 60_000;

const reading = new Map<string, Promise<void>>();
/** The vaults read since the app started; the others are shown as they were kept. */
const readNow = new Set<string>();
let connecting: Promise<void> | null = null;

export const isReading = (shareId: string): boolean => reading.has(shareId);

/** Reads a vault's notes and folders and joins them with what is not saved yet. */
export function readVault(shareId: string): Promise<void> {
  const running = reading.get(shareId);
  if (running) return running;
  if (store.current.vaults.find((vault) => vault.shareId === shareId)?.local) return Promise.resolve();
  const next = readOnce(shareId).finally(() => {
    reading.delete(shareId);
    if (store.current.vaultId === shareId) store.set({ refreshing: false });
  });
  reading.set(shareId, next);
  return next;
}

/** Reads a vault after something was changed in it, also when an earlier reading is still on its way. */
export async function readAgain(shareId: string): Promise<void> {
  await reading.get(shareId);
  await readVault(shareId);
}

async function readOnce(shareId: string): Promise<void> {
  const isOpen = (): boolean => store.current.vaultId === shareId;
  if (isOpen()) store.set({ refreshing: true, error: "" });
  const startedAt = Date.now();
  try {
    const fresh = await readContent(shareId);
    const { contents } = store.current;
    const { notes: current = [], folders = [] } = contents[shareId] ?? {};
    const others = changedElsewhere(fresh.notes, current, startedAt);
    store.set({
      contents: { ...contents, [shareId]: { folders: mergeFolders(fresh.folders, folders, startedAt, goneFolders, store.current.changing), notes: mergeNotes(fresh.notes, current, startedAt, trashed) } },
      offline: false,
    });
    keepOthers(others);
    readNow.add(shareId);
    if (isOpen()) {
      const folderId = openPath(store.current).at(-1)?.id ?? null;
      const selected = new Set(selectedNotes(store.current).filter((note) => !isPhone || note.folderId === folderId).map((note) => note.id));
      store.set({ refreshedAt: Date.now(), noteId: openNote(store.current)?.id ?? null, folderId, selected });
    }
  } catch (error) {
    if (error instanceof SignedOutError) store.set({ phase: "login", offline: false });
    else if (error instanceof OfflineError && store.current.contents[shareId]) store.set({ offline: true });
    else if (isOpen() && store.current.contents[shareId]) notify("error", `${TEXT.refreshFailed} ${message(error)}`);
    else if (isOpen()) store.set({ error: message(error) });
  }
}

/** Signs in to what the CLI has, reads the vaults, then saves what is still waiting. Not while the browser signs in: a call that finds nobody signed in would end that. */
export async function connect(): Promise<void> {
  if (store.current.signingIn === "browser") return;
  connecting ??= connectOnce().finally(() => (connecting = null));
  await connecting;
}

/** Connects after a sign-in: what was asked before it can only say that nobody is signed in. */
export async function connectSignedIn(): Promise<void> {
  store.set({ signingIn: "done" });
  await connecting;
  store.set({ signingIn: "done" });
  await connect();
}

async function connectOnce(): Promise<void> {
  try {
    const account = await readAccount();
    if (account.id !== store.current.account?.id) {
      changeLast({ account: account.id });
      await openKept(account);
    } else store.set({ account });
    const startedAt = Date.now();
    const listed = await listVaults();
    const vaults = mergeVaults(listed, store.current.vaults, startedAt);
    const { contents, vaultId } = store.current;
    const here = new Set(vaults.map((vault) => vault.shareId));
    const homeless = new Set(unsavedNotes(store.current).filter((note) => !here.has(note.shareId)));
    const open = vaults.find((vault) => vault.shareId === (vaultId ?? (store.current.phase === "loading" ? last().vault : null)));
    store.set({
      phase: "ready",
      signingIn: null,
      offline: false,
      indexing: new Set(vaults.filter((vault) => !vault.local && !contents[vault.shareId]).map((vault) => vault.shareId)),
      vaults,
      contents: Object.fromEntries(
        Object.entries(contents)
          .map(([shareId, content]) => [shareId, here.has(shareId) ? content : { folders: [], notes: content.notes.filter((note) => homeless.has(note)) }] as const)
          .filter(([shareId, { notes }]) => here.has(shareId) || notes.length),
      ),
      vaultId: open?.shareId ?? null,
    });
    if (open) await readVault(open.shareId);
    for (const vault of vaults) {
      if (store.current.phase !== "ready") return;
      if (!vault.local && !readNow.has(vault.shareId)) await readVault(vault.shareId);
    }
    void saveAll();
  } catch (error) {
    if (store.current.signingIn === "browser") return;
    if (error instanceof SignedOutError) store.set({ phase: "login", signingIn: null, offline: false });
    else if (store.current.vaults.length) {
      const offline = error instanceof OfflineError;
      store.set({ phase: "ready", signingIn: null, offline });
      if (!offline) notify("error", `${TEXT.refreshFailed} ${message(error)}`);
    }
    else store.set({ phase: "error", signingIn: null, error: message(error) });
  } finally {
    if (store.current.indexing.size) store.set({ indexing: new Set() });
  }
}

/** Reads the list of the vaults and all that is in them again, after a reading that is still on its way. */
export async function readAll(): Promise<void> {
  store.set({ refreshing: true });
  await connecting;
  readNow.clear();
  await connect();
  const { vaultId, vaults, offline } = store.current;
  const isAllRead = !offline && vaults.every((vault) => vault.local || readNow.has(vault.shareId));
  store.set({ refreshing: vaultId !== null && isReading(vaultId), ...(vaultId === null && isAllRead ? { refreshedAt: Date.now() } : {}) });
}

/** Shows what was kept of the last account at once, then connects. */
export async function start(): Promise<void> {
  if (!last().account) await readLast();
  const { account } = last();
  try {
    if (account && !store.current.account) await openKept({ id: account, name: "" });
  } catch (error) {
    store.set({ phase: "error", error: message(error) });
    return;
  }
  await connect();
}

/** Back on the screen of a phone: Android cut the network meanwhile, so what waits goes now, and an old reading is done again. */
export function catchUp(): void {
  const { phase, offline, refreshedAt } = store.current;
  if (phase === "ready" && (offline || countUnsaved(store.current) || Date.now() - (refreshedAt ?? 0) > STALE_MS)) void connect();
}

/** Tries again by itself while Proton cannot be reached. */
export function watchConnection(): void {
  window.addEventListener("online", () => void connect());
  window.addEventListener("offline", () => {
    if (store.current.phase === "ready") store.set({ offline: true });
  });
  setInterval(() => {
    if (store.current.offline) void connect();
  }, RECONNECT_MS);
}
