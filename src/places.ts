import { findFolder, message, notify, patchFolder, patchVault, setFolders, store, tellAway, uploadedFolder, uploadedVault } from "./app-store";
import { inBackground, track } from "./background";
import { keepNow } from "./keeping";
import { changeLast, last } from "./last";
import { moment } from "./moment";
import { changeVault as sendVault, createFolder, createVault, deleteFolder, listVaults, moveFolder as sendMove, readContent, renameFolder } from "./pass/api";
import { byName, type Folder, type Vault, type VaultChange, type VaultContent } from "./pass/model";
import { canMoveFolder, folderPath } from "./pass/tree";
import { localPlaces } from "./state";
import { TEXT } from "./text";
import { undo } from "./undoing";

type Sent = NonNullable<Vault["sent"]>;
type FolderChange = Pick<Folder, "name" | "parentId">;

const NOTHING: VaultContent = { notes: [], folders: [] };

const running = new Map<string, Promise<string>>();
/** The ids of the folders deleted here, so a reading that started earlier does not bring them back. */
export const goneFolders = new Set<string>();
/** A folder as Proton has it, while changes made to it here are on their way, and how many are. */
const changing = new Map<string, { known: FolderChange; count: number }>();
/** A vault as Proton has it, and what was changed of it here since the last change was sent. */
const lookChanges = new Map<string, { known: Vault; next: VaultChange }>();
/** Changes of folders go one after the other: a move can depend on the one before it. */
let lastChange: Promise<unknown> = Promise.resolve();
/** Proton's ids of the places made here, by the ids they had until then. */
const realIds = new Map<string, string>();

const showChanging = (): void => store.set({ changing: new Set([...changing.keys(), ...lookChanges.keys()]) });

/** The id a place has now; what was opened or typed before Proton answered still has the old one. */
export const realId = <T extends string | null>(id: T): T => (id === null ? id : ((realIds.get(id) as T | undefined) ?? id));

/** The id of a place until Proton gives it one. */
const newPlaceId = (): string => `new-${crypto.randomUUID()}`;

/** Makes one place at a time under an id, marks it when that fails, and tries again later when Proton could not be reached. */
function make(id: string, isFirst: boolean, mark: (local: "pending" | "failed", problem?: string) => void, work: () => Promise<string>): Promise<string> {
  const earlier = running.get(id);
  if (earlier) return earlier;
  const job = track(
    work()
      .catch((error) => {
        mark("failed", message(error));
        if (isFirst) notify("error", `${TEXT.placeFailed} ${message(error)}`);
        tellAway(error);
        throw error;
      })
      .finally(() => running.delete(id)),
  );
  running.set(id, job);
  mark("pending");
  return job;
}

/** The id Proton has for a vault, after making it when it is only here. */
function vaultReady(id: string): Promise<string> {
  const vault = store.current.vaults.find((v) => v.shareId === id);
  if (!vault?.local) return Promise.resolve(realId(id));
  return make(id, vault.local !== "failed", (local, problem) => patchVault(id, { local, problem }), async () => {
    const made = await makeVault(vault);
    moveVault(id, made);
    uploadedVault("made", made);
    return made.shareId;
  });
}

/** Makes a vault in Proton, unless it is there already from an earlier try. */
async function makeVault({ shareId: id, name, sent: earlier }: Vault): Promise<Vault> {
  const find = async (sent: Sent): Promise<Vault | undefined> => (await listVaults()).vaults.find((v) => v.name === sent.name && !sent.known.includes(v.shareId));
  const there = earlier && (await find(earlier));
  if (there) return there;
  const sent = { name, known: earlier?.known ?? store.current.vaults.map((v) => v.shareId) };
  patchVault(id, { sent });
  await keepNow();
  const shareId = await createVault(name);
  const made = shareId ? { name, shareId } : await find(sent);
  if (!made) throw new Error(TEXT.noAnswer);
  return made;
}

/** Gives a vault made here its Proton id, everywhere, joins it with what was already read of it, and catches up with what was changed of it meanwhile. */
function moveVault(id: string, made: Vault): void {
  const { shareId } = made;
  realIds.set(id, shareId);
  const { vaults, contents, vaultId, madeHere, assistantVaults } = store.current;
  const { [id]: content = NOTHING, [shareId]: read = NOTHING, ...others } = contents;
  const { vault, recentVaults } = last();
  changeLast({ vault: vault === id ? shareId : vault, recentVaults: recentVaults.map((v) => (v === id ? shareId : v)) });
  store.set({
    vaults: vaults.filter((v) => v.shareId !== shareId).map((v) => (v.shareId === id ? { ...lookOf(v), shareId, savedAt: moment() } : v)).sort(byName),
    contents: { ...others, [shareId]: { folders: [...content.folders, ...read.folders].sort(byName), notes: [...content.notes.map((note) => ({ ...note, shareId })), ...read.notes] } },
    vaultId: vaultId === id ? shareId : vaultId,
    madeHere: new Set([...madeHere, shareId]),
    assistantVaults: assistantVaults === "all" ? "all" : assistantVaults.map((v) => (v === id ? shareId : v)),
  });
  const now = vaults.find((v) => v.shareId === id);
  if (now) sendLook(made, changeBetween(made, now));
}

/** The ids Proton has for a vault and a folder in it, after making what is only here. A folder that is gone gives the top of the vault. */
export async function placeReady(vault: string, folderId: string | null): Promise<{ shareId: string; folderId: string | null }> {
  const shareId = await vaultReady(vault);
  if (folderId === null) return { shareId, folderId };
  const real = realIds.get(folderId);
  if (real) return { shareId, folderId: real };
  const folder = findFolder(folderId)?.folder;
  if (!folder?.local) return { shareId, folderId: folder ? folderId : null };
  const made = await make(folderId, folder.local !== "failed", (local, problem) => patchFolder(folderId, { local, problem }), async () => {
    const parent = await placeReady(shareId, folder.parentId);
    const made = await makeFolder(shareId, parent.folderId, folder);
    await settleFolder(shareId, folderId, made);
    uploadedFolder("made", shareId, made);
    return made.id;
  });
  return { shareId, folderId: made };
}

/** Makes a folder in Proton, unless it is there already from an earlier try. */
async function makeFolder(shareId: string, parentId: string | null, { id, name, sent: earlier }: Folder): Promise<Folder> {
  const find = async (sent: Sent): Promise<Folder | undefined> => (await readContent(shareId, [])).folders?.find((f) => f.name === sent.name && f.parentId === (sent.parentId === undefined ? parentId : sent.parentId) && !sent.known.includes(f.id));
  const there = earlier && (await find(earlier));
  if (there) return there;
  const sent = { name, parentId, known: earlier?.known ?? (store.current.contents[shareId]?.folders ?? []).map((f) => f.id) };
  patchFolder(id, { sent });
  await keepNow();
  const newId = await createFolder(shareId, parentId, name);
  const made = newId ? { id: newId, name, parentId } : await find(sent);
  if (!made) throw new Error(TEXT.noAnswer);
  return made;
}

/** Gives a folder made here its Proton id, and catches up with what was done to it meanwhile. */
async function settleFolder(shareId: string, localId: string, { id, name, parentId }: Folder): Promise<void> {
  realIds.set(localId, id);
  const now = findFolder(localId)?.folder;
  if (!now) {
    goneFolders.add(id);
    await deleteFolder(shareId, id);
    return;
  }
  const { contents, folderId, expanded } = store.current;
  const content = contents[shareId]!;
  store.set({
    contents: {
      ...contents,
      [shareId]: {
        folders: content.folders.filter((f) => f.id !== id).map((f) => (f.id === localId ? { id, name: f.name, parentId: realId(f.parentId), savedAt: moment() } : { ...f, parentId: realId(f.parentId) })),
        notes: content.notes.map((note) => (note.folderId === localId ? { ...note, folderId: id } : note)),
      },
    },
    folderId: realId(folderId),
    expanded: new Set([...expanded].map(realId)),
  });
  if (now.name !== name) sendChange(shareId, id, { name, parentId }, { name: now.name });
  if (realId(now.parentId) !== parentId) sendChange(shareId, id, { name, parentId }, { parentId: now.parentId });
}

/** Makes a vault that is shown at once, and gives the id it has until Proton gives it one. */
export function addVault(name: string): string {
  const shareId = newPlaceId();
  const { vaults, contents, madeHere } = store.current;
  store.set({ vaults: [...vaults, { name, shareId, local: "pending" as const }].sort(byName), contents: { ...contents, [shareId]: { notes: [], folders: [] } }, madeHere: new Set([...madeHere, shareId]) });
  void retryPlace(shareId);
  return shareId;
}

/** Makes a folder that is shown at once. */
export function addFolder(shareId: string, parentId: string | null, name: string): string {
  const id = newPlaceId();
  setFolders(realId(shareId), (folders) => [...folders, { id, name, parentId: realId(parentId), local: "pending" as const }].sort(byName));
  void retryPlace(id);
  return id;
}

/** Puts a folder back where Proton has it, or at the top while that place is inside the folder itself. */
function putBack(id: string, parentId: string | null): void {
  const { folders } = store.current.contents[findFolder(id)!.shareId]!;
  patchFolder(id, { parentId: folderPath(folders, parentId).some((folder) => folder.id === id) ? null : parentId });
}

/** Tells Proton a change of a folder already shown, and puts back what Proton has when it refuses it. */
function sendChange(shareId: string, id: string, known: FolderChange, change: Partial<FolderChange>): void {
  const state = changing.get(id) ?? { known, count: 0 };
  state.count++;
  changing.set(id, state);
  showChanging();
  const before = lastChange;
  const { name, parentId } = change;
  lastChange = inBackground(async () => {
    await before;
    try {
      if (name !== undefined) await renameFolder(shareId, id, name);
      if (parentId !== undefined) await sendMove(shareId, id, (await placeReady(shareId, parentId)).folderId);
      Object.assign(state.known, change);
      patchFolder(id, { savedAt: moment() });
      uploadedFolder(name === undefined ? "moved" : "renamed", shareId, { id, ...state.known });
    } catch (error) {
      const now = findFolder(id)?.folder;
      undo(shareId, () => {
        if (now && name !== undefined && now.name === name) patchFolder(id, { name: state.known.name });
        if (now && parentId !== undefined && realId(now.parentId) === realId(parentId)) putBack(id, realId(state.known.parentId));
      });
      tellAway(error);
      notify("error", `${name === undefined ? TEXT.moveFailed : TEXT.renameFailed} ${message(error)}`);
    } finally {
      if (!--state.count) changing.delete(id);
      showChanging();
    }
  }, true);
}

function changeFolder(folderId: string, change: Partial<FolderChange>): void {
  const id = realId(folderId);
  const here = findFolder(id);
  if (!here) return;
  const { name, parentId, local } = here.folder;
  patchFolder(id, change);
  if (!local) sendChange(here.shareId, id, { name, parentId }, change);
}

/** Shows a folder's new name at once and puts the old one back when Proton refuses it. */
export function nameFolder(folderId: string, name: string): void {
  if (findFolder(realId(folderId))?.folder.name !== name) changeFolder(folderId, { name });
}

/** Puts a folder with everything in it into another one, or at the top of the vault; it goes back when Proton refuses it. */
export function moveFolder(folderId: string, target: string | null): void {
  const id = realId(folderId);
  const parentId = realId(target);
  const here = findFolder(id);
  if (here && canMoveFolder(store.current.contents[here.shareId]!.folders, id, parentId)) changeFolder(id, { parentId });
}

/** Takes an empty folder away at once and puts it back when Proton refuses it. */
export function dropFolder(folderId: string): void {
  const id = realId(folderId);
  const here = findFolder(id);
  if (!here) return;
  setFolders(here.shareId, (folders) => folders.filter((folder) => folder.id !== id));
  if (here.folder.local) return;
  goneFolders.add(id);
  const before = lastChange;
  lastChange = inBackground(async () => {
    await before;
    await deleteFolder(here.shareId, id);
    uploadedFolder("deleted", here.shareId, here.folder);
  }, true).then(
    () => notify("ok", TEXT.folderDeleted),
    (error) => {
      goneFolders.delete(id);
      setFolders(here.shareId, (folders) => [...folders, here.folder].sort(byName));
      tellAway(error);
      notify("error", `${TEXT.trashFailed} ${message(error)}`);
    },
  );
}

const lookOf = ({ name, icon, color }: Vault): VaultChange & { name: string } => ({ name, ...(icon && { icon }), ...(color && { color }) });

/** What has to change of a vault to look like another one. */
const changeBetween = (from: Vault, to: Vault): VaultChange => Object.fromEntries(Object.entries(lookOf(to)).filter(([key, value]) => from[key as keyof VaultChange] !== value));

/** Tells Proton what was changed of a vault: what changes while an answer is on its way goes together after it. Puts back what Proton has when it refuses. */
function sendLook(vault: Vault, change: VaultChange): void {
  if (!Object.keys(change).length) return;
  const { shareId } = vault;
  const running = lookChanges.get(shareId);
  if (running) return void Object.assign(running.next, change);
  const state = { known: vault, next: change };
  lookChanges.set(shareId, state);
  showChanging();
  void inBackground(async () => {
    while (Object.keys(state.next).length) {
      const sent = state.next;
      state.next = {};
      try {
        await sendVault(shareId, sent);
        state.known = { ...state.known, ...sent };
        patchVault(shareId, { savedAt: moment() });
        uploadedVault(sent.name === undefined ? "changed" : "renamed", state.known);
      } catch (error) {
        const { name, icon, color } = state.known;
        const refused = Object.keys(sent).filter((key) => !(key in state.next));
        patchVault(shareId, Object.fromEntries(Object.entries({ name, icon, color }).filter(([key]) => refused.includes(key))));
        tellAway(error);
        notify("error", `${TEXT.vaultFailed} ${message(error)}`);
      }
    }
    lookChanges.delete(shareId);
    showChanging();
  }, true);
}

/** Shows a vault's new name, icon or colour at once; one Proton refused before is tried again. */
export function changeVault(id: string, change: VaultChange): void {
  const shareId = realId(id);
  const vault = store.current.vaults.find((v) => v.shareId === shareId);
  if (!vault) return;
  patchVault(shareId, change);
  if (!vault.local) sendLook(vault, changeBetween(vault, { ...vault, ...change }));
  else if (vault.local === "failed" && change.name) void retryPlace(shareId);
}

/** Forgets a vault Proton refused, with everything in it. */
export function dropVault(shareId: string): void {
  const { vaults, contents } = store.current;
  const { [shareId]: _, ...others } = contents;
  store.set({ vaults: vaults.filter((vault) => vault.shareId !== shareId), contents: others });
}

/** Tries a vault or a folder that is only here again; whether Proton has it now. */
export async function retryPlace(id: string): Promise<boolean> {
  const here = findFolder(id);
  return (here ? placeReady(here.shareId, id) : vaultReady(id)).then(
    () => true,
    () => false,
  );
}

/** Tries every place that is only here again; what fails keeps its mark. */
export async function retryPlaces(): Promise<void> {
  const { vaults, folders } = localPlaces(store.current);
  for (const vault of vaults) await retryPlace(vault.shareId);
  for (const folder of folders) if (findFolder(folder.id)) await retryPlace(folder.id);
}
