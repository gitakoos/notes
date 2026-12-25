import { ICONS } from "../icons";
import { counted, formatShortDate } from "../format";
import { last } from "../last";
import type { Note, Vault } from "../pass/model";
import { isPhone } from "../phone";
import { changeSettings, settings } from "../settings";
import { lastNotes, placeOf, type AppState } from "../state";
import { TEXT } from "../text";
import { findVaults, noteCount, readingProgress, sortVaults, vaultsWithNotes } from "../vaults";
import type { Actions } from "./actions";
import { button, el, icon, iconButton, nameTile, rowGroup, takeWordsAsTyped } from "./dom";
import { savingDot } from "./marks";
import { nameField, renameRow, startNaming } from "./naming";
import type { ContextMenu, MenuItem } from "./popover";
import { vaultItems } from "./prompts";
import { withTools } from "./row-tools";
import { vaultSortItem, vaultSortTool } from "./sorting";
import { menuTool } from "./tool";

/** How many notes the first page of a phone has to go on with. */
const LAST_NOTES = 4;

/** Choosing the vault to write in: a search, the order, only the ones with notes or all of them, and a new one. On a phone it is the first page: the last notes stand over the vaults, the bar at the bottom has the search, and a menu the rest. */
export class VaultPage {
  readonly node: HTMLElement;
  private readonly search = el("input", "search-input");
  private readonly count = el("p", "page-count");
  private readonly filter = el("div", "page-tools");
  /** How far the first reading of the notes is. */
  private readonly progress = el("div", "progress");
  private readonly list = el("div", isPhone ? "vault-list group-rows" : "vault-list");
  private readonly recent = el("div");
  /** The last notes were shown already; a later reading of a new vault does not take them away. */
  private hasShownRecent = false;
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
    this.node = el("div", "picker", [
      el("div", "picker-head", [
        el("div", "page-head", [el("div", "page-name", [el("h1", "place-title", [isPhone ? TEXT.notes : TEXT.vaults]), this.count]), ...(isPhone ? [more] : [button("pill", [icon(ICONS.importNotes), TEXT.importNotes], () => this.actions.importNotes()), button("pill", [icon(ICONS.add), TEXT.newVault], () => this.create())])]),
        !isPhone && tools,
        this.progress,
      ]),
      isPhone && this.recent,
      isPhone ? el("section", "group", [el("h2", "group-name", [TEXT.vaults]), this.list]) : this.list,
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
    const vaults = query ? findVaults(state.vaults, query) : isFiltered ? some : state.vaults;
    const total = state.vaults.length;
    const progress = readingProgress(state);
    this.showProgress(progress ? progress.done / progress.total : null);
    this.count.hidden = isPhone && !progress;
    this.count.textContent = progress ? `${TEXT.readingNotes} ${progress.done} / ${progress.total}` : `${vaults.length === total ? "" : `${vaults.length} / `}${counted(total, TEXT.oneVault, TEXT.vaultsCounted)}`;
    this.filter.replaceChildren(menuTool(this.menu, TEXT.filter, ICONS.filter, () => this.filterItems(some.length, total), isFiltered && some.length < total ? TEXT.withNotes : ""));
    if (isPhone) this.drawRecent(state, progress !== null);
    const { vaultSort } = settings();
    const rows = sortVaults(state, vaults, vaultSort, last().recentVaults).map((vault) => this.row(vault, state));
    this.list.replaceChildren(...(rows.length ? rows : [el("p", "hint", [total ? TEXT.noMatch : TEXT.noVaults])]));
  }

  /** The notes to go on with; while the first reading is on, rows without words keep their place. */
  private drawRecent(state: AppState, isFirstReading: boolean): void {
    const isWaiting = isFirstReading && !this.hasShownRecent;
    const rows = isWaiting ? Array.from({ length: LAST_NOTES }, () => el("div", "place-row is-two", [el("span", "skeleton skel-line")])) : lastNotes(state, LAST_NOTES).map((note) => this.noteRow(note, state));
    this.hasShownRecent ||= !isWaiting && rows.length > 0;
    this.recent.replaceChildren(...(rows.length ? [rowGroup(TEXT.recent, rows)] : []));
  }

  private noteRow(note: Note, state: AppState): HTMLElement {
    const words = el("span", "row-two", [el("span", "row-title", [note.title || TEXT.untitled]), el("span", "row-place", [placeOf(state, note)])]);
    const open = button("place-open", [icon(ICONS.note), words, savingDot(note.local), el("span", "row-meta", [formatShortDate(note.modified)])], () => this.actions.openNote(note.id));
    return el("div", "place-row is-two", [open]);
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
    const open = button("place-open", [nameTile(vault.name), el("span", "row-title", [vault.name]), savingDot(vault.local), state.indexing.has(vault.shareId) && count === null ? el("span", "row-meta skeleton skel-count") : el("span", "row-meta", [String(count ?? "")])], () => this.actions.openVault(vault.shareId));
    open.dataset.open = "";
    const row = el("div", "place-row", [open]);
    if (vault.local !== "failed") return row;
    const rename = (): void => renameRow(row, vault.name, TEXT.vaultName, (name) => this.actions.renameVault(vault.shareId, name), this.redraw);
    return withTools(row, this.menu, [{ label: TEXT.retry, icon: ICONS.refresh, run: () => this.actions.retryPlace(vault.shareId) }], () => vaultItems(this.actions, vault, count ?? 0, rename));
  }
}
