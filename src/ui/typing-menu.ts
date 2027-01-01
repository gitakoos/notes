import { Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { ICONS } from "../icons";
import { choicesFor, matching, typedAt, type Typed } from "../pass/typed";
import { isPhone } from "../phone";
import { button, el, icon } from "./dom";

const GAP_PX = 4;

/** Something that can be put into a text or done with it. */
export interface Command {
  label: string;
  icon: string;
  /** Other words it is found by. */
  words?: string;
  /** Faint letters at its right. */
  hint?: string;
  run: () => void;
}

export interface MenuSource {
  /** The titles of the notes a link can go to. */
  titles(): readonly string[];
  /** What `/` offers. */
  commands(): readonly Command[];
  /** What `@` offers besides the notes. */
  callable(): readonly Command[];
}

/** What is offered while something is typed, under it. */
class TypingMenu {
  private readonly node = el("div", "context-menu typing-menu");
  private choices: Command[] = [];
  private at = 0;
  /** Where Escape closed it: it stays closed there. */
  private closedAt: number | null = null;

  constructor(
    private readonly view: EditorView,
    private readonly source: MenuSource,
  ) {
    this.node.hidden = true;
    this.node.addEventListener("mousedown", (event) => event.preventDefault());
    document.body.append(this.node);
  }

  get isOpen(): boolean {
    return !this.node.hidden;
  }

  update({ docChanged, selectionSet, focusChanged, transactions, view }: ViewUpdate): void {
    if (view.state.readOnly) return this.close();
    const isTyped = docChanged && transactions.some((transaction) => transaction.isUserEvent("input") || transaction.isUserEvent("delete"));
    if (!isTyped && !(this.isOpen && (docChanged || selectionSet || focusChanged))) return;
    const typed = view.hasFocus ? this.typed() : null;
    if (typed?.from !== this.closedAt) this.closedAt = null;
    if (!typed || this.closedAt !== null) return this.close();
    this.choices = this.choicesOf(typed);
    if (!this.choices.length) return this.close();
    this.at = 0;
    this.draw();
    view.requestMeasure({ key: this, read: () => view.coordsAtPos(typed.from), write: (coords) => coords && this.place(coords.left, coords.top, coords.bottom) });
  }

  destroy(): void {
    this.node.remove();
  }

  move(step: 1 | -1): boolean {
    if (!this.isOpen) return false;
    this.at = (this.at + step + this.choices.length) % this.choices.length;
    this.draw();
    return true;
  }

  choose(): boolean {
    const choice = this.choices[this.at];
    if (!this.isOpen || !choice) return false;
    this.close();
    choice.run();
    return true;
  }

  dismiss(): boolean {
    if (!this.isOpen) return false;
    this.closedAt = this.typed()?.from ?? null;
    this.close();
    return true;
  }

  close(): void {
    this.node.hidden = true;
  }

  private typed(): Typed | null {
    const { main } = this.view.state.selection;
    return main.empty && !this.view.state.readOnly ? typedAt(this.view.state.doc.toString(), main.head) : null;
  }

  private choicesOf({ sign, words, from }: Typed): Command[] {
    const notes = (): Command[] => choicesFor(this.source.titles(), words).map((name) => ({ label: name, icon: ICONS.note, run: () => this.link(from, name) }));
    if (sign === "[[") return notes();
    const others = matching(sign === "/" ? this.source.commands() : this.source.callable(), words).map((command) => ({ ...command, run: () => this.takeOut(from, command.run) }));
    return sign === "/" ? others : [...notes(), ...others];
  }

  /** Puts a link in the place of what was typed. */
  private link(from: number, name: string): void {
    const { head } = this.view.state.selection.main;
    const isClosed = this.view.state.sliceDoc(from, from + 2) === "[[" && this.view.state.sliceDoc(head, head + 2) === "]]";
    const insert = `[[${name}]]`;
    this.view.dispatch({ changes: { from, to: isClosed ? head + 2 : head, insert }, selection: { anchor: from + insert.length }, userEvent: "input.link" });
  }

  /** Takes what was typed out of the text, then does what was chosen. */
  private takeOut(from: number, run: () => void): void {
    this.view.dispatch({ changes: { from, to: this.view.state.selection.main.head }, userEvent: "command" });
    run();
  }

  private draw(): void {
    this.node.replaceChildren(
      ...this.choices.map(({ label, icon: glyph, hint }, index) =>
        button(`context-item${index === this.at ? " is-current" : ""}`, [icon(glyph), el("span", "context-label", [label]), hint ? el("span", "context-hint", [hint]) : null], () => {
          this.at = index;
          this.choose();
        }),
      ),
    );
    this.node.hidden = false;
    this.node.children[this.at]?.scrollIntoView({ block: "nearest" });
  }

  private place(left: number, top: number, bottom: number): void {
    const { offsetWidth: width, offsetHeight: height } = this.node;
    if (isPhone) return this.keepInSight(bottom, height);
    const isOver = bottom + GAP_PX + height > (window.visualViewport?.height ?? window.innerHeight);
    this.node.style.left = `${Math.round(Math.max(GAP_PX, Math.min(left, window.innerWidth - width - GAP_PX)))}px`;
    this.node.style.top = `${Math.round(isOver ? Math.max(GAP_PX, top - height - GAP_PX) : bottom + GAP_PX)}px`;
  }

  /** On a phone the menu stands at the bottom: the line that is typed is moved over it. */
  private keepInSight(bottom: number, height: number): void {
    const covered = bottom + GAP_PX + height - window.innerHeight;
    if (covered > 0) this.view.dom.closest(".content")?.scrollBy({ top: covered });
  }
}

export const isTypingMenuOpen = (): boolean => document.querySelector(".typing-menu:not([hidden])") !== null;

/** Offers the notes after `[[` and `@`, and what can be put into the text after `/`. */
export function typingMenu(source: MenuSource): Extension {
  const plugin = ViewPlugin.define((view) => new TypingMenu(view, source));
  const run = (act: (menu: TypingMenu) => boolean) => (view: EditorView): boolean => {
    const menu = view.plugin(plugin);
    return menu !== null && act(menu);
  };
  return [
    plugin,
    Prec.highest(
      keymap.of([
        { key: "ArrowDown", run: run((menu) => menu.move(1)) },
        { key: "ArrowUp", run: run((menu) => menu.move(-1)) },
        { key: "Enter", run: run((menu) => menu.choose()) },
        { key: "Tab", run: run((menu) => menu.choose()) },
        { key: "Escape", run: run((menu) => menu.dismiss()) },
      ]),
    ),
  ];
}
