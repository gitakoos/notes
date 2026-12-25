import { ICONS } from "../icons";
import { button, el, icon } from "./dom";
import type { ContextMenu, MenuItem } from "./popover";

/** A tool in the head of a page: an icon and a small arrow, with a menu under it. Without an icon only the value stands there. `value` is what is chosen, when it narrows the page. */
export function menuTool(menu: ContextMenu, label: string, glyph: string, items: () => MenuItem[], value = ""): HTMLButtonElement {
  const tool = button(`tool${value ? " is-on" : ""}`, [glyph ? icon(glyph) : null, value ? el("span", "tool-value", [value]) : null, icon(ICONS.chevronDown)], () => menu.toggleUnder(tool, items(), "end"));
  tool.title = label;
  tool.setAttribute("aria-label", value ? `${label}: ${value}` : label);
  tool.setAttribute("aria-haspopup", "menu");
  return tool;
}
