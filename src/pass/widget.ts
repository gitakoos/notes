import type { Errand } from "./api";
import type { Folder, Vault, VaultContent } from "./model";
import { folderPath } from "./tree";

/** Whether today's note can be written where the widget says: "unset" when it has no place or that is gone, "unread" before the vault is read. */
export function placeState({ shareId, folderId }: Pick<Errand, "shareId" | "folderId">, vaults: readonly Vault[], contents: Readonly<Record<string, VaultContent>>): "unset" | "unread" | "ready" {
  if (!shareId || !vaults.some((vault) => vault.shareId === shareId)) return "unset";
  const content = contents[shareId];
  if (!content) return "unread";
  return !folderId || content.folders.some((folder) => folder.id === folderId) ? "ready" : "unset";
}

/** The name of a place as the widget shows it. */
export const placeName = (vault: Vault, folders: readonly Folder[], folderId: string | null): string => [vault.name, ...folderPath(folders, folderId).map((folder) => folder.name)].join(" › ");
