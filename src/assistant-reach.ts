import { store } from "./app-store";
import type { Reach } from "./assistant/worker";
import { last } from "./last";
import type { Vault } from "./pass/model";
import { settings } from "./settings";
import type { AppState } from "./state";
import { likelyVaults } from "./vaults";

/** The vaults the user chose for the assistant; one that was shared or made later only counts with "all". */
export const chosenVaults = ({ vaults, assistantVaults }: Pick<AppState, "vaults" | "assistantVaults">): Vault[] => (assistantVaults === "all" ? vaults : vaults.filter(({ shareId }) => assistantVaults.includes(shareId)));

/** Whether the assistant can work anywhere on its own. */
export const isAtWork = (): boolean => Object.values(settings().assistant.rights).some(Boolean) && chosenVaults(store.current).length > 0;

/** What the assistant may do and where, at the moment. */
export function reachNow(): Reach {
  const { rights, asks } = settings().assistant;
  const { vaults, vaultId, folderId, noteId } = store.current;
  const likely = likelyVaults(store.current, last().recentVaults, Infinity).filter(({ access }) => access !== "view");
  const open = likely.filter(({ shareId }) => shareId === vaultId);
  return {
    rights,
    asks,
    vaults: chosenVaults(store.current),
    others: [...new Set([...open, ...likely, ...vaults.filter(({ access }) => access !== "view")])],
    open: vaultId ? { shareId: vaultId, folderId, noteId } : null,
  };
}
