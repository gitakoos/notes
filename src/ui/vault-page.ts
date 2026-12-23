import { ICONS } from "../icons";
import type { Vault } from "../pass/model";
import { changeSettings, settings } from "../settings";
import type { AppState } from "../state";
import { TEXT } from "../text";
import { findVaults, noteCount, sortVaults, vaultsWithNotes } from "../vaults";
import type { Actions } from "./actions";
import { button, el, icon, nameTile } from "./dom";
import { savingDot } from "./marks";
import { nameField, renameRow, startNaming } from "./naming";
import { skeletonRows } from "./place";
import type { ContextMenu, MenuItem } from "./popover";
import { vaultItems } from "./prompts";
import { withTools } from "./row-tools";
import { vaultSortTool } from "./sorting";
import { menuTool } from "./tool";

/** Choosing the vault to write in: a search, the order, only the ones with notes or all of them, and a new one. */
export class VaultPage {
  readonly node: HTMLElement;
  private readonly search = el("input", "search-input");
  private readonly count = el("p", "page-count");
  private readonly filter = el("div", "page-tools");
  private readonly list = el("div", "vault-list");
  private state: AppState | null = null;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
  ) {
    this.search.type = "search";
    this.search.placeholder = TEXT.findVault;
    this.search.setAttribute("aria-label", TEXT.findVault);
    this.search.addEventListener("input", () => this.draw());
    this.search.addEventListener("keydown", (event) => {
      if (event.key === "Enter") this.list.querySelector<HTMLElement>(".place-open")?.click();
      if (event.key !== "Escape" || !this.search.value) return;
      this.search.value = "";
      this.draw();
    });
    this.node = el("div", "picker", [
      el("div", "picker-head", [
        el("div", "page-head", [el("div", "page-name", [el("h1", "place-title", [TEXT.vaults]), this.count]), vaultSortTool(menu, () => this.draw()), this.filter]),
        el("div", "picker-tools", [el("label", "search-field", [icon(ICONS.search), this.search]), button("pill", [icon(ICONS.add), TEXT.newVault], () => this.create())]),
      ]),
      this.list,
    ]);
  }

  render(state: AppState): void {
    this.state = state;
    this.draw();
  }

  /** The page is opened again: the search is empty. */
  reset(): void {
    this.search.value = "";
  }

  focusSearch(): void {
    this.search.focus();
    this.search.select();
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
    if (state.phase === "loading") {
      this.count.textContent = "\u00a0";
      this.list.replaceChildren(...skeletonRows());
      return;
    }
    const query = this.search.value.trim();
    const some = vaultsWithNotes(state);
    const isFiltered = settings().onlyWithNotes && some.length > 0;
    const vaults = query ? findVaults(state.vaults, query) : isFiltered ? some : state.vaults;
    const total = state.vaults.length;
    this.count.textContent = `${vaults.length === total ? total : `${vaults.length} / ${total}`} ${total === 1 ? TEXT.oneVault : TEXT.vaultsCounted}`;
    this.filter.replaceChildren(menuTool(this.menu, TEXT.filter, ICONS.filter, () => this.filterItems(some.length, total), isFiltered && some.length < total ? TEXT.withNotes : ""));
    const { vaultSort, recentVaults } = settings();
    const rows = sortVaults(state, vaults, vaultSort, recentVaults).map((vault) => this.row(vault, state));
    this.list.replaceChildren(...(rows.length ? rows : [el("p", "hint", [total ? TEXT.noMatch : TEXT.noVaults])]));
  }

  private filterItems(withNotes: number, total: number): MenuItem[] {
    const choose = (onlyWithNotes: boolean) => (): void => {
      changeSettings({ onlyWithNotes });
      this.draw();
    };
    const { onlyWithNotes } = settings();
    return [
      { label: TEXT.withNotes, hint: String(withNotes), checked: onlyWithNotes, run: choose(true) },
      { label: TEXT.all, hint: String(total), checked: !onlyWithNotes, run: choose(false) },
    ];
  }

  private row(vault: Vault, state: AppState): HTMLElement {
    const open = button("place-open", [nameTile(vault.name), el("span", "row-title", [vault.name]), savingDot(vault.local), el("span", "row-meta", [String(noteCount(state, vault.shareId) ?? "")])], () => this.actions.openVault(vault.shareId));
    open.dataset.open = "";
    const row = el("div", "place-row", [open]);
    if (vault.local !== "failed") return row;
    const rename = (): void => renameRow(row, vault.name, TEXT.vaultName, (name) => this.actions.renameVault(vault.shareId, name), this.redraw);
    return withTools(row, this.menu, [{ label: TEXT.retry, icon: ICONS.refresh, run: () => this.actions.retryPlace(vault.shareId) }], () => vaultItems(this.actions, vault, noteCount(state, vault.shareId) ?? 0, rename));
  }
}
