import { history, historyKeymap, isolateHistory, indentWithTab, standardKeymap, undo, undoDepth } from "@codemirror/commands";
import { Compartment, EditorSelection, EditorState, Transaction, type Extension } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { fitsNote, MAX_ITEM_BYTES } from "../pass/lengths";
import { formatAtCursor, nextLineSign, parseLines, plainText, snapToMarks, toggleFormat, type Edit } from "../pass/markdown";
import type { Range } from "../pass/search";
import { nextInLink, pasteLink, toggleWebLink } from "../pass/web-link";
import { reminderMark } from "../pass/reminders";
import { cellAt, EMPTY_TABLE, rowBelow, type TableEdit } from "../pass/table";
import { fitIn } from "../assistant/answer";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import { callPill, pillField, placePill, type AskPill } from "./ask-pill";
import { formatOf, type Tool } from "./formats";
import { foundPlaces, showPlaces } from "./found";
import { liveText } from "./live-text";
import { changeTable, tableKeys } from "./table-keys";
import { drawAgain, textWorld, type TextWorld } from "./text-world";
import { isTypingMenuOpen, typingMenu, type MenuSource } from "./typing-menu";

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
  if (view.state.readOnly) return false;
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

/** Enter and Tab go through the link that is written: from its words to its address, then out of it. */
function goOnInLink(view: EditorView): boolean {
  const { main } = view.state.selection;
  const next = view.state.readOnly || !main.empty ? null : nextInLink(view.state.doc.toString(), main.head);
  if (next === null) return false;
  view.dispatch({ selection: { anchor: next }, scrollIntoView: true });
  return true;
}

/** A selected part of the text: where it was, as it is in the text, and as it is read. */
export interface Picked {
  from: number;
  raw: string;
  text: string;
}

export interface EditorEvents extends MenuSource {
  /** The text was changed by the user, with keys or with a mark. */
  changed(): void;
  /** A double click while the text is only read. */
  edit(): void;
  /** Escape while writing. */
  done(): void;
  /** Text was selected with the mouse, wherever the button was let go, from `y` down to `bottom`. On a phone: the text is being written. */
  selected(x: number, y: number, bottom: number): void;
  /** The text is not written any more; only told on a phone. */
  unselected(): void;
  /** The assistant was called at this place of the text; null where it cannot be. */
  call: ((at: number) => void) | null;
  /** Pictures were pasted. */
  pasted(files: readonly File[]): void;
  /** The bytes the text may take, beside the title and the fields. */
  room(): number;
  /** What was pasted is longer than the room that is left. */
  tooLong(): void;
  /** Nothing can be changed in the text, a task cannot be ticked either. */
  isFixed(): boolean;
}

const nothing = (): void => undefined;
/** For a text that is only shown. */
export const SILENT: EditorEvents = { changed: nothing, edit: nothing, done: nothing, selected: nothing, unselected: nothing, call: nothing, pasted: nothing, room: () => MAX_ITEM_BYTES, tooLong: nothing, isFixed: () => true, titles: () => [], commands: () => [], callable: () => [] };

/** On a phone the line that is written stays this far over the keyboard, so the bar of the tools does not cover it. */
const BAR_PX = 64;

/** Keeps every change out but the ones that bring a newer text. */
const fixedText = (isFixed: () => boolean): Extension => EditorState.transactionFilter.of((change) => (change.docChanged && change.annotation(Transaction.addToHistory) !== false && isFixed() ? [] : change));

/** Lets nothing in that would make the text longer than a note can be. */
const lengthLimit = (room: () => number, tooLong: () => void): Extension =>
  EditorState.transactionFilter.of((change) => {
    const { newDoc, startState } = change;
    if (!change.docChanged || !change.isUserEvent("input") || fitsNote(newDoc.toString(), startState.doc.toString(), room())) return change;
    if (change.isUserEvent("input.paste") || change.isUserEvent("input.drop")) queueMicrotask(tooLong);
    return [];
  });

/** The text of a note: one view for reading and for writing, so nothing moves between the two. */
export class Editor {
  readonly view: EditorView;
  private readonly mode = new Compartment();
  private isEditing = false;

  constructor(
    text: string,
    private readonly events: EditorEvents,
    world: TextWorld | null = null,
  ) {
    this.view = new EditorView({
      state: EditorState.create({
        doc: text,
        extensions: [
          history(),
          fixedText(events.isFixed),
          lengthLimit(events.room, () => events.tooLong()),
          typingMenu(events),
          world ? textWorld.of(world) : [],
          keymap.of([{ key: "Enter", run: goOnInLink }, { key: "Tab", run: goOnInLink }]),
          tableKeys,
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
            paste: (event) => this.onPaste(event),
            dblclick: (event) => this.onDoubleClick(event),
            mousedown: (event) => {
              if (event.button === 0 && !isPhone) document.addEventListener("mouseup", () => setTimeout(() => this.onSelect(), 0), { once: true });
            },
          }),
          this.mode.of(this.modeExtension(false)),
          liveText,
          foundPlaces,
          events.call ? callPill(events.call) : pillField,
        ],
      }),
    });
  }

  /** Whether the list of what can be typed is open. */
  get isOffering(): boolean {
    return isTypingMenuOpen();
  }

  get text(): string {
    return this.view.state.doc.toString();
  }

  /** How many characters the text has. */
  get length(): number {
    return this.view.state.doc.length;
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

  /** Puts a reminder in the place of the selection, as a word of its own. */
  remind(at: Date): void {
    const { state } = this.view;
    const { main } = state.selection;
    const words = state.sliceDoc(main.from, main.to);
    const from = main.from + (words.length - words.trimStart().length);
    const to = from + words.trim().length;
    const isBeside = /[\p{L}\p{N}_/]$/u.test(state.sliceDoc(Math.max(0, from - 1), from));
    const isOpen = /^(?:$|[\p{L}\p{N}_:]|\n)/u.test(state.sliceDoc(to, to + 1));
    const insert = `${isBeside ? " " : ""}${reminderMark(at)}${isOpen ? " " : ""}`;
    this.view.focus();
    this.view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true, userEvent: "input.paste" });
  }

  /** Draws again what the text shows from outside of it. */
  drawAgain(): void {
    drawAgain(this.view);
  }

  /** Puts a mark on a line of its own at the cursor, or at the end while the note is only read. */
  insertLine(mark: string): void {
    const at = this.isEditing ? this.view.state.selection.main.to : this.view.state.doc.length;
    const line = this.view.state.doc.lineAt(at);
    const before = line.text.slice(0, at - line.from).trim() ? "\n" : "";
    const after = line.text.slice(at - line.from).trim() || line.number === this.view.state.doc.lines ? "\n" : "";
    const insert = before + mark + after;
    this.view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, scrollIntoView: true, userEvent: "input.paste" });
  }

  /** Gives the line of the cursor another sign, like that of a list or a heading. */
  signLine(sign: string): void {
    const line = parseLines(this.text).find(({ to }) => this.cursor <= to)!;
    const words = this.view.state.sliceDoc(line.contentFrom, line.to);
    this.view.focus();
    this.view.dispatch({ changes: { from: line.from, to: line.to, insert: sign + words }, selection: { anchor: line.from + sign.length + words.length }, scrollIntoView: true, userEvent: "input.format" });
  }

  /** Brings a heading of the note to the top of the window. */
  showHeading(words: string): void {
    const wanted = words.trim().toLowerCase();
    const line = parseLines(this.text).find(({ kind, contentFrom, to }) => kind === "heading" && plainText(this.text.slice(contentFrom, to)).trim().toLowerCase() === wanted);
    if (line) this.view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: "start" }) });
  }

  /** Changes the table the cursor is in. */
  changeTable(change: (src: string, place: NonNullable<ReturnType<typeof cellAt>>) => TableEdit): void {
    changeTable(this.view, change);
  }

  get isInTable(): boolean {
    return cellAt(this.text, this.cursor) !== null;
  }

  format(format: Tool): void {
    const { from, to } = this.view.state.selection.main;
    if (format === "table") {
      if (this.isInTable) return this.changeTable((_, place) => rowBelow(place));
      this.insertLine(EMPTY_TABLE);
      const cell = parseLines(this.text).filter((line) => line.row?.isHead && line.from <= this.cursor).at(-1)?.row?.cells[0];
      if (cell) this.view.dispatch({ selection: { anchor: cell.from } });
      return this.view.focus();
    }
    if (format === "link") return this.link(from, to);
    if (format === "reminder") return;
    if (format === "web") {
      this.view.focus();
      return this.apply(toggleWebLink(this.text, from, to), "input.format");
    }
    this.apply(from === to ? formatAtCursor(this.text, from, format) : toggleFormat(this.text, ...snapToMarks(this.text, from, to), format), "input.format");
  }

  private apply({ text, start, end }: Edit, userEvent: string): void {
    if (text !== this.text) this.view.dispatch({ changes: difference(this.text, text), selection: EditorSelection.range(start, end), userEvent });
  }

  /** Puts a text from the clipboard in the place of the selection; an address makes a link of the selected words. */
  paste(text: string): void {
    if (!this.linkSelected(text)) this.insert(text);
  }

  private linkSelected(pasted: string): boolean {
    const { from, to } = this.view.state.selection.main;
    const edit = pasteLink(this.text, from, to, pasted);
    if (edit) this.apply(edit, "input.paste");
    return edit !== null;
  }

  /** Makes a link of the selected words, or starts one, which brings the list of the notes. */
  private link(from: number, to: number): void {
    const words = this.view.state.sliceDoc(from, to).replace(/[[\]|\n]+/g, " ").trim();
    const insert = words ? `[[${words}]]` : "[[";
    this.view.focus();
    this.view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: "input.link" });
  }

  /** An address over selected words, or pictures; when there are words with them, as from a table program, those are meant. */
  private onPaste(event: ClipboardEvent): boolean {
    if (this.isEditing && this.linkSelected(event.clipboardData?.getData("text/plain") ?? "")) {
      event.preventDefault();
      return true;
    }
    const files = [...(event.clipboardData?.files ?? [])].filter(({ type }) => type.startsWith("image/"));
    if (!this.isEditing || !files.length || event.clipboardData?.getData("text/plain").trim()) return false;
    event.preventDefault();
    this.events.pasted(files);
    return true;
  }

  private modeExtension(on: boolean): Extension {
    return [EditorView.editable.of(on), EditorState.readOnly.of(!on), on ? placeholder(TEXT.writeHint) : []];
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

  /** Starts writing at this place of the window. */
  writeAt(x: number, y: number): void {
    const at = this.view.posAtCoords({ x, y }) ?? this.view.state.doc.length;
    this.events.edit();
    this.view.focus();
    this.view.dispatch({ selection: { anchor: at } });
  }

  private onDoubleClick(event: MouseEvent): boolean {
    if (this.isEditing) return false;
    this.writeAt(event.clientX, event.clientY);
    event.preventDefault();
    return true;
  }

  /** On a phone the tools stay while the text is written, with a selection or without one. */
  private followWriting(): void {
    if (this.isEditing && this.view.hasFocus) this.events.selected(0, 0, 0);
    else this.events.unselected();
  }

  private onSelect(): void {
    const { main } = this.view.state.selection;
    if (main.empty || !this.view.state.sliceDoc(main.from, main.to).trim()) return;
    const end = this.view.coordsAtPos(main.to, -1);
    const start = this.view.coordsAtPos(main.from, 1) ?? end;
    if (start) this.events.selected(start.top === end?.top ? (start.left + end.right) / 2 : start.left, start.top, (end ?? start).bottom);
  }
}
