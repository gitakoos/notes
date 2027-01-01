import { message, notify, store } from "./app-store";
import { last } from "./last";
import { localStore, seenStore, waitingStore } from "./pass/api";
import type { Account, Attachment } from "./pass/model";
import { packChanges, packSnapshot, unpackSnapshot, type Snapshot, type Unpacked } from "./pass/snapshot";
import { hasOldSecrets, waitingFiles } from "./pass/waiting";
import type { AppState, Files } from "./state";
import { TEXT } from "./text";

/** What changed is written to the encrypted copy this soon, so a crash loses at most the last words. */
const WRITE_PAUSE_MS = 700;
/** The changes are written beside the whole copy until they are this long, or this part of it: then all of it is written again. */
const MAX_CHANGES = { length: 200_000, part: 0.25 };
/** What the host says when the disk did not give the file: nothing is wrong with the copy itself. */
const NOT_OPENED = "the kept file did not open";

let keeping: Account | null = null;
let written: AppState | null = null;
/** What the whole copy on the disk has, and how long it is. */
let whole: (NonNullable<Unpacked["whole"]> & { length: number }) | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let writing: Promise<unknown> = Promise.resolve();

const changed = (a: AppState, b: AppState | null): boolean => !b || a.contents !== b.contents || a.vaults !== b.vaults || a.recent !== b.recent || a.uploads !== b.uploads || a.readAt !== b.readAt || a.files !== b.files || a.assistantVaults !== b.assistantVaults;

/** The lists of files that are known, of the notes that still have some. */
const knownFiles = (files: Readonly<Record<string, Files>>, contents: AppState["contents"]): Record<string, Attachment[]> =>
  Object.fromEntries(
    Object.values(contents)
      .flatMap(({ notes }) => notes)
      .flatMap(({ id, hasFiles }) => (hasFiles && Array.isArray(files[id]) ? [[id, files[id]]] : [])),
  );

async function write(account: Account, { vaults, contents, recent, uploads, readAt, files, assistantVaults }: AppState): Promise<void> {
  const now: Snapshot = { account, vaults, contents, recent: [...recent], uploads: [...uploads], readAt, files: knownFiles(files, contents), assistantVaults: assistantVaults === "all" ? "all" : [...assistantVaults] };
  // (a hidden value Proton has now must not stay in the whole copy)
  if (whole && !hasOldSecrets(whole.contents, contents)) {
    const changes = packChanges(now, whole.contents, whole.stamp);
    if (changes.length <= Math.max(MAX_CHANGES.length, whole.length * MAX_CHANGES.part)) return localStore.write(account.id, "changes", changes);
  }
  const stamp = crypto.randomUUID();
  const all = packSnapshot(now, stamp);
  whole = null;
  await localStore.write(account.id, "whole", all);
  whole = { contents, stamp, length: all.length };
}

/** Writes the encrypted copy now if something changed; false when it cannot be written. */
export function keepNow(): Promise<boolean> {
  clearTimeout(timer);
  timer = undefined;
  const run = async (): Promise<boolean> => {
    const state = store.current;
    if (!keeping || !changed(state, written)) return keeping !== null && !state.keepError;
    try {
      await write(keeping, state);
      written = state;
      if (state.keepError) store.set({ keepError: "" });
      return true;
    } catch (error) {
      if (!state.keepError) notify("error", `${TEXT.keepFailed} ${message(error)}`);
      if (state.keepError !== message(error)) store.set({ keepError: message(error) });
      return false;
    }
  };
  const next = writing.then(run);
  writing = next;
  return next;
}

store.subscribe((state) => {
  if (keeping && timer === undefined && changed(state, written)) timer = setTimeout(() => void keepNow(), WRITE_PAUSE_MS);
});

/** Turns to an account: shows what was kept of it and keeps it from now on. A copy that cannot be read is set aside first; when that fails too, nothing is written over it. Without the keyring, or when the disk does not give the file, it throws and the copy stays: nothing is wrong with it. */
export async function openKept(account: Account): Promise<void> {
  await keepNow();
  keeping = null;
  let keepError = "";
  let kept: Snapshot | null = null;
  let known: Snapshot["files"] = {};
  whole = null;
  try {
    const files = await localStore.read(account.id);
    const unpacked = unpackSnapshot(files.whole, files.changes);
    kept = unpacked?.snapshot ?? null;
    whole = unpacked?.whole ? { ...unpacked.whole, length: files.whole!.length } : null;
    const waiting = Object.values(kept?.contents ?? {}).flatMap(({ notes }) => notes.flatMap(waitingFiles));
    await waitingStore.keepOnly(account.id, waiting.map(({ id }) => id)).catch(() => undefined);
    known = knownFiles(kept?.files ?? {}, kept?.contents ?? {});
    await seenStore.keepOnly(account.id, Object.values(known).flatMap((files) => files.map(({ id }) => id))).catch(() => undefined);
  } catch (unreadable) {
    if (message(unreadable) === TEXT.noKeyring || String(unreadable).startsWith(NOT_OPENED)) throw unreadable;
    try {
      await localStore.setAside(account.id);
      notify("error", TEXT.keptSetAside);
    } catch (error) {
      keepError = message(error);
    }
  }
  const vaults = kept?.vaults ?? [];
  const open = vaults.find((vault) => vault.shareId === last().vault)?.shareId ?? null;
  store.set({
    account: account.name ? account : (kept?.account ?? account),
    vaults,
    contents: kept?.contents ?? {},
    recent: kept?.recent ?? [],
    uploads: kept?.uploads ?? [],
    readAt: kept?.readAt ?? {},
    keepError,
    vaultId: open,
    folderId: null,
    noteId: null,
    tabs: last().tabs,
    files: known,
    assistantVaults: kept?.assistantVaults ?? [],
    ...(vaults.length ? { phase: "ready" as const } : {}),
  });
  written = store.current;
  if (!keepError) keeping = store.current.account;
}

/** Deletes the encrypted copy of the account (after signing out). */
export async function forgetKept(): Promise<void> {
  const { account } = store.current;
  keeping = null;
  clearTimeout(timer);
  await writing;
  if (account) await localStore.clear(account.id);
}
