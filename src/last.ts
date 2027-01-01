import { localStore } from "./pass/api";

/** Where the app was left: the account and its vaults. It says whose notes these are, so it is kept encrypted, not with the settings. */
export interface Last {
  account: string | null;
  vault: string | null;
  /** The vaults opened last, the newest first. */
  recentVaults: readonly string[];
  /** The notes in tabs. */
  tabs: readonly string[];
}

const FILE = "last";
const MAX_RECENT_VAULTS = 20;
const NOTHING: Last = { account: null, vault: null, recentVaults: [], tabs: [] };

let current = NOTHING;
let writing: Promise<unknown> = Promise.resolve();

export const last = (): Last => current;

const strings = (list: unknown): string[] => (Array.isArray(list) ? list.filter((id) => typeof id === "string") : []);

export function parseLast(json: string | null): Last {
  const { account, vault, recentVaults, tabs } = (JSON.parse(json ?? "{}") as Partial<Record<keyof Last, unknown>> | null) ?? {};
  return {
    account: typeof account === "string" ? account : null,
    vault: typeof vault === "string" ? vault : null,
    recentVaults: strings(recentVaults),
    tabs: strings(tabs),
  };
}

/** Reads it when the app starts; without it the app only opens on the list of vaults. */
export async function readLast(): Promise<void> {
  current = await localStore.read(FILE).then(({ whole }) => parseLast(whole)).catch(() => current);
}

export function changeLast(change: Partial<Last>): void {
  current = { ...current, ...change };
  const json = JSON.stringify(current);
  writing = writing.then(() => localStore.write(FILE, "whole", json)).catch(() => undefined);
}

/** Remembers the vault that is open now, first of the ones opened last. */
export const rememberVault = (shareId: string): void => changeLast({ vault: shareId, recentVaults: [shareId, ...current.recentVaults.filter((id) => id !== shareId)].slice(0, MAX_RECENT_VAULTS) });

/** Deletes it (after signing out). */
export async function forgetLast(): Promise<void> {
  current = NOTHING;
  await writing;
  await localStore.clear(FILE);
}
