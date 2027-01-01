import { ICONS } from "../icons";
import { last } from "../last";
import type { Folder, Vault } from "../pass/model";
import { sortFolders } from "../pass/sort";
import { childFolders, countNotes, folderPath } from "../pass/tree";
import { realId } from "../places";
import { settings } from "../settings";
import { canWrite, isRead, openContent, openVault, type AppState } from "../state";
import { TEXT } from "../text";
import { noteCount, shownVaults, switchVaults } from "../vaults";
import { AccountBar } from "./account-bar";
import type { Actions } from "./actions";
import { askButton } from "./ask-window";
import { button, el, icon, iconButton, nameTile, vaultTile } from "./dom";
import { dragRow, takeDragged } from "./drag";
import { Limits, Seen } from "./limits";
import { savingDot } from "./marks";
import { nameField, renameRow, startNaming } from "./naming";
import { countTo, foldAway, roll, rollTo, unfold } from "./motion";
import type { ContextMenu, MenuItem } from "./popover";
import { dropInto, folderItems, vaultItems, type NamingList } from "./prompts";
import { isInField, withMenu, withTools } from "./row-tools";
import { showTransfer } from "./transfer-window";
import { movesWindow } from "./window-drag";

const MAX_VAULTS = 12;
const FOLDERS_STEP = 60;
const SKELETON_ROWS = 4;

const allTile = (): HTMLElement => el("span", "tile", [icon(ICONS.vaults)]);

export const skeletonRows = (): HTMLElement[] => Array.from({ length: SKELETON_ROWS }, () => el("div", "skeleton skel-row"));

/** The open vault: its name (a click lists the others), the home page, the search, today's note, its folders as a tree, the assistant, and how saving stands. On the home page there are no folders. */
export class Sidebar implements NamingList {
  readonly node: HTMLElement;
  private readonly vault: HTMLButtonElement;
  private readonly daily: HTMLButtonElement;
  private readonly home: HTMLButtonElement;
  private readonly tile = roll("vault-tile", allTile());
  private readonly name = roll("vault-name", el("span", "", [TEXT.allVaults]));
  private readonly tree = el("nav", "tree");
  /** All that is there only in a vault. */
  private readonly inside: HTMLElement;
  private readonly top = el("div");
  private readonly folders = el("div", "tree-folders");
  private readonly fold = el("div", "fold", [this.folders]);
  private readonly account: AccountBar;
  private readonly transfer = button("side-button transfer-row", [], showTransfer);
  private readonly askRow: ReturnType<typeof askButton>;
  private readonly limits: Limits;
  readonly seen = new Seen();
  private state: AppState | null = null;
  /** The vault the button at the top shows, and how it looks. */
  private shown = "";
  /** The folder opened by the last drawing: what is in it comes down from it. */
  private opened: string | null = null;

  private readonly addFolder = iconButton(TEXT.newFolder, ICONS.folderAdd, () => this.newFolder(this.state?.folderId ?? null));

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
    openSearch: () => void,
    openAsk: () => void,
  ) {
    this.limits = new Limits(FOLDERS_STEP, redraw);
    this.vault = withMenu(button("vault-button", [this.tile, this.name, icon(ICONS.chevronDown)], () => this.showVaults()), menu, () => (this.state?.vaultId ? this.vaultMenu(this.state.vaultId) : [{ label: TEXT.newVault, icon: ICONS.add, run: () => this.newVault() }]));
    const side = (label: string, glyph: string, keys: string, run: () => void): HTMLButtonElement => button("side-button", [icon(glyph), label, keys ? el("kbd", "", [keys]) : null], run);
    this.home = side(TEXT.home, ICONS.home, "", () => actions.chooseVault());
    this.daily = side(TEXT.dailyNote, ICONS.today, "Ctrl+D", () => actions.dailyNote());
    this.askRow = askButton(openAsk);
    const heading = el("div", "tree-head", [el("h2", "group-name", [TEXT.folders]), this.addFolder]);
    this.account = new AccountBar(actions);
    this.tree.addEventListener("contextmenu", (event) => {
      if (event.defaultPrevented || isInField(event)) return;
      event.preventDefault();
      if (!this.state?.vaultId || !canWrite(this.state, this.state.vaultId)) return;
      menu.show(event.clientX, event.clientY, [
        { label: TEXT.newNote, icon: ICONS.noteAdd, keys: "Ctrl+N", run: () => actions.newNote() },
        { label: TEXT.newFolder, icon: ICONS.folderAdd, run: () => this.newFolder(null) },
      ]);
    });
    this.inside = el("div", "fold", [el("div", "", [heading, this.top, this.fold])]);
    this.inside.hidden = true;
    this.tree.append(this.inside);
    this.node = el("aside", "sidebar", [this.vault, this.home, side(TEXT.search, ICONS.search, "Ctrl+K", openSearch), this.daily, this.tree, this.askRow.node, this.transfer, this.account.node]);
    movesWindow(this.node, "all");
  }

  render(state: AppState): void {
    const before = this.state;
    this.opened = before?.vaultId === state.vaultId ? ([...state.expanded].find((id) => !before.expanded.has(id)) ?? null) : null;
    this.state = state;
    this.drawVault(state, before);
    this.addFolder.hidden = !canWrite(state, state.vaultId);
    this.home.classList.toggle("current", !state.vaultId);
    if (state.vaultId) this.home.removeAttribute("aria-current");
    else this.home.setAttribute("aria-current", "page");
    this.daily.disabled = state.vaultId !== null && !isRead(state);
    this.askRow.sync();
    this.drawTransfer(state);
    this.account.render(state);
    if (!this.seen.isNew([openContent(state), state.vaultId, state.folderId, state.expanded, state.changing, state.error, isRead(state)])) return;
    const focused = [...this.tree.querySelectorAll("button:not(.is-folding-out *)")].indexOf(document.activeElement as HTMLButtonElement);
    this.drawFolders(state, before);
    if (focused >= 0) this.tree.querySelectorAll<HTMLElement>("button:not(.is-folding-out *)")[focused]?.focus({ preventScroll: true });
  }

  /** Another vault rolls in where the last one stood. */
  private drawVault(state: AppState, before: AppState | null): void {
    const vault = openVault(state);
    const look = JSON.stringify([state.vaultId, vault?.name, vault?.icon, vault?.color]);
    if (look === this.shown) return;
    this.shown = look;
    this.vault.dataset.vault = state.vaultId ?? "";
    const tile = vault ? vaultTile(vault) : allTile();
    const name = el("span", "", [vault?.name ?? TEXT.allVaults]);
    if (!before || realId(before.vaultId) === state.vaultId) {
      this.tile.replaceChildren(tile);
      this.name.replaceChildren(name);
      return;
    }
    rollTo(this.tile, tile, !state.vaultId);
    rollTo(this.name, name, !state.vaultId);
  }

  /** The folders of the last vault fold up, and the ones of this vault open in their place. */
  private drawFolders(state: AppState, before: AppState | null): void {
    const isOther = before !== null && realId(before.vaultId) !== state.vaultId;
    const count = Number(this.top.querySelector(".tree-count")?.textContent) || 0;
    if (isOther && !state.vaultId) foldAway(this.inside);
    else if (isOther && before.vaultId) foldAway(this.fold);
    this.inside.hidden = !state.vaultId;
    if (!state.vaultId) return;
    this.top.replaceChildren(this.allRow(state));
    this.folders.replaceChildren(...this.folderRows(state));
    if (isOther) unfold(before.vaultId ? this.fold : this.inside);
    else if (before && !isRead(before) && isRead(state)) unfold(this.fold);
    if (isRead(state)) countTo(this.top.querySelector(".tree-count")!, before?.vaultId ? count : 0, openContent(state).notes.length);
  }

  private drawTransfer({ transfer }: AppState): void {
    this.transfer.hidden = !transfer;
    if (!transfer) return;
    this.transfer.replaceChildren(icon(transfer.isOver ? ICONS.check : ICONS.importNotes), el("span", "tree-label", [transfer.title]), el("span", "transfer-part-done", [transfer.isOver ? "" : `${Math.floor(transfer.part * 100)}%`]));
  }

  rename(target: string): void {
    const id = realId(target);
    const folder = this.state && openContent(this.state).folders.find((f) => f.id === id);
    if (!folder) return;
    this.unfoldTo(id);
    renameRow(this.rowOf(id), folder.name, TEXT.folderName, (name) => this.actions.renameFolder(id, name), this.redraw);
  }

  newFolder(target: string | null): void {
    if (!this.state || !isRead(this.state)) return;
    const parentId = realId(target);
    if (parentId) {
      this.unfoldTo(parentId);
      if (!this.state.expanded.has(parentId)) this.actions.toggleFolder(parentId);
    }
    const parent = parentId ? this.rowOf(parentId) : null;
    const input = nameField("", TEXT.folderName, (name) => {
      row.remove();
      if (name) this.actions.createFolder(parentId, name);
      this.redraw();
    });
    const row = el("div", "tree-row", [el("div", "tree-name", [icon(ICONS.folder), input])]);
    row.style.setProperty("--depth", String(parent ? Number(parent.style.getPropertyValue("--depth")) + 1 : 0));
    if (parent) parent.after(row);
    else this.folders.prepend(row);
    startNaming(input);
  }

  /** Opens the folders above one that is out of sight. */
  private unfoldTo(id: string): void {
    const { state } = this;
    if (!state) return;
    for (const above of folderPath(openContent(state).folders, id).slice(0, -1)) if (!state.expanded.has(above.id)) this.actions.toggleFolder(above.id);
  }

  private rowOf(id: string): HTMLElement | null {
    return this.folders.querySelector(`[data-id="${id}"]`);
  }

  /** The name of a vault is typed in the place of the open one's. */
  private nameVault(tile: HTMLElement, name: string, save: (name: string) => void): void {
    const input = nameField(name, TEXT.vaultName, (typed) => {
      field.replaceWith(this.vault);
      if (typed) save(typed);
      this.redraw();
    });
    const field = el("div", "vault-button", [tile, input]);
    this.vault.replaceWith(field);
    startNaming(input);
  }

  private newVault(): void {
    this.nameVault(nameTile("+"), "", (name) => this.actions.createVault(name));
  }

  private renameVault(vault: Vault): void {
    this.nameVault(vaultTile(vault), vault.name, (name) => this.actions.changeVault(vault.shareId, { name }));
  }

  /** What changes the open vault. */
  vaultMenu(shareId: string): MenuItem[] {
    const vault = this.state?.vaults.find((one) => one.shareId === shareId);
    return vault ? vaultItems(this.actions, vault, noteCount(this.state!, shareId) ?? 0, this.menu, () => this.renameVault(vault)) : [];
  }

  /** Asks which vault something new goes to, under the button that shows the open one. */
  askVault(question: string, vaults: readonly MenuItem[]): void {
    this.menu.askUnder(this.vault, question, vaults);
  }

  private showVaults(): void {
    const { state } = this;
    if (!state) return;
    const vaults: MenuItem[] = switchVaults(state, settings(), last().recentVaults, MAX_VAULTS).map((vault) => ({
      label: vault.name,
      lead: vaultTile(vault),
      hint: String(noteCount(state, vault.shareId) ?? ""),
      current: vault.shareId === state.vaultId,
      run: () => this.actions.openVault(vault.shareId),
    }));
    const shown = shownVaults(state, settings(), []).length;
    const hasMore = shown > vaults.length;
    this.menu.toggleUnder(
      this.vault,
      [
        ...vaults,
        ...(hasMore ? [{ label: TEXT.allVaults, icon: ICONS.vaults, hint: String(shown), divider: true, run: () => this.actions.chooseVault() }] : []),
        { label: TEXT.newVault, icon: ICONS.add, divider: !hasMore, run: () => this.newVault() },
      ],
      "wide",
    );
  }

  private folderRows(state: AppState): HTMLElement[] {
    if (!isRead(state)) return state.error ? [] : skeletonRows();
    const { folders } = openContent(state);
    const sort = settings().noteSort;
    const isShown = (folder: Folder): boolean => state.expanded.has(folder.id) || state.folderId === folder.id;
    const level = (parentId: string | null, depth: number): HTMLElement[] => {
      const inside = sortFolders(childFolders(folders, parentId), sort);
      return this.limits.rows(
        `${state.vaultId}/${parentId}`,
        inside,
        (folder) => [this.folderRow(folder, depth, state), ...(state.expanded.has(folder.id) ? this.unfold(folder.id, level(folder.id, depth + 1)) : [])],
        inside.reduce((last, folder, at) => (isShown(folder) ? at : last), -1),
      );
    };
    return level(null, 0);
  }

  private allRow(state: AppState): HTMLElement {
    const all = el("div", "tree-row", [button("tree-name", [icon(ICONS.note), el("span", "tree-label", [TEXT.allNotes]), el("span", "tree-count")], () => this.actions.openFolder(null))]);
    all.classList.toggle("current", state.folderId === null);
    if (isRead(state)) takeDragged(all, dropInto(this.actions, openContent(state), null));
    return all;
  }

  private unfold(folderId: string, rows: HTMLElement[]): HTMLElement[] {
    if (folderId === this.opened) for (const row of rows) row.classList.add("is-unfolding");
    return rows;
  }

  private folderRow(folder: Folder, depth: number, state: AppState): HTMLElement {
    const { notes, folders } = openContent(state);
    const isOpen = state.expanded.has(folder.id);
    const name = button("tree-name", [icon(ICONS.folder), el("span", "tree-label", [folder.name])], () => this.actions.openFolder(folder.id));
    name.dataset.open = "";
    const parts: HTMLElement[] = [name];
    if (childFolders(folders, folder.id).length) {
      const toggle = iconButton(TEXT.openFolder, isOpen ? ICONS.chevronDown : ICONS.chevronRight, () => this.actions.toggleFolder(folder.id), "tree-toggle");
      toggle.setAttribute("aria-expanded", String(isOpen));
      toggle.classList.toggle("is-turning", folder.id === this.opened);
      parts.push(toggle);
    }
    const dot = savingDot(state.changing.has(folder.id) ? "pending" : folder.local);
    const row = el("div", "tree-row", [...parts, dot, el("span", "tree-count", [String(countNotes(notes, folders, folder.id))])]);
    row.dataset.id = folder.id;
    row.classList.toggle("current", state.folderId === folder.id);
    row.style.setProperty("--depth", String(depth));
    takeDragged(row, { ...dropInto(this.actions, openContent(state), folder.id), linger: isOpen ? undefined : () => this.actions.toggleFolder(folder.id) });
    dragRow(row, () => ({ folder: folder.id, name: folder.name }));
    return withTools(row, this.menu, canWrite(state, state.vaultId) ? [{ label: TEXT.newNoteHere, icon: ICONS.add, run: () => this.actions.newNote(folder.id) }] : [], () => folderItems(this.actions, folder, openContent(state), this.menu, this));
  }
}
