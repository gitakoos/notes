import { ICONS } from "../icons";
import { last } from "../last";
import type { Vault } from "../pass/model";
import { changeSettings, settings } from "../settings";
import type { AppState } from "../state";
import { TEXT } from "../text";
import { noteCount, readingProgress, shownVaults, vaultsWithNotes } from "../vaults";
import type { Actions } from "./actions";
import { button, el, iconButton, nameTile, vaultTile } from "./dom";
import { savingDot } from "./marks";
import { nameField, renameRow, startNaming } from "./naming";
import type { ContextMenu, MenuItem } from "./popover";
import { vaultItems } from "./prompts";
import { withTools } from "./row-tools";
import { vaultSortItem } from "./sorting";

/** All vaults on a phone; a menu has the order, the empty ones and a new one. */
export class VaultPage {
  readonly node: HTMLElement;
  private readonly count = el("p", "page-count");
  /** How far the first reading of the notes is. */
  private readonly progress = el("div", "progress");
  private readonly list = el("div", "vault-list group-rows");
  private state: AppState | null = null;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
  ) {
    const more = iconButton(TEXT.more, ICONS.more, () => menu.toggleUnder(more, this.menuItems()));
    this.node = el("div", "picker", [el("div", "picker-head", [el("div", "page-head", [el("div", "page-name", [el("h1", "place-title", [TEXT.vaults]), this.count]), more]), this.progress]), this.list]);
  }

  private menuItems(): MenuItem[] {
    const { state } = this;
    if (!state) return [];
    const some = vaultsWithNotes(state).length;
    const { onlyWithNotes } = settings();
    const showEmpty = { label: onlyWithNotes ? TEXT.showEmptyVaults : TEXT.hideEmptyVaults, icon: ICONS.filter, run: () => this.showOnlyWithNotes(!onlyWithNotes) };
    return [{ label: TEXT.newVault, icon: ICONS.add, run: () => this.create() }, vaultSortItem(this.menu, () => this.draw()), ...(some > 0 && some < state.vaults.length ? [showEmpty] : [])];
  }

  private showOnlyWithNotes(onlyWithNotes: boolean): void {
    changeSettings({ onlyWithNotes });
    this.draw();
  }

  render(state: AppState): void {
    this.state = state;
    this.draw();
  }

  /** A row for the new vault's name, first in the list. */
  create(): void {
    const input = nameField("", TEXT.vaultName, (name) => {
      row.remove();
      if (name) this.actions.createVault(name);
      this.redraw();
    });
    const row = el("div", "place-row", [el("div", "place-open", [nameTile("+"), input])]);
    this.list.prepend(row);
    startNaming(input);
  }

  private draw(): void {
    const { state } = this;
    if (!state) return;
    const vaults = shownVaults(state, settings(), last().recentVaults);
    const progress = readingProgress(state);
    this.showProgress(progress ? progress.done / progress.total : null);
    this.count.hidden = !progress;
    this.count.textContent = progress ? `${TEXT.readingNotes} ${progress.done} / ${progress.total}` : "";
    const rows = vaults.map((vault) => this.row(vault, state));
    this.list.replaceChildren(...(rows.length ? rows : [el("p", "hint", [TEXT.noVaults])]));
  }

  /** The line starts from nothing at each reading, and fades out full. */
  private showProgress(done: number | null): void {
    if (done !== null && !this.progress.classList.contains("is-on")) {
      this.progress.style.setProperty("--done", "0");
      void this.progress.offsetWidth;
    }
    this.progress.classList.toggle("is-on", done !== null);
    this.progress.style.setProperty("--done", String(done ?? 1));
  }

  private row(vault: Vault, state: AppState): HTMLElement {
    const count = noteCount(state, vault.shareId);
    const open = button("place-open", [vaultTile(vault), el("span", "row-title", [vault.name]), savingDot(state.changing.has(vault.shareId) ? "pending" : vault.local), state.indexing.has(vault.shareId) && count === null ? el("span", "row-meta skeleton skel-count") : el("span", "row-meta", [String(count ?? "")])], () => this.actions.openVault(vault.shareId));
    open.dataset.open = "";
    const row = el("div", "place-row", [open]);
    row.dataset.id = row.dataset.vault = vault.shareId;
    const rename = (): void => renameRow(row, vault.name, TEXT.vaultName, (name) => this.actions.changeVault(vault.shareId, { name }), this.redraw);
    const retry = { label: TEXT.retry, icon: ICONS.refresh, run: () => this.actions.retryPlace(vault.shareId) };
    return withTools(row, this.menu, vault.local === "failed" ? [retry] : [], () => vaultItems(this.actions, vault, count ?? 0, this.menu, rename));
  }
}
