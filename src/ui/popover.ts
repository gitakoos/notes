import { ICONS } from "../icons";
import { whenUnlocked } from "../lock";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import { button, el, icon, iconButton } from "./dom";
import { FORMATS, toolsFor, type Tool } from "./formats";

export interface MenuItem {
  label: string;
  run: () => void;
  /** A line above this item, between groups. */
  divider?: boolean;
  /** An icon (markup from `ICONS`) before the label. */
  icon?: string;
  /** What stands in the place of the icon. */
  lead?: HTMLElement;
  current?: boolean;
  /** One of a few choices: a dot stands before the chosen one. */
  checked?: boolean;
  /** The keyboard shortcut, shown at the right as a key. */
  keys?: string;
  /** Plain words at the right. */
  hint?: string;
  /** How deep it is in a tree. */
  depth?: number;
}

const MARGIN = 8;
const ANCHOR_GAP = 4;
/** The pointer rests this long on a button before its list opens, and may be away this long before it closes. */
const HOVER_MS = { open: 180, close: 280 };

/** Puts a floating element at x, y (viewport pixels), moved in if it would leave the window or go left of `from`, and on whole screen pixels so it is sharp. */
function place(node: HTMLElement, x: number, y: number, above: boolean, from = 0): void {
  const snap = (value: number): string => `${Math.round(value * devicePixelRatio) / devicePixelRatio}px`;
  node.style.left = "0px";
  node.style.top = "0px";
  const { offsetWidth: width, offsetHeight: height } = node;
  const left = Math.max(from + MARGIN, Math.min(x - (above ? width / 2 : 0), window.innerWidth - width - MARGIN));
  const top = above ? Math.max(MARGIN, y - height - MARGIN) : Math.max(MARGIN, Math.min(y, window.innerHeight - height - MARGIN));
  node.style.left = snap(left);
  node.style.top = snap(top);
}

/** The menu of a right click, or the list under a button. */
export class ContextMenu {
  private readonly node = el("div", "context-menu");
  /** On a phone the menu is a sheet, and this takes the tap beside it. */
  private readonly shade = el("div", "menu-shade");
  /** The button the menu is the list of, while it is open. */
  private anchor: HTMLElement | null = null;
  private at = { x: 0, y: 0 };
  /** Opened by the pointer alone: it closes when the pointer leaves. */
  private isHovered = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.node.hidden = this.shade.hidden = true;
    this.node.addEventListener("pointerenter", () => clearTimeout(this.timer));
    this.node.addEventListener("pointerleave", () => this.hideSoon());
    this.node.addEventListener("mousedown", (event) => event.preventDefault());
    this.shade.addEventListener("click", () => this.hide());
    document.addEventListener("mousedown", (event) => {
      if (!isPhone && !this.node.contains(event.target as Node) && !this.anchor?.contains(event.target as Node)) this.hide();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.hide();
    });
    if (isPhone) return;
    window.addEventListener("blur", () => this.hide());
    window.addEventListener("resize", () => this.hide());
  }

  get isOpen(): boolean {
    return !this.node.hidden;
  }

  /** Opens the list of a button right under it, or closes it when it is open: from its left edge, up to its right edge, or as wide as it is. */
  toggleUnder(anchor: HTMLElement, items: readonly MenuItem[], fit: "start" | "end" | "wide" = "start"): void {
    if (this.anchor === anchor && this.isHovered) {
      this.isHovered = false;
      return;
    }
    if (this.anchor === anchor) {
      this.hide();
      return;
    }
    const at = anchor.getBoundingClientRect();
    this.show(at.left, at.bottom + ANCHOR_GAP, items, fit === "wide" ? at.width : undefined);
    if (fit === "end") place(this.node, at.right - this.node.offsetWidth, at.bottom + ANCHOR_GAP, false);
    this.anchor = anchor;
    anchor.setAttribute("aria-expanded", "true");
  }

  /** Opens the list of a button also when the mouse rests on it; a click on the button then keeps it open. */
  openOnHover(anchor: HTMLElement, items: () => MenuItem[]): void {
    if (isPhone) return;
    anchor.addEventListener("pointerenter", (event) => {
      clearTimeout(this.timer);
      if (event.buttons || this.isOpen) return;
      this.timer = setTimeout(() => {
        if (this.isOpen || !anchor.isConnected) return;
        this.toggleUnder(anchor, items());
        this.isHovered = true;
      }, HOVER_MS.open);
    });
    anchor.addEventListener("pointerdown", () => clearTimeout(this.timer));
    anchor.addEventListener("pointerleave", () => this.hideSoon());
  }

  private hideSoon(): void {
    clearTimeout(this.timer);
    if (this.isHovered) this.timer = setTimeout(() => this.hide(), HOVER_MS.close);
  }

  /** Opens the list of a button at its right, growing upwards when there is no room below; or closes it when it is open. */
  toggleBeside(anchor: HTMLElement, items: readonly MenuItem[]): void {
    if (this.anchor === anchor) {
      this.hide();
      return;
    }
    const at = anchor.getBoundingClientRect();
    this.show(at.right + ANCHOR_GAP, at.top, items);
    if (at.top + this.node.offsetHeight + MARGIN > window.innerHeight) place(this.node, at.right + ANCHOR_GAP, at.bottom - this.node.offsetHeight, false);
    this.anchor = anchor;
    anchor.setAttribute("aria-expanded", "true");
  }

  /** Asks something with a few choices. */
  ask(question: string, choices: readonly MenuItem[]): void {
    this.showUnder(el("h2", "group-name", [question]), choices);
  }

  /** A sheet that has something over its rows. While the app is locked it waits. */
  showUnder(head: HTMLElement, items: readonly MenuItem[]): void {
    whenUnlocked(() => {
      this.show(0, 0, items);
      this.node.prepend(head);
    });
  }

  show(x: number, y: number, items: readonly MenuItem[], width?: number): void {
    this.hide();
    (document.querySelector("dialog[open]") ?? document.body).append(...(isPhone ? [this.shade] : []), this.node);
    this.node.style.width = width ? `${width}px` : "";
    this.node.replaceChildren(
      ...items.flatMap((item, index) => {
        const lead = item.lead ?? (item.icon ? icon(item.icon) : item.checked === undefined ? null : el("span", `check${item.checked ? " is-on" : ""}`));
        const row = button(`context-item${item.current ? " is-current" : ""}`, [lead, el("span", "context-label", [item.label]), item.keys ? el("kbd", "", [item.keys]) : null, item.hint ? el("span", "context-hint", [item.hint]) : null], () => {
          this.hide();
          item.run();
        });
        if (item.checked !== undefined) {
          row.setAttribute("role", "menuitemradio");
          row.setAttribute("aria-checked", String(item.checked));
        }
        if (item.depth) row.style.setProperty("--depth", String(item.depth));
        return item.divider && index > 0 ? [el("div", "context-sep"), row] : [row];
      }),
    );
    this.node.scrollTop = 0;
    this.node.hidden = this.shade.hidden = false;
    this.at = { x, y };
    place(this.node, x, y, false);
  }

  /** Opens another list where the last one was. */
  again(items: readonly MenuItem[]): void {
    this.show(this.at.x, this.at.y, items);
  }

  hide(): void {
    clearTimeout(this.timer);
    this.isHovered = false;
    this.node.hidden = this.shade.hidden = true;
    this.anchor?.setAttribute("aria-expanded", "false");
    this.anchor = null;
  }
}

/** What the format bar does with the text it is shown for. */
export interface TextTools {
  apply(format: Tool): void;
  copy(): void;
  /** Takes the last change back; null when there is none. */
  undo: (() => void) | null;
  /** The assistant, if there is one. */
  ask: { label: string; run: () => void } | null;
}

/** The order of the marks on a phone, where the end of the bar is off the screen: what a list or a quick note needs comes first. */
const PHONE_ORDER: readonly Tool[] = ["task", "list", "mark", "bold", "heading", "link", "quote", "italic", "underline", "strike", "table", "code", "codeblock"];

/** The bar that pops up over selected text: the marks, and copy. On a phone it stands above the keyboard while a note is written, with undo in the place of copy. */
export class FormatBar {
  private readonly node = el("div", "format-bar");
  private tools: TextTools | null = null;
  private readonly undoTool = iconButton(TEXT.undo, ICONS.undo, () => this.tools?.undo?.());
  private readonly askTool = button("pill", "", () => {
    this.hide();
    this.tools?.ask?.run();
  });

  constructor() {
    this.node.hidden = true;
    this.node.addEventListener("mousedown", (event) => event.preventDefault());
    const marks = (isPhone ? FORMATS : toolsFor(true)).map(({ format, label, icon: glyph }) => {
      const b = iconButton(label, glyph, () => {
        if (!isPhone) this.hide();
        this.tools?.apply(format);
      });
      b.classList.toggle("fmt-mark", format === "mark");
      return { format, b };
    });
    if (isPhone) {
      this.node.append(this.undoTool, el("span", "fmt-sep"), ...PHONE_ORDER.map((format) => marks.find((mark) => mark.format === format)!.b), this.askTool);
      document.body.append(this.node);
      return;
    }
    for (const { format, b } of marks) this.node.append(...(format === "heading" ? [el("span", "fmt-sep")] : []), b);
    this.node.append(
      el("span", "fmt-sep"),
      iconButton(TEXT.copy, ICONS.copy, () => {
        this.hide();
        this.tools?.copy();
      }),
      this.askTool,
    );
    document.body.append(this.node);
    document.addEventListener("mousedown", (event) => {
      if (!this.node.contains(event.target as Node)) this.hide();
    });
    document.addEventListener("keydown", () => this.hide());
    window.addEventListener("scroll", () => this.hide(), true);
    window.addEventListener("resize", () => this.hide());
  }

  /** Shows the bar above (x, y), not further left than `from`; on a phone at the bottom. */
  show(x: number, y: number, from: number, tools: TextTools): void {
    this.tools = tools;
    this.askTool.hidden = !tools.ask;
    this.askTool.textContent = tools.ask?.label ?? "";
    this.undoTool.disabled = !tools.undo;
    this.node.hidden = false;
    if (!isPhone) place(this.node, x, y, true, from);
  }

  hide(): void {
    this.node.hidden = true;
  }
}
