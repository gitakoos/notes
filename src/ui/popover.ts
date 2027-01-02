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
/** A number at the end of a row is never cut. */
const COUNT = /^\d+$/;
/** The arm between a row and what changes it: how far they are apart, how wide the arm is at its ends, and how far it stands from the start of a row over it. */
const ARM_LENGTH = 14;
const ARM_WIDTH = 20;
const ARM_INSET = 12;
const arm = (box: string, fill: string, line: string): string => `<svg viewBox="0 0 ${box}" preserveAspectRatio="none" aria-hidden="true"><path class="arm-fill" d="${fill}"/><path class="arm-line" d="${line}"/></svg>`;
const ARMS = {
  right: arm("16 28", "M0 0H1C5 0 5 7 8 7S11 0 15 0H16V28H15C11 28 11 21 8 21S5 28 1 28H0Z", "M1 0C5 0 5 7 8 7S11 0 15 0M1 28C5 28 5 21 8 21S11 28 15 28"),
  below: arm("28 16", "M0 0V1C0 5 7 5 7 8S0 11 0 15V16H28V15C28 11 21 11 21 8S28 5 28 1V0Z", "M0 1C0 5 7 5 7 8S0 11 0 15M28 1C28 5 21 5 21 8S28 11 28 15"),
};
const ANCHOR_GAP = 4;

/** Puts a floating element at x, y (viewport pixels), moved in if it would leave the window or go left of `from`, and on whole screen pixels so it is sharp. */
function place(node: HTMLElement, x: number, y: number, above: boolean, from = 0): void {
  const snap = (value: number): string => `${Math.round(value * devicePixelRatio) / devicePixelRatio}px`;
  node.style.left = "0px";
  node.style.top = "0px";
  const { offsetWidth: width, offsetHeight: height } = node;
  const left = Math.max(MARGIN, Math.min(Math.max(from + MARGIN, x - (above ? width / 2 : 0)), window.innerWidth - width - MARGIN));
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
  private readonly arm = el("div", "menu-arm");
  /** Finds the row the menu is about, also after the list was drawn again. */
  private owner: (() => HTMLElement | null) | null = null;
  private marked: HTMLElement | null = null;
  /** Runs when what `showContent` opened is closed. */
  private closed: (() => void) | null = null;

  constructor() {
    this.node.hidden = this.shade.hidden = this.arm.hidden = true;
    this.node.addEventListener("mousedown", (event) => event.preventDefault());
    this.shade.addEventListener("click", () => this.hide());
    document.addEventListener("mousedown", (event) => {
      if (!isPhone && !this.node.contains(event.target as Node) && !this.anchor?.contains(event.target as Node)) this.hide();
    });
    // (before the text under it, where Escape ends the writing)
    document.addEventListener(
      "keydown",
      (event) => {
        if (!this.isOpen || !this.takesKey(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
      },
      true,
    );
    if (isPhone) return;
    // (the arm would stay behind)
    document.addEventListener("scroll", ({ target }) => !this.arm.hidden && (target as Node).contains(this.marked) && this.hide(), true);
    // (the calendar of a field in it can take the focus of the window)
    window.addEventListener("blur", () => !this.node.contains(document.activeElement) && this.hide());
    window.addEventListener("resize", () => this.hide());
  }

  get isOpen(): boolean {
    return !this.node.hidden;
  }

  /** What a key does while the menu is open: the focus stays where it was, so the selected text does too. */
  private takesKey(key: string): boolean {
    if (key === "Escape") {
      this.hide();
      return true;
    }
    const rows = [...this.node.querySelectorAll<HTMLElement>(".context-item")];
    if (isPhone || !rows.length || this.node.contains(document.activeElement)) return false;
    const at = rows.findIndex((row) => row.classList.contains("is-active"));
    if (key === "Enter" && at >= 0) {
      rows[at]!.click();
      return true;
    }
    if (key !== "ArrowDown" && key !== "ArrowUp") return false;
    const next = key === "ArrowDown" ? (at + 1) % rows.length : (Math.max(at, 0) - 1 + rows.length) % rows.length;
    rows.forEach((row, index) => row.classList.toggle("is-active", index === next));
    rows[next]!.scrollIntoView({ block: "nearest" });
    return true;
  }

  /** Opens the list of a button right under it, or closes it when it is open: from its left edge, up to its right edge, or as wide as it is. */
  toggleUnder(anchor: HTMLElement, items: readonly MenuItem[], fit: "start" | "end" | "wide" = "start"): void {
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

  /** Asks it under a button. */
  askUnder(anchor: HTMLElement, question: string, choices: readonly MenuItem[]): void {
    this.hide();
    this.toggleUnder(anchor, choices, "wide");
    this.node.prepend(el("h2", "group-name", [question]));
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
        const row = button(`context-item${item.current ? " is-current" : ""}`, [lead, el("span", "context-label", [item.label]), item.keys ? el("kbd", "", [item.keys]) : null, item.hint ? el("span", `context-hint${COUNT.test(item.hint) ? " is-count" : ""}`, [item.hint]) : null], () => {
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

  /** Opens something of its own at a place of the window. */
  showContent(x: number, y: number, content: HTMLElement, closed: () => void): void {
    this.show(x, y, []);
    this.node.append(content);
    place(this.node, x, y, false);
    this.closed = closed;
  }

  /** Opens another list where the last one was. */
  again(items: readonly MenuItem[]): void {
    const { owner } = this;
    this.show(this.at.x, this.at.y, items);
    this.about(owner);
  }

  /** Shows which row the menu is about while it is open. */
  about(owner: (() => HTMLElement | null) | null): void {
    this.owner = owner;
    this.mark();
  }

  /** Marks the row again after the list was drawn anew. */
  mark(): void {
    const row = (this.isOpen && this.owner?.()) || null;
    if (row === this.marked) return;
    this.marked?.classList.remove("has-menu", "is-joined");
    row?.classList.add("has-menu");
    row?.classList.toggle("is-joined", !this.arm.hidden);
    this.marked = row;
  }

  /** Opens something at the right of the row it changes, or under it, with an arm from one to the other; where there is no room it opens where the menu was. On a phone it is a sheet. */
  openBeside(owner: () => HTMLElement | null, content: HTMLElement): void {
    const { x, y } = this.at;
    this.show(x, y, []);
    this.node.append(content);
    if (isPhone) return;
    const row = owner()?.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = this.node;
    if (row && row.right + ARM_LENGTH + width + MARGIN <= window.innerWidth) {
      place(this.node, row.right + ARM_LENGTH, row.top - ARM_WIDTH, false);
      this.reach("right", row.right - 1, row.top + (row.height - ARM_WIDTH) / 2);
    } else if (row && row.bottom + ARM_LENGTH + height + MARGIN <= window.innerHeight) {
      place(this.node, row.left, row.bottom + ARM_LENGTH, false);
      this.reach("below", row.left + ARM_INSET, row.bottom - 1);
    } else place(this.node, x, y, false);
    this.about(owner);
  }

  private reach(way: keyof typeof ARMS, left: number, top: number): void {
    const { style } = this.arm;
    const [width, height] = way === "right" ? [ARM_LENGTH + 2, ARM_WIDTH] : [ARM_WIDTH, ARM_LENGTH + 2];
    this.arm.innerHTML = ARMS[way];
    Object.assign(style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    this.node.after(this.arm);
    this.arm.hidden = false;
  }

  hide(): void {
    if (this.node.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.node.hidden = this.shade.hidden = this.arm.hidden = true;
    this.about(null);
    this.anchor?.setAttribute("aria-expanded", "false");
    this.anchor = null;
    const { closed } = this;
    this.closed = null;
    closed?.();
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
  /** Makes a reminder of the selected words, when they are a time. */
  remind: { label: string; run: () => void } | null;
}

/** The order of the marks on a phone, where the end of the bar is off the screen: what a list or a quick note needs comes first. */
const PHONE_ORDER: readonly Tool[] = ["task", "list", "mark", "bold", "heading", "reminder", "link", "web", "quote", "italic", "underline", "strike", "table", "code", "codeblock"];

/** The bar that pops up over selected text: the marks, and copy. On a phone it stands above the keyboard while a note is written, with undo in the place of copy. */
export class FormatBar {
  private readonly node = el("div", "format-bar");
  private tools: TextTools | null = null;
  private readonly undoTool = iconButton(TEXT.undo, ICONS.undo, () => this.tools?.undo?.());
  private readonly askTool = button("pill", "", () => {
    this.hide();
    this.tools?.ask?.run();
  });
  private readonly remindLabel = el("span", "context-label");
  /** Stands under the selected words; on a phone it is the first tool. */
  private readonly remindTool = button(isPhone ? "pill" : "context-item", [icon(ICONS.bell), this.remindLabel], () => {
    this.hide();
    this.tools?.remind?.run();
  });
  private readonly offer = el("div", "context-menu remind-offer", isPhone ? [] : [this.remindTool]);

  constructor() {
    this.node.hidden = this.offer.hidden = true;
    for (const node of [this.node, this.offer]) node.addEventListener("mousedown", (event) => event.preventDefault());
    const marks = (isPhone ? FORMATS : toolsFor(true)).map(({ format, label, icon: glyph }) => {
      const b = iconButton(label, glyph, () => {
        if (!isPhone) this.hide();
        this.tools?.apply(format);
      });
      b.classList.toggle("fmt-mark", format === "mark");
      return { format, b };
    });
    if (isPhone) {
      this.node.append(this.undoTool, this.remindTool, el("span", "fmt-sep"), ...PHONE_ORDER.map((format) => marks.find((mark) => mark.format === format)!.b), this.askTool);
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
    document.body.append(this.node, this.offer);
    document.addEventListener("mousedown", (event) => {
      if (!this.node.contains(event.target as Node) && !this.offer.contains(event.target as Node)) this.hide();
    });
    document.addEventListener("keydown", () => this.hide());
    window.addEventListener("scroll", () => this.hide(), true);
    window.addEventListener("resize", () => this.hide());
  }

  /** Shows the bar above (x, y), not further left than `from` while there is room, and what it offers for a time under `bottom`; on a phone both at the bottom. */
  show(x: number, y: number, bottom: number, from: number, tools: TextTools): void {
    this.tools = tools;
    this.askTool.hidden = !tools.ask;
    this.askTool.textContent = tools.ask?.label ?? "";
    this.undoTool.disabled = !tools.undo;
    this.remindTool.hidden = this.offer.hidden = !tools.remind;
    this.remindLabel.textContent = tools.remind?.label ?? "";
    this.node.hidden = false;
    if (isPhone) return;
    place(this.node, x, y, true, from);
    if (tools.remind) place(this.offer, x - this.offer.offsetWidth / 2, bottom + ANCHOR_GAP, false, from);
  }

  hide(): void {
    this.node.hidden = this.offer.hidden = true;
  }
}
