import { history, historyKeymap, isolateHistory, indentWithTab, standardKeymap, undo, undoDepth } from "@codemirror/commands";
import { Compartment, EditorSelection, EditorState, Transaction, type Extension } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { formatAtCursor, nextLineSign, plainText, snapToMarks, toggleFormat, type Format } from "../pass/markdown";
import type { Range } from "../pass/search";
import { fitIn } from "../assistant/answer";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import { callPill, pillField, placePill, type AskPill } from "./ask-pill";
import { formatOf } from "./formats";
import { foundPlaces, showPlaces } from "./found";
import { liveText } from "./live-text";

/** The part of a text that differs from another, so only that is replaced and the cursor stays. */
function difference(old: string, next: string): { from: number; to: number; insert: string } {
  let from = 0;
  while (from < old.length && from < next.length && old[from] === next[from]) from++;
  let tail = 0;
  while (tail < old.length - from && tail < next.length - from && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  return { from, to: old.length - tail, insert: next.slice(from, next.length - tail) };
}

/** Enter in a list or a quote goes on with it, and on an empty item ends it. */
function continueList(view: EditorView): boolean {
  const { main } = view.state.selection;
  const line = view.state.doc.lineAt(main.head);
  const { sign, ends } = nextLineSign(line.text);
  if (!main.empty || (!sign && !ends) || main.head < line.from + sign.length) return false;
  view.dispatch(
    ends
      ? { changes: { from: line.from, to: line.to }, userEvent: "delete" }
      : { changes: { from: main.head, insert: `\n${sign}` }, selection: { anchor: main.head + 1 + sign.length }, scrollIntoView: true, userEvent: "input" },
  );
  return true;
}

/** A selected part of the text: where it was, as it is in the text, and as it is read. */
export interface Picked {
  from: number;
  raw: string;
  text: string;
}

export interface EditorEvents {
  /** The text was changed by the user, with keys or with a mark. */
  changed(): void;
  /** A double click while the text is only read. */
  edit(): void;
  /** Escape while writing. */
  done(): void;
  /** Text was selected with the mouse, wherever the button was let go. On a phone: the text is being written. */
  selected(x: number, y: number): void;
  /** The text is not written any more; only told on a phone. */
  unselected(): void;
  /** The assistant was called at this place of the text. */
  call(at: number): void;
}

/** On a phone the line that is written stays this far over the keyboard, so the bar of the tools does not cover it. */
const BAR_PX = 64;

/** The text of a note: one view for reading and for writing, so nothing moves between the two. */
export class Editor {
  readonly view: EditorView;
  private readonly mode = new Compartment();
  private isEditing = false;

  constructor(
    text: string,
    private readonly events: EditorEvents,
  ) {
    this.view = new EditorView({
      state: EditorState.create({
        doc: text,
        extensions: [
          history(),
          keymap.of([{ key: "Enter", run: continueList }, indentWithTab, ...historyKeymap, ...standardKeymap]),
          EditorState.tabSize.of(2),
          EditorView.lineWrapping,
          EditorView.scrollMargins.of(() => (isPhone ? { bottom: BAR_PX } : null)),
          EditorView.contentAttributes.of({ "aria-label": TEXT.noteText, tabindex: "0", ...(isPhone ? { spellcheck: "true", autocorrect: "on", autocapitalize: "sentences" } : { spellcheck: "false" }) }),
          EditorView.clipboardOutputFilter.of((copied) => (this.isEditing ? copied : plainText(copied))),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && update.transactions.some((t) => t.annotation(Transaction.addToHistory) !== false)) events.changed();
            if (isPhone && (update.selectionSet || update.docChanged || update.focusChanged)) this.followWriting();
          }),
          EditorView.domEventHandlers({
            keydown: (event) => this.onKey(event),
            dblclick: (event) => this.onDoubleClick(event),
            mousedown: (event) => {
              if (event.button === 0 && !isPhone) document.addEventListener("mouseup", () => setTimeout(() => this.onSelect(), 0), { once: true });
            },
          }),
          this.mode.of(this.modeExtension(false)),
          liveText,
          foundPlaces,
          callPill((at) => events.call(at)),
        ],
      }),
    });
  }

  get text(): string {
    return this.view.state.doc.toString();
  }

  get selected(): string {
    const { from, to } = this.view.state.selection.main;
    const text = this.view.state.sliceDoc(from, to);
    return this.isEditing ? text : plainText(text);
  }

  /** The selected part, or null when nothing is selected. */
  get picked(): Picked | null {
    const { from, to } = this.view.state.selection.main;
    const raw = this.view.state.sliceDoc(from, to);
    return raw.trim() ? { from, raw, text: plainText(raw) } : null;
  }

  get canUndo(): boolean {
    return this.isEditing && undoDepth(this.view.state) > 0;
  }

  undo(): void {
    undo(this.view);
  }

  get cursor(): number {
    return this.view.state.selection.main.head;
  }

  /** Where the pill of the assistant stands, or null without one. */
  get pillAt(): number | null {
    return this.view.state.field(pillField)?.at ?? null;
  }

  openPill(pill: AskPill, at: number): void {
    this.view.dispatch({ effects: placePill.of({ pill, at }) });
  }

  /** Takes the pill away and types something in its place, if given. */
  closePill(text = ""): void {
    const at = this.pillAt;
    if (at === null) return;
    this.view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, effects: placePill.of(null) });
    this.view.focus();
  }

  /** Puts a text of the assistant in the place of a part of this one, as one step for Ctrl+Z. The pill it came from goes away. */
  write(answer: string, from: number, to: number, isFromPill: boolean): void {
    const { doc } = this.view.state;
    const { text: insert, drop } = fitIn(doc.sliceString(doc.lineAt(from).from, from), doc.sliceString(to, doc.lineAt(to).to), answer);
    const start = from - drop;
    this.view.dispatch({
      changes: { from: start, to, insert },
      selection: { anchor: start + insert.length },
      effects: isFromPill ? placePill.of(null) : [],
      annotations: isolateHistory.of("full"),
      userEvent: "input.assistant",
      scrollIntoView: true,
    });
    this.view.focus();
  }

  setEditing(on: boolean): void {
    if (on === this.isEditing) return;
    this.isEditing = on;
    this.view.dispatch({ effects: this.mode.reconfigure(this.modeExtension(on)) });
    if (isPhone) this.followWriting();
  }

  /** Replaces the text with a newer one from outside; Ctrl+Z does not take it back. */
  setText(text: string): void {
    if (text !== this.text) this.view.dispatch({ changes: difference(this.text, text), annotations: Transaction.addToHistory.of(false) });
  }

  focusEnd(): void {
    this.view.focus();
    this.view.dispatch({ selection: { anchor: this.view.state.doc.length }, scrollIntoView: true });
  }

  /** Selects a part of the text and brings it to the middle of the window. */
  reveal(from: number, to: number): void {
    const { length } = this.view.state.doc;
    this.view.focus();
    this.view.dispatch({ selection: { anchor: Math.min(from, length), head: Math.min(to, length) }, effects: EditorView.scrollIntoView(Math.min(from, length), { y: "center" }) });
  }

  /** Marks what was found and brings the current one to the middle of the window; the cursor stays where it is. */
  showFound(places: readonly Range[], current: number): void {
    const at = places[current];
    this.view.dispatch({ effects: [showPlaces.of({ places, current }), ...(at ? [EditorView.scrollIntoView(at.from, { y: "center" })] : [])] });
  }

  selectAll(): void {
    this.view.focus();
    this.view.dispatch({ selection: { anchor: 0, head: this.view.state.doc.length } });
  }

  /** Types something in the place of the selection. */
  insert(text: string): void {
    this.view.focus();
    this.view.dispatch(this.view.state.replaceSelection(text), { scrollIntoView: true, userEvent: "input.paste" });
  }

  format(format: Format): void {
    const { from, to } = this.view.state.selection.main;
    const edit = from === to ? formatAtCursor(this.text, from, format) : toggleFormat(this.text, ...snapToMarks(this.text, from, to), format);
    if (edit.text === this.text) return;
    this.view.dispatch({ changes: difference(this.text, edit.text), selection: EditorSelection.range(edit.start, edit.end), userEvent: "input.format" });
  }

  private modeExtension(on: boolean): Extension {
    return [EditorView.editable.of(on), EditorState.readOnly.of(!on), on ? placeholder(TEXT.noteText) : []];
  }

  private onKey(event: KeyboardEvent): boolean {
    if (event.key === "Escape" && this.isEditing) {
      this.events.done();
      return true;
    }
    const format = formatOf(event);
    if (!format || this.view.state.selection.main.empty) return false;
    event.preventDefault();
    this.format(format);
    return true;
  }

  private onDoubleClick(event: MouseEvent): boolean {
    if (this.isEditing) return false;
    const at = this.view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? this.view.state.doc.length;
    this.events.edit();
    this.view.focus();
    this.view.dispatch({ selection: { anchor: at } });
    event.preventDefault();
    return true;
  }

  /** On a phone the tools stay while the text is written, with a selection or without one. */
  private followWriting(): void {
    if (this.isEditing && this.view.hasFocus) this.events.selected(0, 0);
    else this.events.unselected();
  }

  private onSelect(): void {
    const { main } = this.view.state.selection;
    if (main.empty || !this.view.state.sliceDoc(main.from, main.to).trim()) return;
    const end = this.view.coordsAtPos(main.to, -1);
    const start = this.view.coordsAtPos(main.from, 1) ?? end;
    if (start) this.events.selected(start.top === end?.top ? (start.left + end.right) / 2 : start.left, start.top);
  }
}
