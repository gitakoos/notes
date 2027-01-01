import { message, notify, store } from "./app-store";
import { openKept } from "./keeping";
import { changeLast, last, readLast } from "./last";
import { moment } from "./moment";
import { listVaults, OfflineError, readAccount, readContent, SignedOutError } from "./pass/api";
import { changedElsewhere, mergeFolders, mergeNotes, mergeVaults } from "./pass/merge";
import type { ItemKind, Note, Vault, VaultContent } from "./pass/model";
import { isPhone } from "./phone";
import { goneFolders } from "./places";
import { isResting } from "./refusals";
import { changeSettings, settings } from "./settings";
import { keepOthers, saveAll, trashed } from "./saving";
import { countUnsaved, localPlaces, movingNotes, openNote, openPath, selectedNotes, unsavedNotes, waitingNotes } from "./state";
import { TEXT } from "./text";

const RECONNECT_MS = 60_000;
/** Coming back to the app after this long reads the open vault again. */
const STALE_MS = 5 * 60_000;
/** A vault that is opened again within this is not read again. */
const FRESH_MS = 60_000;
/** The vaults that are not open are read at the start only when their last reading is older: every one is a run of the CLI. */
const KNOWN_MS = 60 * 60_000;
/** How many vaults are read at the same time; a phone has room for one run of the CLI. */
const AT_ONCE = isPhone ? 1 : 3;
/** A message names this many vaults, and of more how many there are. */
const MAX_NAMED = 3;

const reading = new Map<string, Promise<boolean>>();
/** The vaults read since the app started; the others are shown as they were kept, without what is hidden in their fields. */
const readNow = new Set<string>();
/** The vaults Proton refused to give while others were read. */
const unread = new Set<string>();
let connecting: Promise<void> | null = null;
let connectedAt = -Infinity;

/** Whether a moment of the computer's clock was at most this long ago. One in the future says nothing: the clock was set back. */
const isWithin = (at: number | undefined, ms: number): boolean => at !== undefined && at <= Date.now() && Date.now() - at <= ms;

export const isReading = (shareId: string): boolean => reading.has(shareId);

/** Reads a vault's notes and folders and joins them with what is not saved yet; whether that worked. */
export function readVault(shareId: string): Promise<boolean> {
  const running = reading.get(shareId);
  if (running) return running;
  if (store.current.vaults.find((vault) => vault.shareId === shareId)?.local) return Promise.resolve(false);
  const next = readOnce(shareId).finally(() => {
    reading.delete(shareId);
    if (store.current.vaultId === shareId) store.set({ refreshing: false });
  });
  reading.set(shareId, next);
  return next;
}

/** Reads a vault that is opened, unless it was just read. */
export async function readIfOld(shareId: string): Promise<void> {
  const readAt = store.current.readAt[shareId];
  if (readNow.has(shareId) && !store.current.offline && isWithin(readAt, FRESH_MS)) store.set({ refreshedAt: readAt! });
  else await readVault(shareId);
}

/** What is known of vaults, for the assistant. The ones not read for a while are read first; what Proton does not give is left out. */
export async function readForAssistant(shareIds: readonly string[]): Promise<Record<string, VaultContent>> {
  const isKnown = (id: string): boolean => store.current.contents[id] !== undefined && (store.current.offline || (readNow.has(id) && isWithin(store.current.readAt[id], KNOWN_MS)));
  const waiting = shareIds.filter((id) => !isKnown(id));
  const next = async (): Promise<void> => {
    for (let id = waiting.shift(); id; id = waiting.shift()) if (!isResting()) await readVault(id);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
  const { contents } = store.current;
  return Object.fromEntries(shareIds.flatMap((id) => (contents[id] ? [[id, contents[id]]] : [])));
}

async function readOnce(shareId: string): Promise<boolean> {
  const isOpen = (): boolean => store.current.vaultId === shareId;
  if (isOpen()) store.set({ refreshing: true, error: "" });
  const startedAt = moment();
  try {
    const { kinds } = settings();
    const answer = await readContent(shareId, kinds);
    const isLeftOut = ({ kind }: Note): boolean => kind !== undefined && !(kinds.includes(kind) && settings().kinds.includes(kind)); // (it can be turned off meanwhile)
    const fresh = { ...answer, notes: answer.notes.filter((note) => !isLeftOut(note)) };
    const { contents } = store.current;
    const before = contents[shareId];
    const { notes: current = [], folders: known = [] } = before ?? {};
    const others = changedElsewhere(fresh.notes, current, startedAt);
    const folders = fresh.folders ? mergeFolders(fresh.folders, known, startedAt, goneFolders, new Set([...store.current.changing, ...fresh.unopened])) : known;
    const notes = mergeNotes(fresh.notes, current, startedAt, trashed, fresh.unopened, isLeftOut);
    const isSame = before !== undefined && notes === current && folders === known;
    store.set({
      ...(isSame ? {} : { contents: { ...contents, [shareId]: { folders, notes } } }),
      readAt: { ...store.current.readAt, [shareId]: Date.now() },
      offline: false,
    });
    keepOthers(others);
    readNow.add(shareId);
    if (isOpen()) {
      const folderId = openPath(store.current).at(-1)?.id ?? null;
      const selected = new Set(selectedNotes(store.current).filter((note) => !isPhone || note.folderId === folderId).map((note) => note.id));
      store.set({ refreshedAt: Date.now(), noteId: openNote(store.current)?.id ?? null, folderId, selected });
    }
    return true;
  } catch (error) {
    if (error instanceof SignedOutError) store.set({ phase: "login", offline: false });
    else if (error instanceof OfflineError && (store.current.contents[shareId] || !isOpen())) store.set({ offline: true });
    else if (!isOpen()) unread.add(shareId);
    else if (store.current.contents[shareId]) notify("error", `${TEXT.refreshFailed} ${message(error)}`);
    else store.set({ error: message(error), offline: error instanceof OfflineError });
    return false;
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

const isDue = ({ shareId, local }: Vault): boolean => !local && !readNow.has(shareId) && !(store.current.contents[shareId] && isWithin(store.current.readAt[shareId], KNOWN_MS));

/** Reads the vaults that are not open, a few at the same time. */
async function readOthers(vaults: readonly Vault[]): Promise<void> {
  const waiting = vaults.filter(isDue);
  const next = async (): Promise<void> => {
    for (let vault = waiting.shift(); vault; vault = waiting.shift()) {
      if (store.current.phase !== "ready" || store.current.offline || isResting()) return;
      if (!readNow.has(vault.shareId)) await readVault(vault.shareId);
    }
  };
  unread.clear();
  await Promise.all(Array.from({ length: AT_ONCE }, next));
  const names = store.current.vaults.filter(({ shareId }) => unread.has(shareId)).map(({ name }) => name);
  if (names.length) notify("error", `${TEXT.vaultsUnread} ${names.slice(0, MAX_NAMED).join(", ")}${names.length > MAX_NAMED ? ` (${names.length})` : ""}`);
}

async function connectOnce(): Promise<void> {
  try {
    const account = await readAccount();
    if (account.id !== store.current.account?.id) {
      changeLast({ account: account.id });
      await openKept(account);
    } else store.set({ account });
    const startedAt = moment();
    const listed = await listVaults();
    const vaults = mergeVaults(listed.vaults, store.current.vaults, startedAt, new Set([...store.current.changing, ...listed.unopened]));
    const { contents, vaultId } = store.current;
    const here = new Set(vaults.map((vault) => vault.shareId));
    const isAllHere = Object.keys(contents).every((shareId) => here.has(shareId));
    const homeless = new Set([...unsavedNotes(store.current), ...waitingNotes(store.current)].filter((note) => !here.has(note.shareId)));
    const open = vaults.find((vault) => vault.shareId === (vaultId ?? (store.current.phase === "loading" ? last().vault : null)));
    store.set({
      phase: "ready",
      signingIn: null,
      offline: false,
      indexing: new Set(vaults.filter((vault) => !vault.local && !contents[vault.shareId]).map((vault) => vault.shareId)),
      vaults,
      contents: isAllHere ? contents : Object.fromEntries(
        Object.entries(contents)
          .map(([shareId, content]) => [shareId, here.has(shareId) ? content : { folders: [], notes: content.notes.filter((note) => homeless.has(note)) }] as const)
          .filter(([shareId, { notes }]) => here.has(shareId) || notes.length),
      ),
      vaultId: open?.shareId ?? null,
    });
    if (open) await readVault(open.shareId);
    void saveAll();
    await readOthers(vaults);
    connectedAt = Date.now();
  } catch (error) {
    if (store.current.signingIn === "browser") return;
    if (error instanceof SignedOutError) store.set({ phase: "login", signingIn: null, offline: false });
    else if (store.current.vaults.length) {
      const offline = error instanceof OfflineError;
      store.set({ phase: "ready", signingIn: null, offline });
      if (!offline) {
        notify("error", `${TEXT.refreshFailed} ${message(error)}`);
        void saveAll();
      }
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
  store.set({ readAt: {} });
  await connect();
  const { vaultId, vaults, offline } = store.current;
  const isAllRead = !offline && vaults.every((vault) => vault.local || readNow.has(vault.shareId));
  store.set({ refreshing: vaultId !== null && isReading(vaultId), ...(vaultId === null && isAllRead ? { refreshedAt: Date.now() } : {}) });
}

const isSaved = (note: Note): boolean => !note.local && !note.moving && !note.waiting;

/** Shows other kinds of items beside the notes. The ones not wanted any more go from this device at once, except what Proton does not have yet. */
export function showKinds(kinds: readonly ItemKind[]): void {
  const isMore = kinds.some((kind) => !settings().kinds.includes(kind));
  changeSettings({ kinds });
  const contents = Object.entries(store.current.contents).map(([shareId, content]) => {
    const notes = content.notes.filter((note) => !note.kind || kinds.includes(note.kind) || !isSaved(note));
    return [shareId, notes.length === content.notes.length ? content : { ...content, notes }] as const;
  });
  store.set({ contents: Object.fromEntries(contents) });
  if (isMore) void Promise.allSettled(reading.values()).then(readAll); // (one on its way does not have them)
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
  const { phase, offline, vaultId, readAt } = store.current;
  if (phase !== "ready") return;
  if (offline || !isWithin(vaultId ? readAt[vaultId] : connectedAt, STALE_MS)) void connect();
  else if (countUnsaved(store.current)) void saveAll();
}

/** Goes on with what stopped when Proton could not be reached. */
async function goOn(): Promise<void> {
  await connecting;
  if (store.current.offline || store.current.phase !== "ready") return;
  const { vaults, folders } = localPlaces(store.current);
  const waits = unsavedNotes(store.current).some((note) => note.local === "dirty") || movingNotes(store.current).length > 0 || waitingNotes(store.current).length > 0 || vaults.length > 0 || folders.length > 0;
  if (store.current.vaults.some(isDue)) await connect();
  else if (waits) await saveAll();
}

/** Tries again by itself while Proton cannot be reached, and goes on with what waited when it can be, or when the rest after too many requests is over. */
export function watchConnection(): void {
  let wasOffline = store.current.offline;
  let wasResting = false;
  store.subscribe(({ offline }) => {
    const isBack = wasOffline && !offline;
    wasOffline = offline;
    if (isBack) void goOn();
  });
  window.addEventListener("online", () => void connect());
  window.addEventListener("offline", () => {
    if (store.current.phase === "ready") store.set({ offline: true });
  });
  setInterval(() => {
    if (store.current.offline) void connect();
    else if (wasResting && !isResting()) void goOn();
    wasResting = isResting();
  }, RECONNECT_MS);
}
