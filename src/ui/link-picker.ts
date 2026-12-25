import { Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { linkName, typedLink } from "../pass/links";
import { button, el, icon } from "./dom";
import { ICONS } from "../icons";

const MAX_CHOICES = 8;
const GAP_PX = 4;

/** The titles that fit what is typed, those that start with it first. */
export function choicesFor(titles: readonly string[], typed: string): string[] {
  const word = typed.trim().toLowerCase();
  const names = [...new Set(titles.map(linkName).filter(Boolean))];
  const starts = names.filter((name) => name.toLowerCase().startsWith(word));
  const has = word ? names.filter((name) => !starts.includes(name) && name.toLowerCase().includes(word)) : [];
  return [...starts, ...has].slice(0, MAX_CHOICES);
}

/** The notes to choose from while a link is typed, under it. */
class LinkPicker {
  private readonly node = el("div", "context-menu link-picker");
  private choices: string[] = [];
  private at = 0;

  constructor(
    private readonly view: EditorView,
    private readonly titles: () => readonly string[],
  ) {
    this.node.hidden = true;
    this.node.addEventListener("mousedown", (event) => event.preventDefault());
    document.body.append(this.node);
  }

  get isOpen(): boolean {
    return !this.node.hidden;
  }

  update({ docChanged, selectionSet, focusChanged, transactions, view }: ViewUpdate): void {
    const isTyped = docChanged && transactions.some((transaction) => transaction.isUserEvent("input") || transaction.isUserEvent("delete"));
    if (!isTyped && !(this.isOpen && (docChanged || selectionSet || focusChanged))) return;
    const link = view.hasFocus ? this.link() : null;
    if (!link) return this.close();
    this.choices = choicesFor(this.titles(), link.typed);
    if (!this.choices.length) return this.close();
    this.at = 0;
    this.draw();
    view.requestMeasure({ key: this, read: () => view.coordsAtPos(link.from), write: (coords) => coords && this.place(coords.left, coords.top, coords.bottom) });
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
    const name = this.choices[this.at];
    const link = this.link();
    if (!this.isOpen || !name || !link) return false;
    const { head } = this.view.state.selection.main;
    const isClosed = this.view.state.sliceDoc(head, head + 2) === "]]";
    this.close();
    this.view.dispatch({ changes: { from: link.from, to: isClosed ? head + 2 : head, insert: `${name}]]` }, selection: { anchor: link.from + name.length + 2 }, userEvent: "input.link" });
    return true;
  }

  close(): void {
    this.node.hidden = true;
  }

  private link(): { from: number; typed: string } | null {
    const { main } = this.view.state.selection;
    if (!main.empty) return null;
    const line = this.view.state.doc.lineAt(main.head);
    const link = typedLink(line.text, main.head - line.from);
    return link && { from: line.from + link.from, typed: link.typed };
  }

  private draw(): void {
    this.node.replaceChildren(
      ...this.choices.map((name, index) =>
        button(`context-item${index === this.at ? " is-current" : ""}`, [icon(ICONS.note), el("span", "context-label", [name])], () => {
          this.at = index;
          this.choose();
        }),
      ),
    );
    this.node.hidden = false;
  }

  private place(left: number, top: number, bottom: number): void {
    const { offsetWidth: width, offsetHeight: height } = this.node;
    const isOver = bottom + GAP_PX + height > (window.visualViewport?.height ?? window.innerHeight);
    this.node.style.left = `${Math.round(Math.max(GAP_PX, Math.min(left, window.innerWidth - width - GAP_PX)))}px`;
    this.node.style.top = `${Math.round(isOver ? Math.max(GAP_PX, top - height - GAP_PX) : bottom + GAP_PX)}px`;
  }
}

/** Offers the notes of the vault after `[[`. */
export function linkPicker(titles: () => readonly string[]): Extension {
  const plugin = ViewPlugin.define((view) => new LinkPicker(view, titles));
  const run = (act: (picker: LinkPicker) => boolean) => (view: EditorView): boolean => {
    const picker = view.plugin(plugin);
    return picker !== null && act(picker);
  };
  const close = (picker: LinkPicker): boolean => {
    const { isOpen } = picker;
    picker.close();
    return isOpen;
  };
  return [
    plugin,
    Prec.highest(
      keymap.of([
        { key: "ArrowDown", run: run((picker) => picker.move(1)) },
        { key: "ArrowUp", run: run((picker) => picker.move(-1)) },
        { key: "Enter", run: run((picker) => picker.choose()) },
        { key: "Tab", run: run((picker) => picker.choose()) },
        { key: "Escape", run: run(close) },
      ]),
    ),
  ];
}
