import { formatTime } from "../format";
import { ICONS } from "../icons";
import { saveStatus, type SaveStatus } from "../save-status";
import type { AppState } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon } from "./dom";
import type { ContextMenu } from "./popover";
import { askSignOut } from "./prompts";
import { openSettings } from "./settings-dialog";

export const SAVE_WORDS: Record<SaveStatus, string> = { saved: TEXT.allSaved, waiting: TEXT.dirty, saving: TEXT.pending, failed: TEXT.notSaved };

const refreshed = (state: AppState): string => (state.offline ? TEXT.offline : state.refreshedAt ? formatTime(state.refreshedAt) : "");

/** The bar at the bottom of the sidebar: one word on saving. It opens upwards with the account, the refresh, the settings and the sign-out. */
export class AccountBar {
  private readonly bar = button("account-bar", [], () => this.node.classList.toggle("is-open"));
  private readonly sheet = el("div", "account-sheet");
  readonly node = el("div", "account", [this.sheet, this.bar]);

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
  ) {
    this.node.addEventListener("mouseleave", () => this.node.classList.remove("is-open"));
  }

  render(state: AppState): void {
    const { status, waiting } = saveStatus(state);
    const words = status !== "saved" && waiting > 1 ? `${SAVE_WORDS[status]} (${waiting})` : SAVE_WORDS[status];
    this.bar.className = `account-bar is-${status}`;
    this.bar.replaceChildren(el("span", "account-status", [state.offline && status === "saved" ? TEXT.offline : words]), icon(ICONS.settings));
    this.drawSheet(state, waiting);
  }

  private drawSheet(state: AppState, waiting: number): void {
    const refresh = button("sheet-row", [icon(ICONS.refresh), TEXT.refresh, el("span", "sheet-hint", [refreshed(state)])], () => this.actions.reload());
    refresh.classList.toggle("spinning", state.refreshing);
    const note = state.keepError ? el("p", "sheet-note is-error", [`${TEXT.keepFailed} ${state.keepError}`]) : waiting ? el("p", "sheet-note", [TEXT.keptHere]) : null;
    this.sheet.replaceChildren(
      el("div", "sheet-account", [icon(ICONS.account), el("span", "choice-name", [state.account?.name || TEXT.account])]),
      ...(note ? [note] : []),
      refresh,
      button("sheet-row", [icon(ICONS.openFile), TEXT.openFile, el("kbd", "", ["Ctrl+O"])], () => this.actions.openOther()),
      button("sheet-row", [icon(ICONS.settings), TEXT.settings], () => openSettings(this.actions, this.menu)),
      button("sheet-row", [icon(ICONS.signOut), TEXT.signOut], () => askSignOut(this.actions)),
    );
  }
}
