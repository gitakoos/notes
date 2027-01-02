import { RangeSet, type Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { formatLongMoment, formatMoment } from "../format";
import { ICONS } from "../icons";
import { parseLines, parseMarks, type Cell, type Line, type Mark } from "../pass/markdown";
import { fromClockTime } from "../pass/reminders";
import { TEXT } from "../text";
import { el, icon } from "./dom";
import { drawAgain, isDrawAgain, textWorld, type Picture, type TextWorld } from "./text-world";

class ListSign extends WidgetType {
  constructor(private readonly sign: string) {
    super();
  }

  override eq(other: ListSign): boolean {
    return other.sign === this.sign;
  }

  override toDOM(): HTMLElement {
    return el("span", "md-item-sign", [this.sign]);
  }
}

/** The box of a task. It can be ticked while the note is only read, too. */
class TaskBox extends WidgetType {
  constructor(private readonly isDone: boolean) {
    super();
  }

  override eq(other: TaskBox): boolean {
    return other.isDone === this.isDone;
  }

  override toDOM(view: EditorView): HTMLElement {
    const box = el("span", `md-item-sign md-box${this.isDone ? " is-done" : ""}`);
    box.setAttribute("role", "checkbox");
    box.setAttribute("aria-checked", String(this.isDone));
    box.setAttribute("aria-label", TEXT.fmtTask);
    box.addEventListener("mousedown", (event) => event.preventDefault());
    box.addEventListener("click", () => {
      const { from, text } = view.state.doc.lineAt(view.posAtDOM(box));
      const { boxAt, isDone } = parseLines(text)[0]!;
      if (boxAt !== undefined) view.dispatch({ changes: { from: from + boxAt, to: from + boxAt + 1, insert: isDone ? " " : "x" }, userEvent: "input.tick" });
    });
    return box;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/** A picture in the text, or its name while it is not there. */
class PictureBox extends WidgetType {
  private readonly url: string;

  constructor(
    private readonly name: string,
    private readonly picture: Picture,
    private readonly width: number | null,
  ) {
    super();
    this.url = typeof picture === "string" ? picture : picture.url;
  }

  override eq(other: PictureBox): boolean {
    return other.url === this.url && other.name === this.name && other.width === this.width;
  }

  override toDOM(view: EditorView): HTMLElement {
    if (typeof this.picture === "string") return el("span", this.picture === "loading" ? "md-picture skeleton" : "md-lost", this.picture === "loading" ? [] : [this.name]);
    const image = el("img");
    image.alt = this.name;
    image.draggable = false;
    image.addEventListener("load", () => view.requestMeasure());
    image.src = this.url;
    if (this.width) image.style.width = `${this.width}px`;
    const box = el("span", "md-picture", [image]);
    box.dataset.file = this.name;
    return box;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

/** A reminder, with its time as people write it. */
class ReminderChip extends WidgetType {
  private readonly isOver: boolean;

  constructor(
    private readonly at: string,
    isDone: boolean,
  ) {
    super();
    this.isOver = isDone || fromClockTime(at) <= new Date();
  }

  override eq(other: ReminderChip): boolean {
    return other.at === this.at && other.isOver === this.isOver;
  }

  override toDOM(view: EditorView): HTMLElement {
    const date = fromClockTime(this.at);
    const chip = el("span", `md-reminder${this.isOver ? " is-over" : ""}`, [icon(ICONS.bell), formatMoment(date.toISOString())]);
    chip.title = formatLongMoment(date);
    chip.addEventListener("mousedown", (event) => event.preventDefault());
    chip.addEventListener("click", () => view.state.facet(textWorld)?.openReminder(view, view.posAtDOM(chip), this.at, chip));
    return chip;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/** A cell with nothing in it, not even a space. */
class EmptyCell extends WidgetType {
  constructor(private readonly width: string) {
    super();
  }

  override eq(other: EmptyCell): boolean {
    return other.width === this.width;
  }

  override toDOM(): HTMLElement {
    const cell = el("span", "md-cell");
    cell.setAttribute("style", this.width);
    return cell;
  }
}

const hide = Decoration.replace({});
const dim = Decoration.mark({ class: "md-sign" });

/** How a mark looks. What a click on a link goes to stands in the page, so the click finds it. */
function lookOf({ kind, target }: Mark, world: TextWorld | null): { class: string; attributes?: Record<string, string> } {
  if (kind === "web") return { class: "md-link" };
  if (kind === "image") return { class: `md-link${world && !world.hasFile(target!) ? " is-missing" : ""}`, attributes: { "data-file": target! } };
  if (kind === "link") return { class: `md-link${world && !world.hasNote(target!) ? " is-missing" : ""}`, attributes: { "data-note": target! } };
  return { class: `md-${kind}` };
}

/** A link to a web page as a whole, with its address where that shows. */
const wholeLink = (address: string): Decoration => Decoration.mark({ class: "md-web", attributes: { "data-address": address, title: address } });

/** Follows the link that was clicked: while the note is written only with Ctrl. */
function follow(event: MouseEvent, view: EditorView): boolean {
  const world = view.state.facet(textWorld);
  const link = (event.target as Element).closest<HTMLElement>("[data-note], [data-file], [data-address]");
  if (!world || !link || event.button !== 0 || !view.state.selection.main.empty || (view.state.facet(EditorView.editable) && !event.ctrlKey)) return false;
  const { note, file, address } = link.dataset;
  if (note) world.openNote(note);
  else if (file) world.openFile(file);
  else if (address) world.openAddress(address);
  return true;
}

/**
 * Shows the text formatted while it stays plain text: the signs of a mark are only visible where the cursor is in it,
 * so the rest of the note never changes its look when typing starts. A web link, whose address is long, shows whole as
 * long as the note is written, so that nothing moves when it is clicked.
 */
class LiveText {
  decorations: DecorationSet = RangeSet.empty;
  /** The reminders: the cursor goes over one as over a letter. */
  chips: DecorationSet = RangeSet.empty;
  private lines: Line[];
  private isWriting = false;
  private pressed = false;
  /** Where the signs show. It stays while something is being selected, so the text does not move under the pointer; -1 is nowhere. */
  private cursor = -1;

  constructor(view: EditorView) {
    this.lines = parseLines(view.state.doc.toString());
    this.draw(view);
  }

  update(update: ViewUpdate): void {
    if (update.docChanged) {
      this.lines = parseLines(update.state.doc.toString());
      this.cursor = -1;
    }
    const asked = update.transactions.some((transaction) => transaction.reconfigured || transaction.effects.some((effect) => isDrawAgain(effect)));
    if (update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged || asked) this.draw(update.view);
  }

  press(): void {
    this.pressed = true;
  }

  release(view: EditorView): void {
    if (!this.pressed) return;
    this.pressed = false;
    drawAgain(view);
  }

  private draw(view: EditorView): void {
    const { main } = view.state.selection;
    if (!view.state.facet(EditorView.editable) || !view.hasFocus) this.cursor = -1;
    else if (main.empty && !this.pressed) this.cursor = main.head;
    this.isWriting = view.state.facet(EditorView.editable);
    const src = view.state.doc.toString();
    const world = view.state.facet(textWorld);
    const out: Range<Decoration>[] = [];
    for (const { from, to } of view.visibleRanges) {
      const first = view.state.doc.lineAt(from).number - 1;
      const last = view.state.doc.lineAt(to).number - 1;
      for (let index = first; index <= last; index++) this.drawLine(src, index, this.cursor, world, out);
    }
    this.decorations = Decoration.set(out.filter(({ from, to, value }) => from < to || value.spec.widget || value.spec.isLine), true);
    this.chips = Decoration.set(out.filter(({ value }) => value.spec.widget instanceof ReminderChip), true);
  }

  private drawLine(src: string, index: number, cursor: number, world: TextWorld | null, out: Range<Decoration>[]): void {
    const line = this.lines[index];
    if (!line) return;
    const whole = (className: string, style = ""): void => void out.push(Decoration.line({ class: className, isLine: true, ...(style && { attributes: { style } }) }).range(line.from));
    if (line.kind === "fence") {
      if (this.isInBlock(index, cursor)) {
        whole("md-code-line");
        if (line.to > line.from) out.push(dim.range(line.from, line.to));
      } else {
        whole("md-code-line md-fence");
        if (line.to > line.from) out.push(hide.range(line.from, line.to));
      }
      return;
    }
    if (line.kind === "code") return whole("md-code-line");
    if (line.kind === "columns") {
      whole("md-columns");
      return void out.push(hide.range(line.from, line.to));
    }
    if (line.kind === "rule") {
      const isWritten = cursor >= line.from && cursor <= line.to;
      whole(isWritten ? "md-sign" : "md-rule");
      return void (isWritten || out.push(hide.range(line.from, line.to)));
    }
    if (line.row) return this.drawRow(src, line, cursor, world, out);
    const showSign = cursor >= line.from && cursor < line.contentFrom;
    if (line.kind === "quote") {
      whole("md-quote");
      if (line.contentFrom > line.from) out.push((showSign ? dim : hide).range(line.from, line.contentFrom));
    } else if (line.kind === "heading") {
      whole(`md-heading md-h${Math.min(3, line.indent)}`);
      out.push((showSign ? dim : hide).range(line.from, line.contentFrom));
    } else if (line.kind === "task") {
      whole("md-item", `--depth: ${line.indent}`);
      out.push(Decoration.replace({ widget: new TaskBox(line.isDone!) }).range(line.from, line.contentFrom));
      if (line.isDone) out.push(Decoration.mark({ class: "md-done" }).range(line.contentFrom, line.to));
    } else if (line.kind !== "text") {
      whole("md-item", `--depth: ${line.indent}`);
      const sign = line.kind === "bullet" ? "•" : src.slice(line.from, line.contentFrom).trim();
      out.push((showSign ? dim : Decoration.replace({ widget: new ListSign(sign) })).range(line.from, line.contentFrom));
    }
    this.drawMarks(src, line.contentFrom, line.to, cursor, world, out, line.isDone);
  }

  private drawMarks(src: string, from: number, to: number, cursor: number, world: TextWorld | null, out: Range<Decoration>[], isDone = false): void {
    for (const mark of parseMarks(src, from, to)) {
      if (mark.kind === "reminder") {
        out.push(Decoration.replace({ widget: new ReminderChip(mark.target!, isDone) }).range(mark.from, mark.to));
        continue;
      }
      const isWeb = mark.kind === "web";
      const isWritten = (isWeb && this.isWriting) || (cursor >= mark.from && cursor <= mark.to);
      const picture = mark.kind === "image" ? (world?.picture(mark.target!) ?? null) : null;
      if (picture) {
        const width = /\|(\d{1,4})(?:x\d+)?\]\]$/.exec(src.slice(mark.from, mark.to))?.[1];
        const widget = new PictureBox(mark.target!, picture, width ? Number(width) : null);
        out.push(isWritten ? dim.range(mark.from, mark.to) : hide.range(mark.from, mark.to), Decoration.widget({ widget, side: 1 }).range(mark.to));
        continue;
      }
      const signs = isWritten ? dim : hide;
      if (isWeb) out.push(wholeLink(mark.target!).range(mark.from, mark.to));
      out.push(Decoration.mark(lookOf(mark, world)).range(mark.innerFrom, mark.innerTo));
      for (const [start, end] of [[mark.from, mark.innerFrom], [mark.innerTo, mark.to]] as const) if (start < end) out.push(signs.range(start, end));
    }
  }

  /** The cells of a row stand beside each other in the text already; the lines between them are not shown. */
  private drawRow(src: string, line: Line, cursor: number, world: TextWorld | null, out: Range<Decoration>[]): void {
    const { cells, widths, isHead, isLast } = line.row!;
    const all = widths.reduce((sum, width) => sum + width, 0);
    const space = (from: number, to: number): void => void (from < to && out.push(hide.range(from, to)));
    const isBlank = ({ from, to }: Cell): boolean => from === to;
    out.push(Decoration.line({ class: `md-row${isHead ? " is-head" : ""}${isLast ? " is-last" : ""}`, isLine: true }).range(line.from));
    let at = line.from;
    widths.forEach((width, column) => {
      const cell = cells[column];
      const style = `width: ${((width / all) * 100).toFixed(2)}%`;
      if (cell) space(at, cell.start);
      if (!cell || cell.start === cell.end) return void out.push(Decoration.widget({ widget: new EmptyCell(style), side: 1 }).range(cell?.end ?? line.to));
      out.push(Decoration.mark({ class: "md-cell", attributes: { style } }).range(cell.start, cell.end));
      if (!isBlank(cell)) {
        space(cell.start, cell.from);
        // (a space at the end is shown while the cursor is behind it: hidden, the next letter would be read from the wrong side of it)
        space(cursor > cell.to && cursor <= cell.end ? cursor : cell.to, cell.end);
        this.drawMarks(src, cell.from, cell.to, cursor, world, out);
        for (const escaped of src.slice(cell.from, cell.to).matchAll(/\\\|/g)) space(cell.from + escaped.index, cell.from + escaped.index + 1);
      }
      at = cell.end;
    });
    space(at, line.to);
  }

  /** Whether the cursor is in the code block a fence line opens or closes. */
  private isInBlock(index: number, cursor: number): boolean {
    if (cursor < 0) return false;
    const opens = this.lines.slice(0, index).filter((line) => line.kind === "fence").length % 2 === 0;
    let other = index;
    do other += opens ? 1 : -1;
    while (this.lines[other] && this.lines[other]!.kind !== "fence");
    const end = this.lines[other] ?? this.lines.at(-1)!;
    const [first, last] = opens ? [this.lines[index]!, end] : [end, this.lines[index]!];
    return cursor >= first.from && cursor <= last.to;
  }
}

export const liveText = ViewPlugin.fromClass(LiveText, {
  decorations: (plugin) => plugin.decorations,
  eventHandlers: {
    pointerdown() {
      this.press();
    },
    click: follow,
  },
  provide: (plugin) => [
    EditorView.atomicRanges.of((view) => view.plugin(plugin)?.chips ?? RangeSet.empty),
    ViewPlugin.define((view) => {
      const release = (): void => view.plugin(plugin)?.release(view);
      window.addEventListener("pointerup", release);
      window.addEventListener("pointercancel", release);
      return {
        destroy: () => {
          window.removeEventListener("pointerup", release);
          window.removeEventListener("pointercancel", release);
        },
      };
    }),
  ],
});
