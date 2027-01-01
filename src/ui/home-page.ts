import { counted, formatShortDate } from "../format";
import { ICONS } from "../icons";
import { last } from "../last";
import type { Note, Vault } from "../pass/model";
import { markOf } from "../pass/waiting";
import { settings } from "../settings";
import { lastNotes, type AppState } from "../state";
import { TEXT } from "../text";
import { noteCount, readingProgress, shownVaults, vaultWords } from "../vaults";
import type { Actions } from "./actions";
import { button, el, icon, iconButton, vaultTile } from "./dom";
import { noteIcon } from "./kinds";
import { savingDot } from "./marks";
import { renameRow } from "./naming";
import { accountDot } from "./phone-bar";
import type { ContextMenu } from "./popover";
import { previewLines } from "./preview";
import { vaultItems } from "./prompts";
import { withMenu } from "./row-tools";

const LAST_NOTES = 4;
const MAX_VAULTS = 12;

/** A note as a card: its title, the start of its text, where it is and its date. */
export function noteCard(note: Note, state: AppState, actions: Actions): HTMLButtonElement {
  const place = state.contents[note.shareId]?.folders.find(({ id }) => id === note.folderId)?.name ?? state.vaults.find(({ shareId }) => shareId === note.shareId)?.name;
  const title = el("h3", "card-title", [note.kind ? icon(noteIcon(note)) : null, el("span", "row-title", [note.title || TEXT.untitled]), savingDot(markOf(note))]);
  return button("card", [title, el("div", "card-words", previewLines(note)), el("p", "card-place", [el("span", "", [place ? `${place},` : ""]), el("span", "", [formatShortDate(note.modified)])])], () => actions.openNote(note.id));
}

/** Empty cards keep the place of the notes while they are read the first time. */
export const waitingCards = (count: number): HTMLElement[] => Array.from({ length: count }, () => el("div", "card skeleton"));

/** The first page of a phone: the search, the last notes as cards, and the vaults in a row that scrolls sideways. */
export class HomePage {
  private readonly count = el("p", "page-count");
  private readonly recent = el("div", "cards");
  private readonly recentPart = el("section", "home-part", [el("h2", "group-name", [TEXT.recent]), this.recent]);
  private readonly vaults = el("div", "vault-cards");
  private readonly account: HTMLButtonElement;
  readonly node: HTMLElement;
  /** The last notes were shown already; a later reading of a new vault does not take them away. */
  private hasShownRecent = false;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
    openSearch: () => void,
    openAccount: () => void,
  ) {
    this.account = iconButton(TEXT.account, ICONS.account, openAccount);
    this.node = el("div", "home", [
      el("header", "home-head", [el("h1", "home-name", [TEXT.notes]), this.account]),
      button("home-search", [icon(ICONS.search), TEXT.searchAll], openSearch),
      this.count,
      this.recentPart,
      el("section", "home-part", [el("h2", "group-name", [TEXT.vaults]), this.vaults]),
    ]);
  }

  render(state: AppState): void {
    const progress = readingProgress(state);
    this.count.hidden = !progress;
    if (progress) this.count.textContent = `${TEXT.readingNotes} ${progress.done} / ${progress.total}`;
    this.account.querySelector(".dot")?.remove();
    this.account.append(accountDot(state) ?? "");
    const isWaiting = progress !== null && !this.hasShownRecent;
    const cards = isWaiting ? waitingCards(LAST_NOTES) : lastNotes(state, LAST_NOTES).map((note) => noteCard(note, state, this.actions));
    this.hasShownRecent ||= !isWaiting && cards.length > 0;
    this.recentPart.hidden = !cards.length;
    this.recent.replaceChildren(...cards);
    const scrolled = this.vaults.scrollLeft;
    const vaults = shownVaults(state, settings(), last().recentVaults);
    this.vaults.replaceChildren(...vaults.slice(0, MAX_VAULTS).map((vault) => this.vaultCard(vault, state)), this.allCard(state));
    this.vaults.scrollLeft = scrolled;
  }

  private vaultCard(vault: Vault, state: AppState): HTMLElement {
    const count = noteCount(state, vault.shareId);
    const card = button("vault-card", [el("span", "vault-card-head", [vaultTile(vault), savingDot(state.changing.has(vault.shareId) ? "pending" : vault.local)]), el("span", "row-title", [vault.name]), el("span", "row-place", [vaultWords(vault, count) || " "])], () => this.actions.openVault(vault.shareId));
    card.dataset.open = "";
    card.dataset.id = card.dataset.vault = vault.shareId;
    const rename = (): void => renameRow(card, vault.name, TEXT.vaultName, (name) => this.actions.changeVault(vault.shareId, { name }), this.redraw);
    return withMenu(card, this.menu, () => vaultItems(this.actions, vault, count ?? 0, this.menu, rename));
  }

  private allCard(state: AppState): HTMLElement {
    return button("vault-card", [el("span", "vault-card-head", [el("span", "tile", [icon(ICONS.vaults)])]), el("span", "row-title", [TEXT.all]), el("span", "row-place", [counted(state.vaults.length, TEXT.oneVault, TEXT.vaultsCounted)])], () => this.actions.showHome(true));
  }
}
