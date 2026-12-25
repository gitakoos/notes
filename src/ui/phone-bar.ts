import { hasAssistant } from "../assistant/ask";
import { formatTime, inSentence } from "../format";
import { ICONS } from "../icons";
import { saveStatus } from "../save-status";
import { isRead, type AppState } from "../state";
import { TEXT } from "../text";
import { SAVE_WORDS } from "./account-bar";
import type { Actions } from "./actions";
import { button, el, icon, iconButton, nameTile } from "./dom";
import { savingDot } from "./marks";
import type { ContextMenu, MenuItem } from "./popover";
import { askSignOut } from "./prompts";

/** The bar at the bottom of a phone: the first page, the search, today's note, the assistant, and the account with how saving stands. The button for a new note floats over it. */
export class PhoneBar {
  readonly node = el("nav", "phone-bar");

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly openSearch: () => void,
    private readonly openAsk: () => void,
  ) {}

  render(state: AppState): void {
    const { status } = saveStatus(state);
    const isFirst = state.vaultId === null;
    const tool = (label: string, glyph: string, run: () => void): HTMLButtonElement => button("phone-tool", [icon(glyph), el("span", "phone-label", [label])], run);
    const first = tool(TEXT.notes, ICONS.noteText, () => (isFirst ? undefined : this.actions.chooseVault()));
    if (isFirst) first.setAttribute("aria-current", "page");
    const daily = tool(TEXT.today, ICONS.today, () => this.actions.dailyNote());
    const add = iconButton(TEXT.newNote, ICONS.add, () => this.actions.newNote(), "phone-new");
    for (const b of [daily, add]) b.disabled = !isFirst && !isRead(state);
    const account = tool(TEXT.account, ICONS.account, () => this.menu.showUnder(this.accountHead(state), this.accountItems(state)));
    const dot = status === "saved" ? null : savingDot(status === "failed" ? "failed" : "pending");
    if (dot) account.append(dot);
    this.node.replaceChildren(first, tool(TEXT.search, ICONS.search, this.openSearch), daily, ...(hasAssistant() ? [tool(TEXT.assistant, ICONS.ask, this.openAsk)] : []), account, add);
  }

  /** Who is signed in and how saving stands, over the rows of the sheet. */
  private accountHead(state: AppState): HTMLElement {
    const { status, waiting } = saveStatus(state);
    const saving = waiting > 1 ? `${SAVE_WORDS[status]} (${waiting})` : SAVE_WORDS[status];
    const name = state.account?.name || TEXT.account;
    const problem = state.keepError ? el("p", "hint is-error", [`${TEXT.keepFailed} ${state.keepError}`]) : null;
    return el("div", "sheet-head", [nameTile(name), el("div", "row-two", [el("span", "row-title", [name]), el("span", "row-place", [state.offline ? `${saving}, ${inSentence(TEXT.offline)}` : saving])]), problem]);
  }

  private accountItems(state: AppState): MenuItem[] {
    return [
      { label: TEXT.refresh, icon: ICONS.refresh, hint: state.refreshedAt ? formatTime(state.refreshedAt) : "", run: () => this.actions.reload() },
      { label: TEXT.sync, icon: ICONS.sync, run: () => this.actions.openSync() },
      { label: TEXT.openFile, icon: ICONS.openFile, run: () => this.actions.openOther() },
      { label: TEXT.settings, icon: ICONS.settings, run: () => this.actions.openSettings() },
      { label: TEXT.signOut, icon: ICONS.signOut, divider: true, run: () => askSignOut(this.actions) },
    ];
  }
}
