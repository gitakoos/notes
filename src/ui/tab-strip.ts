import { ICONS } from "../icons";
import type { AppState } from "../state";
import { tabNotes } from "../tabs";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon, iconButton } from "./dom";
import { noteIcon } from "./kinds";
import type { ContextMenu } from "./popover";
import { movesWindow } from "./window-drag";

const MIDDLE = 1;

/** Runs on a click with the middle button, which would scroll the page. */
export function onMiddleClick(node: HTMLElement, run: () => void): void {
  node.addEventListener("mousedown", (event) => event.button === MIDDLE && event.preventDefault());
  node.addEventListener("auxclick", (event) => event.button === MIDDLE && run());
}

/** On a computer: the open notes in the title bar, over the note. */
export class TabStrip {
  readonly node: HTMLElement;
  private readonly list = el("div", "tab-list");
  private readonly add: HTMLButtonElement;
  private drawn = "";

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
  ) {
    this.add = iconButton(`${TEXT.newTab} (Ctrl+T)`, ICONS.add, () => actions.newTab());
    this.node = el("nav", "tabs", [this.list, this.add]);
    movesWindow(this.list, "all");
    this.node.hidden = true;
    this.list.addEventListener("wheel", ({ deltaY }) => (this.list.scrollLeft += deltaY), { passive: true });
    new ResizeObserver(() => this.showOpen()).observe(this.node);
  }

  render(state: AppState, isShown: boolean): void {
    const tabs = isShown ? tabNotes(state).map((note) => ({ id: note.id, title: note.title || TEXT.untitled, sign: noteIcon(note) })) : [];
    this.node.hidden = !tabs.length;
    const { noteId } = state;
    const key = JSON.stringify([tabs, noteId]);
    if (key === this.drawn) return;
    this.drawn = key;
    this.add.hidden = noteId === null;
    this.list.replaceChildren(...tabs.map(({ id, title, sign }) => this.tab(id, title, sign, id === noteId)), ...(noteId === null ? [this.tab(null, TEXT.newTab, ICONS.noteAdd, true)] : []));
    this.showOpen();
  }

  private showOpen(): void {
    this.list.querySelector(".is-open")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  /** The tab of a note, or the empty one the next note opens in. */
  private tab(id: string | null, title: string, sign: string, isOpen: boolean): HTMLElement {
    const open = button("tab-name", [icon(sign), el("span", "", [title])], () => id && this.actions.openNote(id));
    if (isOpen) open.setAttribute("aria-current", "true");
    const close = (): void => this.actions.closeTab(id);
    const tab = el("div", `tab${isOpen ? " is-open" : ""}`, [open, iconButton(`${TEXT.closeTab}${isOpen ? " (Ctrl+W)" : ""}`, ICONS.close, close, "tab-close")]);
    onMiddleClick(tab, close);
    tab.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      this.menu.show(event.clientX, event.clientY, [
        { label: TEXT.closeTab, icon: ICONS.close, ...(isOpen && { keys: "Ctrl+W" }), run: close },
        ...(id !== null && this.list.childElementCount > 1 ? [{ label: TEXT.closeOtherTabs, icon: ICONS.close, run: () => this.actions.closeOtherTabs(id) }] : []),
      ]);
    });
    return tab;
  }
}
