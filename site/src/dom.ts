import { ICONS } from "../../src/icons";

const SVG_NS = "http://www.w3.org/2000/svg";

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function svgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string>,
  children: Node[] = [],
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

/** An icon of the app. */
export const icon = (name: keyof typeof ICONS): HTMLSpanElement => element("span", { className: "icon", innerHTML: ICONS[name] });

export function mount(id: string, ...nodes: Node[]): void {
  document.getElementById(id)?.replaceChildren(...nodes);
}
