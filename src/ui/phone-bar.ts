import { hasAssistant } from "../assistant/ask";
import { formatTime, inSentence } from "../format";
import { ICONS } from "../icons";
import { saveStatus } from "../save-status";
import { canWrite, isRead, openNote, type AppState } from "../state";
import { TEXT } from "../text";
import { SAVE_WORDS } from "./account-bar";
import type { Actions } from "./actions";
import { el, iconButton, nameTile } from "./dom";
import { savingDot } from "./marks";
import type { ContextMenu, MenuItem } from "./popover";
import { askSignOut } from "./prompts";

/** What the bar does with the open note. */
export interface NoteTools {
  add(from: HTMLElement): void;
  find(): void;
}

/** The dot of what is not saved; none when all is. */
export function accountDot(state: AppState): HTMLElement | null {
  const { status } = saveStatus(state);
  if (status === "saved" && !state.keepError) return null;
  return savingDot(status === "failed" || state.keepError ? "failed" : "pending");
}

/** The sheet of the account: who is signed in and how saving stands, then what concerns the whole app. */
export function openAccount(menu: ContextMenu, actions: Actions, state: AppState): void {
  const { status, waiting } = saveStatus(state);
  const saving = waiting > 1 ? `${SAVE_WORDS[status]} (${waiting})` : SAVE_WORDS[status];
  const name = state.account?.name || TEXT.account;
  const problem = state.keepError ? el("p", "hint is-error", [`${TEXT.keepFailed} ${state.keepError}`]) : null;
  const head = el("div", "sheet-head", [nameTile(name), el("div", "row-two", [el("span", "row-title", [name]), el("span", "row-place", [state.offline ? `${saving}, ${inSentence(TEXT.offline)}` : saving])]), problem]);
  const items: MenuItem[] = [
    { label: TEXT.refresh, icon: ICONS.refresh, hint: state.refreshedAt ? formatTime(state.refreshedAt) : "", run: () => actions.reload() },
    { label: TEXT.sync, icon: ICONS.sync, run: () => actions.openSync() },
    { label: TEXT.openFile, icon: ICONS.openFile, run: () => actions.openOther() },
    { label: TEXT.settings, icon: ICONS.settings, run: () => actions.openSettings() },
    { label: TEXT.signOut, icon: ICONS.signOut, divider: true, run: () => askSignOut(actions) },
  ];
  menu.showUnder(head, items);
}

/** The bar that floats at the bottom of a phone, with one filled button beside it. Over a list it has the first page, the vaults, today's note and the assistant, and the button writes a new note; in a note it has what is done with the note, and the button edits it. */
export class PhoneBar {
  readonly node = el("nav", "dock");

  constructor(
    private readonly actions: Actions,
    private readonly openAsk: () => void,
    private readonly tools: NoteTools,
  ) {}

  render(state: AppState): void {
    const note = openNote(state);
    const ask = hasAssistant() && iconButton(TEXT.assistant, ICONS.ask, this.openAsk);
    if (note) {
      const isWritable = canWrite(state, note.shareId);
      const add: HTMLButtonElement = iconButton(TEXT.add, ICONS.add, () => this.tools.add(add));
      const versions = note.itemId !== null && iconButton(TEXT.versions, ICONS.versions, () => this.actions.openVersions(note.id));
      this.node.replaceChildren(el("div", "dock-bar", [isWritable && add, iconButton(TEXT.searchNote, ICONS.search, () => this.tools.find()), versions, ask]), ...(isWritable ? [iconButton(TEXT.editing, ICONS.rename, () => this.actions.setEditing(true), "dock-main")] : []));
      return;
    }
    const home = iconButton(TEXT.notes, ICONS.noteText, () => this.actions.showHome(false));
    const vaults = iconButton(TEXT.vaults, ICONS.vaults, () => this.actions.showHome(true));
    const isHome = state.vaultId === null && !state.showsVaults;
    if (state.vaultId === null) (isHome ? home : vaults).setAttribute("aria-current", "page");
    if (!isHome) home.append(accountDot(state) ?? "");
    const daily = iconButton(TEXT.dailyNote, ICONS.today, () => this.actions.dailyNote());
    const write = iconButton(TEXT.newNote, ICONS.add, () => this.actions.newNote(), "dock-main");
    for (const b of [daily, write]) b.disabled = state.vaultId !== null && !isRead(state);
    this.node.replaceChildren(el("div", "dock-bar", [home, vaults, daily, ask]), write);
  }
}
