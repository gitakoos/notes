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

/** Gives a row its menu: on a right click or a long press, and with quick icons that show at its end when the mouse is on it. On a phone only a row Proton refused has a button for it. */
export function withTools(row: HTMLElement, menu: ContextMenu, quick: readonly QuickAction[], items: () => MenuItem[]): HTMLElement {
  row.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    menu.show(event.clientX, event.clientY, items());
  });
  if (isPhone && !row.querySelector(".is-failed")) return row;
  const more = iconButton(TEXT.more, ICONS.more, () => menu.toggleUnder(more, items()), "row-tool");
  row.append(el("span", "row-tools", [...quick.map((action) => iconButton(action.label, action.icon, action.run, "row-tool")), more]));
  return row;
}
