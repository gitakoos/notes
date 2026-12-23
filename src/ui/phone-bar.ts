import { hasAssistant } from "../assistant/ask";
import { formatTime } from "../format";
import { ICONS } from "../icons";
import { saveStatus } from "../save-status";
import { isRead, type AppState } from "../state";
import { TEXT } from "../text";
import { SAVE_WORDS } from "./account-bar";
import type { Actions } from "./actions";
import { button, el, icon } from "./dom";
import { savingDot } from "./marks";
import type { ContextMenu, MenuItem } from "./popover";
import { askSignOut } from "./prompts";
import { openSettings } from "./settings-dialog";

/** The bar at the bottom of a phone: the search, the new notes, the assistant, and the account with how saving stands. */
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
    const inVault = state.vaultId !== null;
    const tool = (label: string, glyph: string, run: () => void): HTMLButtonElement => button("phone-tool", [icon(glyph), el("span", "phone-label", [label])], run);
    const writing = [tool(TEXT.newNote, ICONS.noteAdd, () => this.actions.newNote()), tool(TEXT.today, ICONS.today, () => this.actions.dailyNote())];
    for (const b of writing) b.disabled = !isRead(state);
    const account = tool(TEXT.account, ICONS.account, () => this.menu.show(0, 0, this.accountItems(state)));
    const dot = status === "saved" ? null : savingDot(status === "failed" ? "failed" : "pending");
    if (dot) account.append(dot);
    this.node.replaceChildren(tool(TEXT.search, ICONS.search, this.openSearch), ...(inVault ? writing : []), ...(hasAssistant() ? [tool(TEXT.assistant, ICONS.ask, this.openAsk)] : []), account);
  }

  private accountItems(state: AppState): MenuItem[] {
    const { status, waiting } = saveStatus(state);
    const saving = waiting > 1 ? `${SAVE_WORDS[status]} (${waiting})` : SAVE_WORDS[status];
    const read = state.offline ? TEXT.offline : state.refreshedAt ? formatTime(state.refreshedAt) : "";
    return [
      { label: TEXT.refresh, icon: ICONS.refresh, hint: [saving, read].filter(Boolean).join(", "), run: () => this.actions.reload() },
      { label: TEXT.openFile, icon: ICONS.openFile, run: () => this.actions.openOther() },
      { label: TEXT.settings, icon: ICONS.settings, run: () => openSettings(this.actions, this.menu) },
      { label: TEXT.signOut, icon: ICONS.signOut, hint: state.account?.name, run: () => askSignOut(this.actions) },
    ];
  }
}
