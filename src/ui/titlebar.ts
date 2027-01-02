import { WINDOW_ICONS } from "../icons";
import { TEXT } from "../text";
import { closeWindow } from "../tray";
import { inApp, windowControls } from "../window";
import { el, icon, iconButton, type Child } from "./dom";
import { movesWindow } from "./window-drag";

/** The bar at the top of the window, which moves it; the host has no frame of its own. */
export function titlebar(...more: Child[]): HTMLElement {
  const bar = el("header", "titlebar", [el("span", "titlebar-name", [TEXT.app]), ...more]);
  movesWindow(bar, "bar");
  if (!inApp()) return bar;
  const maximize = iconButton(TEXT.maximize, WINDOW_ICONS.maximize, () => windowControls.toggleMaximize(), "win-btn");
  const sync = (): void => void windowControls.isMaximized().then((on) => maximize.replaceChildren(icon(on ? WINDOW_ICONS.restore : WINDOW_ICONS.maximize)));
  windowControls.onResized(sync);
  sync();
  bar.append(
    el("div", "win-btns", [
      iconButton(TEXT.minimize, WINDOW_ICONS.minimize, () => windowControls.minimize(), "win-btn"),
      maximize,
      iconButton(TEXT.close, WINDOW_ICONS.close, closeWindow, "win-btn win-close"),
    ]),
  );
  return bar;
}
