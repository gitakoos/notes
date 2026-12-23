import { RangeSet, StateEffect, type Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { parseLines, parseMarks, type Line } from "../pass/markdown";
import { el } from "./dom";

/** Asks for the signs to be drawn again (the mouse button went up). */
const redraw = StateEffect.define<null>();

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

const hide = Decoration.replace({});
const dim = Decoration.mark({ class: "md-sign" });

/**
 * Shows the text formatted while it stays plain text: the signs of a mark are only visible where the cursor is in it,
 * so the rest of the note never changes its look when typing starts.
 */
class LiveText {
  decorations: DecorationSet = RangeSet.empty;
  private lines: Line[];
  private pressed = false;

  constructor(view: EditorView) {
    this.lines = parseLines(view.state.doc.toString());
    this.draw(view);
  }

  update(update: ViewUpdate): void {
    if (update.docChanged) this.lines = parseLines(update.state.doc.toString());
    const asked = update.transactions.some((transaction) => transaction.reconfigured || transaction.effects.some((effect) => effect.is(redraw)));
    if (update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged || asked) this.draw(update.view);
  }

  press(): void {
    this.pressed = true;
  }

  release(view: EditorView): void {
    if (!this.pressed) return;
    this.pressed = false;
    view.dispatch({ effects: redraw.of(null) });
  }

  private draw(view: EditorView): void {
    const { main } = view.state.selection;
    const cursor = view.state.facet(EditorView.editable) && view.hasFocus && main.empty && !this.pressed ? main.head : -1;
    const src = view.state.doc.toString();
    const out: Range<Decoration>[] = [];
    for (const { from, to } of view.visibleRanges) {
      const first = view.state.doc.lineAt(from).number - 1;
      const last = view.state.doc.lineAt(to).number - 1;
      for (let index = first; index <= last; index++) this.drawLine(src, index, cursor, out);
    }
    this.decorations = Decoration.set(out, true);
  }

  private drawLine(src: string, index: number, cursor: number, out: Range<Decoration>[]): void {
    const line = this.lines[index];
    if (!line) return;
    const has = (from: number, to: number): boolean => cursor >= from && cursor <= to;
    const whole = (className: string): void => void out.push(Decoration.line({ class: className }).range(line.from));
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
    const showSign = cursor >= line.from && cursor < line.contentFrom;
    if (line.kind === "quote") {
      whole("md-quote");
      if (line.contentFrom > line.from) out.push((showSign ? dim : hide).range(line.from, line.contentFrom));
    } else if (line.kind !== "text") {
      out.push(Decoration.line({ class: "md-item", attributes: { style: `--depth: ${line.indent}` } }).range(line.from));
      const sign = line.kind === "bullet" ? "•" : src.slice(line.from, line.contentFrom).trim();
      out.push((showSign ? dim : Decoration.replace({ widget: new ListSign(sign) })).range(line.from, line.contentFrom));
    }
    for (const mark of parseMarks(src, line.contentFrom, line.to)) {
      const signs = has(mark.from, mark.to) ? dim : hide;
      out.push(signs.range(mark.from, mark.innerFrom), Decoration.mark({ class: `md-${mark.kind}` }).range(mark.innerFrom, mark.innerTo), signs.range(mark.innerTo, mark.to));
    }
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
  },
  provide: (plugin) =>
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
});
