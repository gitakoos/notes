import { ICONS } from "../icons";
import { last } from "../last";
import type { Folder, Vault } from "../pass/model";
import { sortFolders } from "../pass/sort";
import { childFolders, countNotes, folderPath } from "../pass/tree";
import { realId } from "../places";
import { settings } from "../settings";
import { isRead, openContent, openVault, type AppState } from "../state";
import { TEXT } from "../text";
import { likelyVaults, noteCount } from "../vaults";
import { AccountBar } from "./account-bar";
import type { Actions } from "./actions";
import { askButton } from "./ask-window";
import { button, el, icon, iconButton, nameTile, vaultTile } from "./dom";
import { dragRow, takeDragged } from "./drag";
import { Limits, Seen } from "./limits";
import { savingDot } from "./marks";
import { nameField, renameRow, startNaming } from "./naming";
import type { ContextMenu, MenuItem } from "./popover";
import { dropInto, folderItems, vaultItems, type NamingList } from "./prompts";
import { isInField, withMenu, withTools } from "./row-tools";
import { showTransfer } from "./transfer-dialog";

const MAX_VAULTS = 5;
const FOLDERS_STEP = 60;
const SKELETON_ROWS = 4;

export const skeletonRows = (): HTMLElement[] => Array.from({ length: SKELETON_ROWS }, () => el("div", "skeleton skel-row"));

/** The open vault: its name (a click lists the ones used last), the search, today's note, its folders as a tree, the vaults used last, the assistant, and how saving stands. */
export class Sidebar implements NamingList {
  readonly node: HTMLElement;
  private readonly vault: HTMLButtonElement;
  private readonly daily: HTMLButtonElement;
  private readonly tree = el("nav", "tree");
  private readonly folders = el("div", "tree-folders");
  private readonly vaults = el("div");
  private readonly account: AccountBar;
  private readonly transfer = button("side-button transfer-row", [], showTransfer);
  private readonly askRow: ReturnType<typeof askButton>;
  private readonly limits: Limits;
  readonly seen = new Seen();
  private state: AppState | null = null;
  /** The folder opened by the last drawing: what is in it comes down from it. */
  private opened: string | null = null;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
    openSearch: () => void,
    openAsk: () => void,
  ) {
    this.limits = new Limits(FOLDERS_STEP, redraw);
    this.vault = withMenu(button("vault-button", [], () => this.showVaults()), menu, () => this.vaultMenu(this.state?.vaultId ?? ""));
    const side = (label: string, glyph: string, keys: string, run: () => void): HTMLButtonElement => button("side-button", [icon(glyph), label, el("kbd", "", [keys])], run);
    this.daily = side(TEXT.dailyNote, ICONS.today, "Ctrl+D", () => actions.dailyNote());
    this.askRow = askButton(openAsk);
    const heading = el("div", "tree-head", [el("h2", "group-name", [TEXT.folders]), iconButton(TEXT.newFolder, ICONS.folderAdd, () => this.newFolder(this.state?.folderId ?? null))]);
    this.account = new AccountBar(actions);
    this.tree.addEventListener("contextmenu", (event) => {
      if (event.defaultPrevented || isInField(event)) return;
      event.preventDefault();
      const newVault = { label: TEXT.newVault, icon: ICONS.add, run: () => this.newVault() };
      const newHere = [
        { label: TEXT.newNote, icon: ICONS.noteAdd, keys: "Ctrl+N", run: () => actions.newNote() },
        { label: TEXT.newFolder, icon: ICONS.folderAdd, run: () => this.newFolder(null) },
      ];
      menu.show(event.clientX, event.clientY, this.vaults.contains(event.target as Node) ? [newVault, { label: TEXT.allVaults, icon: ICONS.vaults, run: () => actions.chooseVault() }] : [...newHere, newVault]);
    });
    this.tree.append(heading, this.folders, this.vaults);
    this.node = el("aside", "sidebar", [this.vault, side(TEXT.search, ICONS.search, "Ctrl+K", openSearch), this.daily, this.tree, this.askRow.node, this.transfer, this.account.node]);
    this.node.setAttribute("data-tauri-drag-region", "");
  }

  render(state: AppState): void {
    const before = this.state;
    this.opened = before?.vaultId === state.vaultId ? ([...state.expanded].find((id) => !before.expanded.has(id)) ?? null) : null;
    this.state = state;
    const vault = openVault(state) ?? { name: "" };
    this.vault.dataset.vault = state.vaultId ?? "";
    this.vault.replaceChildren(vaultTile(vault), el("span", "vault-name", [vault.name]), icon(ICONS.chevronDown));
    this.daily.disabled = !isRead(state);
    this.askRow.sync();
    this.drawTransfer(state);
    this.account.render(state);
    if (!this.seen.isNew([openContent(state), state.contents, state.vaults, state.vaultId, state.folderId, state.expanded, state.changing, state.error, isRead(state)])) return;
    const focused = [...this.tree.querySelectorAll("button")].indexOf(document.activeElement as HTMLButtonElement);
    this.folders.replaceChildren(...this.folderRows(state));
    this.vaults.replaceChildren(...this.vaultRows(state));
    if (focused >= 0) this.tree.querySelectorAll("button")[focused]?.focus({ preventScroll: true });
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
    (parent ?? this.folders.firstElementChild)?.after(row);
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

  /** A row for the name of a new vault, first among the vaults. */
  private newVault(): void {
    const input = nameField("", TEXT.vaultName, (name) => {
      row.remove();
      if (name) this.actions.createVault(name);
      this.redraw();
    });
    const row = el("div", "tree-row", [el("div", "tree-name", [nameTile("+"), input])]);
    this.vaults.firstElementChild?.after(row);
    startNaming(input);
  }

  renameVault(target: string): void {
    const shareId = realId(target);
    const vault = this.state?.vaults.find((one) => one.shareId === shareId);
    if (!vault) return;
    const save = (name: string): void => this.actions.changeVault(shareId, { name });
    if (shareId !== this.state?.vaultId) return renameRow(this.vaults.querySelector(`[data-id="${shareId}"]`), vault.name, TEXT.vaultName, save, this.redraw);
    const input = nameField(vault.name, TEXT.vaultName, (name) => {
      field.replaceWith(this.vault);
      if (name) save(name);
      this.redraw();
    });
    const field = el("div", "vault-button", [vaultTile(vault), input]);
    this.vault.replaceWith(field);
    startNaming(input);
  }

  /** What changes a vault: the open one, or one of the others. */
  vaultMenu(shareId: string): MenuItem[] {
    const vault = this.state?.vaults.find((one) => one.shareId === shareId);
    return vault ? vaultItems(this.actions, vault, noteCount(this.state!, shareId) ?? 0, this.menu, () => this.renameVault(shareId)) : [];
  }

  private showVaults(): void {
    const { state } = this;
    if (!state) return;
    const vaults: MenuItem[] = likelyVaults(state, last().recentVaults, MAX_VAULTS).map((vault) => ({
      label: vault.name,
      lead: vaultTile(vault),
      hint: String(noteCount(state, vault.shareId) ?? ""),
      current: vault.shareId === state.vaultId,
      run: () => this.actions.openVault(vault.shareId),
    }));
    this.menu.toggleUnder(
      this.vault,
      [
        ...vaults,
        { label: TEXT.allVaults, icon: ICONS.vaults, hint: String(state.vaults.length), divider: true, run: () => this.actions.chooseVault() },
        { label: TEXT.newVault, icon: ICONS.add, run: () => this.newVault() },
      ],
      "wide",
    );
  }

  /** The other vaults, the ones used last first, and the way to all of them when there are more. */
  private vaultRows(state: AppState): HTMLElement[] {
    const others = likelyVaults(state, last().recentVaults, MAX_VAULTS + 1).filter(({ shareId }) => shareId !== state.vaultId).slice(0, MAX_VAULTS);
    const row = (vault: Vault): HTMLElement => {
      const open = button("tree-name", [vaultTile(vault), el("span", "tree-label", [vault.name])], () => this.actions.openVault(vault.shareId));
      open.dataset.open = "";
      const dot = savingDot(state.changing.has(vault.shareId) ? "pending" : vault.local);
      const node = el("div", "tree-row", [open, dot, el("span", "tree-count", [String(noteCount(state, vault.shareId) ?? "")])]);
      node.dataset.id = node.dataset.vault = vault.shareId;
      return withTools(node, this.menu, [], () => this.vaultMenu(vault.shareId));
    };
    const all = el("div", "tree-row", [button("tree-name", [icon(ICONS.vaults), el("span", "tree-label", [TEXT.allVaults]), el("span", "tree-count", [String(state.vaults.length)])], () => this.actions.chooseVault())]);
    return [el("div", "tree-head", [el("h2", "group-name", [TEXT.vaults]), iconButton(TEXT.newVault, ICONS.add, () => this.newVault())]), ...others.map(row), ...(state.vaults.length > others.length + 1 ? [all] : [])];
  }

  private folderRows(state: AppState): HTMLElement[] {
    if (!isRead(state)) return state.error ? [] : skeletonRows();
    const { notes, folders } = openContent(state);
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
    const all = el("div", "tree-row", [button("tree-name", [icon(ICONS.note), el("span", "tree-label", [TEXT.allNotes]), el("span", "tree-count", [String(notes.length)])], () => this.actions.openFolder(null))]);
    all.classList.toggle("current", state.folderId === null);
    takeDragged(all, dropInto(this.actions, openContent(state), null));
    return [all, ...level(null, 0)];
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
    return withTools(row, this.menu, [{ label: TEXT.newNoteHere, icon: ICONS.add, run: () => this.actions.newNote(folder.id) }], () => folderItems(this.actions, folder, openContent(state), this.menu, this));
  }
}
