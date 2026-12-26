import { ICONS } from "../icons";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import { el, iconButton } from "./dom";
import type { ContextMenu, MenuItem } from "./popover";

export interface QuickAction {
  label: string;
  icon: string;
  run: () => void;
}

/** A row, or the one that stands for the same thing after its list was drawn again. */
function drawnAgain(node: HTMLElement): HTMLElement | null {
  const { id } = node.dataset;
  if (node.isConnected || !id) return node;
  return document.querySelector(`.${node.classList[0]}[data-id="${CSS.escape(id)}"]`);
}

/** A field has the menu of a field, also in a row. */
export const isInField = ({ target }: Event): boolean => target instanceof Element && target.closest("input, textarea") !== null;

/** Gives something its menu on a right click or a long press. */
export function withMenu<T extends HTMLElement>(node: T, menu: ContextMenu, items: () => MenuItem[]): T {
  node.addEventListener("contextmenu", (event) => {
    if (isInField(event)) return;
    event.preventDefault();
    menu.show(event.clientX, event.clientY, items());
    menu.about(() => drawnAgain(node));
  });
  return node;
}

/** Gives a row its menu: on a right click or a long press, and with quick icons that show at its end when the mouse is on it. On a phone only a row Proton refused has a button for it. */
export function withTools(row: HTMLElement, menu: ContextMenu, quick: readonly QuickAction[], items: () => MenuItem[]): HTMLElement {
  withMenu(row, menu, items);
  if (isPhone && !row.querySelector(".is-failed")) return row;
  const more = iconButton(TEXT.more, ICONS.more, () => {
    menu.toggleUnder(more, items());
    if (menu.isOpen) menu.about(() => drawnAgain(row));
  }, "row-tool");
  row.append(el("span", "row-tools", [...quick.map((action) => iconButton(action.label, action.icon, action.run, "row-tool")), more]));
  return row;
}
