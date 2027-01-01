import { counted } from "./format";
import { fold } from "./pass/search";
import type { Vault } from "./pass/model";
import { sortNamed, type Sort, type VaultOrder } from "./pass/sort";
import type { Settings } from "./settings";
import type { AppState } from "./state";
import { TEXT } from "./text";

/** How many notes a vault has, or null while it was not read yet. */
export const noteCount = (state: AppState, shareId: string): number | null => state.contents[shareId]?.notes.length ?? null;

/** What stands under the name of a vault: how many notes it has, and that it is shared only to be looked at. */
export const vaultWords = ({ access }: Vault, count: number | null): string =>
  [count === null ? "" : counted(count, TEXT.oneNote, TEXT.notesCounted), access === "view" ? TEXT.viewOnly : ""].filter(Boolean).join(" · ");

/** How far the first reading of the vaults is, or null when it is over. */
export const readingProgress = ({ indexing, contents, vaults }: AppState): { done: number; total: number } | null =>
  indexing.size ? { done: vaults.filter(({ shareId }) => contents[shareId] !== undefined).length, total: vaults.length } : null;

/** Whether a vault is listed among the ones with notes: also when it was not read yet, or was just made here. While the vaults are read none of them leaves the list. */
const hasNotes = (state: AppState, vault: Vault): boolean => state.indexing.has(vault.shareId) || noteCount(state, vault.shareId) !== 0 || vault.local !== undefined || state.madeHere.has(vault.shareId);

export const vaultsWithNotes = (state: AppState): Vault[] => state.vaults.filter((vault) => hasNotes(state, vault));

/** The vaults with every word of the query in their name. */
export function findVaults(vaults: readonly Vault[], query: string): Vault[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return vaults.filter((vault) => words.every((word) => fold(vault.name).includes(word)));
}

export function sortVaults(state: AppState, vaults: readonly Vault[], { by, asc }: Sort<VaultOrder>, recentIds: readonly string[]): Vault[] {
  const usedLast = (vault: Vault): number => {
    const at = recentIds.indexOf(vault.shareId);
    return at < 0 ? -recentIds.length : -at;
  };
  return sortNamed(vaults, asc, by === "name" ? null : by === "notes" ? (vault) => (state.indexing.has(vault.shareId) ? 0 : (noteCount(state, vault.shareId) ?? 0)) : usedLast);
}

/** The few vaults worth a click: the ones opened last, then the ones with notes, then the rest. */
export function likelyVaults(state: AppState, recentIds: readonly string[], limit: number): Vault[] {
  const recent = recentIds.map((id) => state.vaults.find((vault) => vault.shareId === id)).filter((vault) => vault !== undefined);
  return [...new Set([...recent, ...vaultsWithNotes(state), ...state.vaults])].slice(0, limit);
}

/** The few vaults to switch to from a menu: the likely ones among those the lists show, and the open one even when it is empty. */
export function switchVaults(state: AppState, settings: Pick<Settings, "onlyWithNotes" | "vaultSort">, recentIds: readonly string[], limit: number): Vault[] {
  const shown = new Set(shownVaults(state, settings, recentIds));
  return likelyVaults(state, recentIds, Infinity).filter((vault) => shown.has(vault) || vault.shareId === state.vaultId).slice(0, limit);
}

/** The vaults a list shows, in the order chosen in the settings: only the ones with notes when that is chosen and there are some. */
export function shownVaults(state: AppState, { onlyWithNotes, vaultSort }: Pick<Settings, "onlyWithNotes" | "vaultSort">, recentIds: readonly string[]): Vault[] {
  const some = vaultsWithNotes(state);
  return sortVaults(state, onlyWithNotes && some.length ? some : state.vaults, vaultSort, recentIds);
}
