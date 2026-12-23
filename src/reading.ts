import { message, notify, store } from "./app-store";
import { openKept } from "./keeping";
import { listVaults, OfflineError, readAccount, readContent, SignedOutError } from "./pass/api";
import { mergeFolders, mergeNotes, mergeVaults } from "./pass/merge";
import { goneFolders } from "./places";
import { saveAll, trashed } from "./saving";
import { changeSettings, settings } from "./settings";
import { countUnsaved, openNote, openPath, unsavedNotes } from "./state";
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
    store.set({
      contents: { ...contents, [shareId]: { folders: mergeFolders(fresh.folders, folders, startedAt, goneFolders, store.current.changing), notes: mergeNotes(fresh.notes, current, startedAt, trashed) } },
      offline: false,
    });
    readNow.add(shareId);
    if (isOpen()) store.set({ refreshedAt: Date.now(), noteId: openNote(store.current)?.id ?? null, folderId: openPath(store.current).at(-1)?.id ?? null });
  } catch (error) {
    if (error instanceof SignedOutError) store.set({ phase: "login" });
    else if (error instanceof OfflineError && store.current.contents[shareId]) store.set({ offline: true });
    else if (isOpen() && store.current.contents[shareId]) notify("error", `${TEXT.refreshFailed} ${message(error)}`);
    else if (isOpen()) store.set({ error: message(error) });
  }
}

/** Signs in to what the CLI has, reads the vaults, then saves what is still waiting. */
export function connect(): Promise<void> {
  connecting ??= connectOnce().finally(() => (connecting = null));
  return connecting;
}

async function connectOnce(): Promise<void> {
  try {
    const account = await readAccount();
    if (account.id !== store.current.account?.id) {
      changeSettings({ account: account.id });
      await openKept(account);
    } else store.set({ account });
    const startedAt = Date.now();
    const listed = await listVaults();
    const vaults = mergeVaults(listed, store.current.vaults, startedAt);
    const { contents, vaultId } = store.current;
    const here = new Set([...vaults.map((vault) => vault.shareId), ...unsavedNotes(store.current).map((note) => note.shareId)]);
    const open = vaults.find((vault) => vault.shareId === (vaultId ?? (store.current.phase === "loading" ? settings().vault : null)));
    store.set({
      phase: "ready",
      signingIn: false,
      offline: false,
      vaults,
      contents: Object.fromEntries(Object.entries(contents).filter(([shareId]) => here.has(shareId))),
      vaultId: open?.shareId ?? null,
    });
    if (open) await readVault(open.shareId);
    for (const vault of vaults) if (!vault.local && !readNow.has(vault.shareId)) await readVault(vault.shareId);
    void saveAll();
  } catch (error) {
    if (error instanceof SignedOutError) store.set({ phase: "login", signingIn: false });
    else if (store.current.vaults.length) store.set({ phase: "ready", signingIn: false, offline: true });
    else store.set({ phase: "error", signingIn: false, error: message(error) });
  }
}

/** Shows what was kept of the last account at once, then connects. */
export async function start(): Promise<void> {
  const { account } = settings();
  if (account && !store.current.account) {
    await openKept({ id: account, name: "" });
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
  setInterval(() => {
    if (store.current.offline) void connect();
  }, RECONNECT_MS);
}
