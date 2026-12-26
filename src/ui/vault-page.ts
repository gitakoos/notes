import { ICONS } from "../icons";
import { counted } from "../format";
import { last } from "../last";
import type { Vault } from "../pass/model";
import { isPhone } from "../phone";
import { changeSettings, settings } from "../settings";
import type { AppState } from "../state";
import { TEXT } from "../text";
import { findVaults, noteCount, readingProgress, shownVaults, sortVaults, vaultsWithNotes } from "../vaults";
import type { Actions } from "./actions";
import { button, el, icon, iconButton, nameTile, takeWordsAsTyped, vaultTile } from "./dom";
import { savingDot } from "./marks";
import { nameField, renameRow, startNaming } from "./naming";
import type { ContextMenu, MenuItem } from "./popover";
import { vaultItems } from "./prompts";
import { isInField, withTools } from "./row-tools";
import { vaultSortItem, vaultSortTool } from "./sorting";
import { menuTool } from "./tool";

/** Choosing the vault to write in: a search, the order, only the ones with notes or all of them, and a new one. On a phone a menu has all of that but the search. */
export class VaultPage {
  readonly node: HTMLElement;
  private readonly search = el("input", "search-input");
  private readonly count = el("p", "page-count");
  private readonly filter = el("div", "page-tools");
  /** How far the first reading of the notes is. */
  private readonly progress = el("div", "progress");
  private readonly list = el("div", isPhone ? "vault-list group-rows" : "vault-list");
  private readonly bringIn = button("pill", [], () => this.actions.importNotes());
  private state: AppState | null = null;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
  ) {
    this.search.type = "search";
    this.search.placeholder = TEXT.findVault;
    takeWordsAsTyped(this.search);
    this.search.setAttribute("aria-label", TEXT.findVault);
    this.search.addEventListener("input", () => this.draw());
    this.search.addEventListener("keydown", (event) => {
      if (event.key === "Enter") this.list.querySelector<HTMLElement>(".place-open")?.click();
      if (event.key !== "Escape" || !this.search.value) return;
      this.search.value = "";
      this.draw();
    });
    const more = iconButton(TEXT.more, ICONS.more, () => menu.toggleUnder(more, this.menuItems()));
    const tools = el("div", "picker-tools", [el("label", "search-field", [icon(ICONS.search), this.search]), vaultSortTool(menu, () => this.draw()), this.filter]);
    this.list.addEventListener("contextmenu", (event) => {
      if (event.defaultPrevented || isPhone || isInField(event)) return;
      event.preventDefault();
      menu.show(event.clientX, event.clientY, [
        { label: TEXT.newVault, icon: ICONS.add, run: () => this.create() },
        { label: TEXT.importNotes, icon: ICONS.importNotes, run: () => this.actions.importNotes() },
        { label: TEXT.refresh, icon: ICONS.refresh, keys: "F5", run: () => this.actions.reload(), divider: true },
      ]);
    });
    this.node = el("div", "picker", [
      el("div", "picker-head", [
        el("div", "page-head", [el("div", "page-name", [el("h1", "place-title", [TEXT.vaults]), this.count]), ...(isPhone ? [more] : [this.bringIn, button("pill", [icon(ICONS.add), TEXT.newVault], () => this.create())])]),
        !isPhone && tools,
        this.progress,
      ]),
      this.list,
    ]);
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
    const { transfer } = state;
    this.bringIn.replaceChildren(icon(ICONS.importNotes), !transfer ? TEXT.importNotes : transfer.isOver ? transfer.title : `${transfer.title} ${Math.floor(transfer.part * 100)}%`);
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
    const query = this.search.value.trim();
    const some = vaultsWithNotes(state);
    const isFiltered = settings().onlyWithNotes && some.length > 0;
    const { recentVaults } = last();
    const vaults = query ? sortVaults(state, findVaults(state.vaults, query), settings().vaultSort, recentVaults) : shownVaults(state, settings(), recentVaults);
    const total = state.vaults.length;
    const progress = readingProgress(state);
    this.showProgress(progress ? progress.done / progress.total : null);
    this.count.hidden = isPhone && !progress;
    this.count.textContent = progress ? `${TEXT.readingNotes} ${progress.done} / ${progress.total}` : `${vaults.length === total ? "" : `${vaults.length} / `}${counted(total, TEXT.oneVault, TEXT.vaultsCounted)}`;
    this.filter.replaceChildren(menuTool(this.menu, TEXT.filter, ICONS.filter, () => this.filterItems(some.length, total), isFiltered && some.length < total ? TEXT.withNotes : ""));
    const rows = vaults.map((vault) => this.row(vault, state));
    this.list.replaceChildren(...(rows.length ? rows : [el("p", "hint", [total ? TEXT.noMatch : TEXT.noVaults])]));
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

  private filterItems(withNotes: number, total: number): MenuItem[] {
    const { onlyWithNotes } = settings();
    return [
      { label: TEXT.withNotes, hint: String(withNotes), checked: onlyWithNotes, run: () => this.showOnlyWithNotes(true) },
      { label: TEXT.all, hint: String(total), checked: !onlyWithNotes, run: () => this.showOnlyWithNotes(false) },
    ];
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
