import { message, notify, store } from "./app-store";
import { localStore } from "./pass/api";
import type { Account } from "./pass/model";
import { packSnapshot, unpackSnapshot } from "./pass/snapshot";
import { settings } from "./settings";
import type { AppState } from "./state";
import { TEXT } from "./text";

/** What changed is written to the encrypted copy this soon, so a crash loses at most the last words. */
const WRITE_PAUSE_MS = 700;

let keeping: Account | null = null;
let written: AppState | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let writing: Promise<unknown> = Promise.resolve();

const changed = (a: AppState, b: AppState | null): boolean => !b || a.contents !== b.contents || a.vaults !== b.vaults || a.recent !== b.recent;

/** Writes the encrypted copy now if something changed; false when it cannot be written. */
export function keepNow(): Promise<boolean> {
  clearTimeout(timer);
  timer = undefined;
  const run = async (): Promise<boolean> => {
    const state = store.current;
    if (!keeping || !changed(state, written)) return keeping !== null && !state.keepError;
    try {
      await localStore.write(keeping.id, packSnapshot({ account: keeping, vaults: state.vaults, contents: state.contents, recent: [...state.recent] }));
      written = state;
      if (state.keepError) store.set({ keepError: "" });
      return true;
    } catch (error) {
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

/** Turns to an account: shows what was kept of it and keeps it from now on. A copy that cannot be read is set aside first; when that fails too, nothing is written over it. Without the keyring it throws and the copy stays: it is fine, only its key is missing. */
export async function openKept(account: Account): Promise<void> {
  await keepNow();
  keeping = null;
  let keepError = "";
  let kept = null;
  try {
    kept = unpackSnapshot(await localStore.read(account.id));
  } catch (unreadable) {
    if (message(unreadable) === TEXT.noKeyring) throw unreadable;
    try {
      await localStore.setAside(account.id);
      notify("error", TEXT.keptSetAside);
    } catch (error) {
      keepError = message(error);
    }
  }
  const vaults = kept?.vaults ?? [];
  const last = vaults.find((vault) => vault.shareId === settings().vault)?.shareId ?? null;
  store.set({
    account: account.name ? account : (kept?.account ?? account),
    vaults,
    contents: kept?.contents ?? {},
    recent: kept?.recent ?? [],
    keepError,
    vaultId: last,
    folderId: null,
    noteId: null,
    files: {},
    ...(vaults.length ? { phase: "ready" as const } : {}),
  });
  written = store.current;
  if (!keepError) keeping = store.current.account;
}

/** Deletes the encrypted copy of the account (after signing out). */
export async function forgetKept(): Promise<void> {
  const account = keeping;
  keeping = null;
  clearTimeout(timer);
  await writing;
  if (account) await localStore.clear(account.id);
}
