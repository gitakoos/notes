import { MAX_NAME } from "../pass/lengths";
import { limited } from "./counter";
import { el } from "./dom";

let active = false;

/** While a name is typed in a list, the list must stay as it is. */
export const isNaming = (): boolean => active;

/** A field for a name: Enter and leaving it take the name over, Escape does not. An empty or unchanged name gives null. */
export function nameField(value: string, label: string, done: (name: string | null) => void): HTMLInputElement {
  const input = el("input", "name-input");
  input.value = value;
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  input.autocomplete = "off";
  input.spellcheck = false;
  let isDone = false;
  const finish = (name: string | null): void => {
    if (isDone) return;
    isDone = true;
    active = false;
    done(name && name !== value ? name : null);
  };
  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter") finish(input.value.trim());
    if (event.key === "Escape") finish(null);
  });
  input.addEventListener("blur", () => finish(input.value.trim()));
  return input;
}

/** Starts typing in a field that is in the page now. */
export function startNaming(input: HTMLInputElement): void {
  active = true;
  input.after(limited(input, MAX_NAME));
  input.scrollIntoView({ block: "nearest" });
  input.focus();
  input.select();
  if (document.activeElement !== input) active = false;
}

/** Turns the name of a row (its button marked with `data-open`, or the row itself) into a field; `redraw` draws the list again after it. */
export function renameRow(row: Element | null, value: string, label: string, save: (name: string) => void, redraw: () => void): void {
  const open = row?.matches("[data-open]") ? (row as HTMLElement) : row?.querySelector<HTMLElement>("[data-open]");
  if (!open) return;
  const input = nameField(value, label, (name) => {
    if (name) save(name);
    redraw();
  });
  const lead = open.querySelector(":scope > .icon, :scope > .tile, :scope > .vault-card-head, .note-row-head > .icon");
  open.replaceWith(el("div", open.className, [lead, input]));
  startNaming(input);
}
