import { ICONS } from "../icons";
import { last } from "../last";
import type { Note, Vault } from "../pass/model";
import { changeSettings, settings } from "../settings";
import { lastNotes, type AppState } from "../state";
import { TEXT } from "../text";
import { findVaults, noteCount, readingProgress, shownVaults, sortVaults, vaultsWithNotes, vaultWords } from "../vaults";
import type { Actions } from "./actions";
import { button, el, icon, nameTile, takeWordsAsTyped, vaultTile } from "./dom";
import { noteCard, waitingCards } from "./home-page";
import { savingDot } from "./marks";
import { nameField, renameRow, startNaming } from "./naming";
import type { ContextMenu, MenuItem } from "./popover";
import { noteItems, vaultItems } from "./prompts";
import { isInField, withMenu, withTools } from "./row-tools";
import { vaultSortTool } from "./sorting";
import { onMiddleClick } from "./tab-strip";
import { menuTool } from "./tool";
import { movesWindow } from "./window-drag";

/** As many as a wide page has room for; a narrow one hides the last two. */
const LAST_NOTES = 8;
/** With more vaults than this there is a field to find one by its name. */
const FIND_FROM = 12;

/** The home page on a computer, beside the sidebar: the last notes as cards, and all vaults as tiles with their order, a filter, the import and a new one. */
export class DeskPage {
  readonly node: HTMLElement;
  private readonly search = el("input", "search-input");
  private readonly find = el("label", "search-field", [icon(ICONS.search), this.search]);
  private readonly count = el("p", "page-count");
  private readonly progress = el("div", "progress");
  private readonly recent = el("div", "cards");
  private readonly recentPart = el("section", "", [el("h2", "group-name", [TEXT.recent]), this.recent]);
  private readonly filter = el("div");
  private readonly vaults = el("div", "vault-tiles");
  private readonly add = button("vault-card is-new", [icon(ICONS.add), TEXT.newVault], () => this.create());
  private state: AppState | null = null;
  /** The last notes were shown already; a later reading of a new vault does not take them away. */
  private hasShownRecent = false;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
  ) {
    this.search.type = "search";
    this.search.placeholder = TEXT.findVault;
    takeWordsAsTyped(this.search);
    this.search.setAttribute("aria-label", TEXT.findVault);
    this.search.addEventListener("input", () => this.drawVaults());
    this.search.addEventListener("keydown", (event) => {
      if (event.key === "Enter") this.vaults.querySelector<HTMLElement>("[data-open]")?.click();
      if (event.key !== "Escape" || !this.search.value) return;
      this.search.value = "";
      this.drawVaults();
    });
    const bringIn = button("pill", [icon(ICONS.importNotes), TEXT.importNotes], () => actions.importNotes());
    const page = el("div", "desk-page", [
      el("header", "desk-head", [el("h1", "place-title", [TEXT.home]), this.count, this.progress]),
      this.recentPart,
      el("section", "", [el("div", "desk-tools", [el("h2", "group-name", [TEXT.vaults]), this.find, vaultSortTool(menu, () => this.drawVaults()), this.filter, bringIn]), this.vaults]),
    ]);
    this.node = el("main", "desk", [page]);
    movesWindow(this.node);
    this.node.addEventListener("contextmenu", (event) => {
      if (event.defaultPrevented || isInField(event)) return;
      event.preventDefault();
      menu.show(event.clientX, event.clientY, [
        { label: TEXT.newNote, icon: ICONS.noteAdd, keys: "Ctrl+N", run: () => actions.newNote() },
        { label: TEXT.newVault, icon: ICONS.add, run: () => this.create() },
        { label: TEXT.importNotes, icon: ICONS.importNotes, run: () => actions.importNotes() },
        { label: TEXT.refresh, icon: ICONS.refresh, keys: "F5", run: () => actions.reload(), divider: true },
      ]);
    });
  }

  /** The page is opened again: the search is empty. */
  reset(): void {
    this.search.value = "";
    this.node.scrollTop = 0;
  }

  /** False while there are so few vaults that there is no search. */
  focusSearch(): boolean {
    if (this.find.hidden) return false;
    this.search.focus();
    this.search.select();
    return true;
  }

  render(state: AppState): void {
    this.state = state;
    const progress = readingProgress(state);
    this.count.textContent = progress ? `${TEXT.readingNotes} ${progress.done} / ${progress.total}` : "";
    this.showProgress(progress ? progress.done / progress.total : null);
    const isWaiting = progress !== null && !this.hasShownRecent;
    const cards = isWaiting ? waitingCards(LAST_NOTES) : lastNotes(state, LAST_NOTES).map((note) => this.card(note, state));
    this.hasShownRecent ||= !isWaiting && cards.length > 0;
    this.recentPart.hidden = !cards.length;
    this.recent.replaceChildren(...cards);
    this.drawVaults();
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

  private card(note: Note, state: AppState): HTMLElement {
    const card = noteCard(note, state, this.actions);
    card.dataset.open = "";
    card.dataset.id = note.id;
    const openInTab = (): void => this.actions.openNote(note.id, true);
    onMiddleClick(card, openInTab);
    const rename = (): void => renameRow(card, note.title, TEXT.noteTitle, (title) => this.actions.renameNote(note.id, title), this.redraw);
    return withMenu(card, this.menu, () => [{ label: TEXT.openInTab, icon: ICONS.add, run: openInTab }, ...noteItems(this.actions, note, state.contents[note.shareId]!, this.menu, rename)]);
  }

  private drawVaults(): void {
    const { state } = this;
    if (!state) return;
    this.find.hidden = state.vaults.length <= FIND_FROM;
    const query = this.search.value.trim();
    const { recentVaults } = last();
    const some = vaultsWithNotes(state).length;
    const total = state.vaults.length;
    const isFiltered = settings().onlyWithNotes && some > 0 && some < total;
    const vaults = query ? sortVaults(state, findVaults(state.vaults, query), settings().vaultSort, recentVaults) : shownVaults(state, settings(), recentVaults);
    this.filter.replaceChildren(menuTool(this.menu, TEXT.filter, ICONS.filter, () => this.filterItems(some, total), isFiltered ? TEXT.withNotes : ""));
    this.vaults.replaceChildren(...vaults.map((vault) => this.tile(vault, state)), ...(query ? (vaults.length ? [] : [el("p", "hint", [TEXT.noMatch])]) : [this.add]));
  }

  private filterItems(withNotes: number, total: number): MenuItem[] {
    const { onlyWithNotes } = settings();
    const show = (only: boolean) => (): void => {
      changeSettings({ onlyWithNotes: only });
      this.drawVaults();
    };
    return [
      { label: TEXT.withNotes, hint: String(withNotes), checked: onlyWithNotes, run: show(true) },
      { label: TEXT.all, hint: String(total), checked: !onlyWithNotes, run: show(false) },
    ];
  }

  private tile(vault: Vault, state: AppState): HTMLElement {
    const count = noteCount(state, vault.shareId);
    const isBeingRead = state.indexing.has(vault.shareId) && count === null;
    const words = el("span", "vault-words", [el("span", "row-title", [vault.name]), isBeingRead ? el("span", "skeleton skel-count") : el("span", "row-place", [vaultWords(vault, count)])]);
    const open = button("vault-card", [vaultTile(vault), words, savingDot(state.changing.has(vault.shareId) ? "pending" : vault.local)], () => this.actions.openVault(vault.shareId));
    open.dataset.open = "";
    const tile = el("div", "vault-tile", [open]);
    tile.dataset.id = tile.dataset.vault = vault.shareId;
    const rename = (): void => renameRow(tile, vault.name, TEXT.vaultName, (name) => this.actions.changeVault(vault.shareId, { name }), this.redraw);
    return withTools(tile, this.menu, [], () => vaultItems(this.actions, vault, count ?? 0, this.menu, rename));
  }

  /** The name of a new vault is typed in the tile that stands for it. */
  private create(): void {
    const input = nameField("", TEXT.vaultName, (name) => {
      field.replaceWith(this.add);
      if (name) this.actions.createVault(name);
      this.redraw();
    });
    const field = el("div", "vault-card", [nameTile("+"), input]);
    if (!this.add.isConnected) this.vaults.append(this.add);
    this.add.replaceWith(field);
    startNaming(input);
  }
}
