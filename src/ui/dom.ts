import type { Vault } from "../pass/model";
import { isPhone } from "../phone";
import { VAULT_ICONS, vaultIcon } from "./vault-icons";

/** How many colours Proton Pass has for vaults; `--vault-1` and on in the tokens. */
export const VAULT_COLORS = 10;

export type Child = Node | string | null | false;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", children: Child[] = []): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const child of children) {
    if (child === null || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

export function icon(markup: string): HTMLSpanElement {
  const span = el("span", "icon");
  span.innerHTML = markup;
  return span;
}

/** The first letter of a name on a tile. */
export const nameTile = (name: string): HTMLSpanElement => el("span", "tile", [[...name.trim()][0]?.toLocaleUpperCase() ?? ""]);

/** The tile of a vault with the icon and colour it has in Proton Pass; without an icon its first letter. */
export function vaultTile({ name, icon: number, color }: Pick<Vault, "name" | "icon" | "color">): HTMLSpanElement {
  const tile = number && number <= VAULT_ICONS ? el("span", "tile", [icon(vaultIcon(number))]) : nameTile(name);
  if (!color || color > VAULT_COLORS) return tile;
  tile.classList.add("is-tinted");
  tile.style.setProperty("--tint", `var(--vault-${color})`);
  return tile;
}

export function button(className: string, children: Child | Child[], onClick: (event: MouseEvent) => void): HTMLButtonElement {
  const node = el("button", className, Array.isArray(children) ? children : [children]);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

/** A button that is only an icon; its name is the tooltip. */
export function iconButton(label: string, markup: string, onClick: (event: MouseEvent) => void, className = "icon-button"): HTMLButtonElement {
  const node = button(className, icon(markup), onClick);
  node.title = label;
  node.setAttribute("aria-label", label);
  return node;
}

/** The name of a button with its key; a phone has no keys. */
export const withKey = (label: string, key: string): string => (isPhone ? label : `${label} (${key})`);

/** Rows that belong together, with a small name over them; on a phone they stand on one surface. */
export const rowGroup = (name: string | null, rows: Child[]): HTMLElement => el("section", "group", [name && el("h2", "group-name", [name]), el("div", "group-rows", rows)]);

/** A place with nothing in it. */
export const emptyPlace = (markup: string, words: string): HTMLElement => el("div", "empty", [el("div", "welcome-mark", [icon(markup)]), el("p", "hint", [words])]);

/** Gives a text field as many lines as its words take, also where the page cannot do that by itself. */
export function fitLines(input: HTMLTextAreaElement): void {
  if (CSS.supports("field-sizing", "content")) return;
  input.style.height = "auto";
  input.style.height = `${input.scrollHeight}px`;
}

/** Puts these children in a node; the ones that stay are not taken out, so what is typed in them goes on. */
export function setChildren(parent: HTMLElement, children: readonly HTMLElement[]): void {
  for (const child of [...parent.children]) if (!children.includes(child as HTMLElement)) child.remove();
  children.forEach((child, at) => parent.children[at] !== child && parent.insertBefore(child, parent.children[at] ?? null));
}

/** Keeps a phone's keyboard from changing a word that is looked for. */
export function takeWordsAsTyped(input: HTMLInputElement): void {
  input.autocapitalize = "off";
  input.spellcheck = false;
  input.setAttribute("autocorrect", "off");
}
