import { notify } from "../app-store";
import { ICONS } from "../icons";
import { openPage, type WebPage } from "../pass/api";
import { TEXT } from "../text";
import { button, el, icon, type Child } from "./dom";

/** A few choices side by side, one of them chosen. */
export function segments<T extends string>(choices: readonly (readonly [T, string])[], chosen: T, choose: (value: T) => void): HTMLElement {
  const buttons = choices.map(([value, name]) => {
    const b = button("segment", name, () => {
      buttons.forEach((other) => other.setAttribute("aria-pressed", String(other === b)));
      choose(value);
    });
    b.setAttribute("aria-pressed", String(value === chosen));
    return b;
  });
  return el("div", "segments", buttons);
}

export const choiceRow = <T extends string>(label: string, choices: readonly (readonly [T, string])[], chosen: T, choose: (value: T) => void): HTMLElement => el("div", "setting", [el("span", "", [label]), segments(choices, chosen, choose)]);

/** A row that leads to a page of its own. */
export const wayRow = (label: string, hint: string, go: () => void): HTMLElement => button("setting setting-way", [el("span", "", [label]), el("span", "setting-value", [hint, icon(ICONS.chevronRight)])], go);

export const showPage = (page: WebPage): void => void openPage(page).catch(() => notify("error", TEXT.noBrowser));

export const linkRow = (label: string, words: string, page: WebPage): HTMLElement => el("div", "setting", [el("span", "", [label]), button("pill", words, () => showPage(page))]);

export const group = (name: string | null, rows: Child[]): HTMLElement => el("section", "settings-group", [name && el("h2", "settings-name", [name]), el("div", "settings-rows", rows)]);
