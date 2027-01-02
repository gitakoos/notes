import { hideApp, setLook } from "./pass/api";
import { inApp } from "./window";

/** The narrowest window of the computer is 720 px: what is narrower than this is a phone. */
const PHONE = "(max-width: 40rem)";

/** Whether the window is laid out for a phone: one column, a bar at the bottom, menus as sheets. */
export const isPhone = /Android/.test(navigator.userAgent) || matchMedia(PHONE).matches;
/** The app on Windows, where the system has what the others do not. */
export const IS_WINDOWS = /Windows/.test(navigator.userAgent) && !isPhone;

/** Gives the system's bars the colours of the page, now and when the system's theme changes. */
export function followLook(): void {
  if (!isPhone || !inApp()) return;
  const send = (): void => {
    const style = getComputedStyle(document.documentElement);
    void setLook(style.getPropertyValue("--bg").trim(), style.colorScheme === "dark");
  };
  send();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", send);
  new MutationObserver(send).observe(document.documentElement, { attributeFilter: ["data-theme"] });
}

/** Android's back goes one step up; `step` tells whether there was one, and without one the app steps aside. */
export async function followBack(step: () => boolean): Promise<void> {
  if (!isPhone || !inApp()) return;
  const { onBackButtonPress } = await import("@tauri-apps/api/app");
  await onBackButtonPress(() => {
    if (!step()) void hideApp();
  });
}

/** What ends a press: the finger is lifted, scrolls, holds for the menu, or the app is left. */
const PRESS_ENDS = ["pointerup", "pointercancel", "contextmenu", "scroll", "visibilitychange"] as const;

/** Marks what the finger is on. The page's own ":active" can stay on a button after the finger has left it. */
export function followPress(): void {
  if (!isPhone) return;
  let pressed: Element[] = [];
  const end = (): void => {
    for (const node of pressed) node.classList.remove("is-pressed");
    pressed = [];
  };
  document.addEventListener(
    "pointerdown",
    ({ target }) => {
      end();
      const button = (target as Element).closest("button:not(:disabled)");
      pressed = [button, button?.closest(".place-row")].filter((node) => node != null);
      for (const node of pressed) node.classList.add("is-pressed");
    },
    true,
  );
  for (const type of PRESS_ENDS) document.addEventListener(type, end, true);
}

/** The ring of the focus shows on a phone only while a keyboard is used: after a tap Android gives it to the next button too. */
export function followKeys(): void {
  if (!isPhone) return;
  const mark = (on: boolean): boolean => document.documentElement.classList.toggle("has-keys", on);
  document.addEventListener("keydown", ({ key }) => key === "Tab" && mark(true), true);
  document.addEventListener("pointerdown", () => mark(false), true);
}
