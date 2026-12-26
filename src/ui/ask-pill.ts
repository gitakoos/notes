import { StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { notify } from "../app-store";
import { toNoteText } from "../assistant/answer";
import { ask, assistantError, assistantName, isReady, readFiles, whereItGoes, type Asked } from "../assistant/ask";
import { askedAs } from "../assistant/files";
import { materialText, rules, userMessage } from "../assistant/question";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { AskBox, type Chosen } from "./ask-box";
import { el } from "./dom";
import type { ContextMenu } from "./popover";

/** What is typed in a note to call the assistant there. */
export const CALL = "@lumo";

export interface PillHost {
  /** The note, with the mark where the answer goes in its text. */
  note(): { title: string; text: string };
  /** Puts the answer in the place of the pill; false when it is too long for the note. */
  write(answer: string): boolean;
  /** Takes the pill away; what was typed to call it comes back when it was only closed. */
  close(): void;
  attach(files: readonly Chosen[]): void;
}

/** The assistant called into a note: what is asked in it is written where it stands. */
export class AskPill {
  readonly node: HTMLElement;
  private readonly box: AskBox;
  private readonly name = el("span", "ask-name");
  private readonly draft = el("p", "ask-draft");
  private asked: Asked | null = null;
  /** Counts the questions, so an answer to a stopped one is dropped. */
  private turn = 0;

  constructor(
    actions: Actions,
    menu: ContextMenu,
    private readonly host: PillHost,
  ) {
    this.box = new AskBox(TEXT.askHereHint, actions, { send: (question, files) => void this.send(question, files), stop: () => this.stop() }, true);
    this.draft.hidden = true;
    this.node = el("div", "ask-pill", [this.name, this.box.node, this.draft]);
    this.node.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || menu.isOpen) return;
      event.preventDefault();
      if (this.box.isBusy) this.stop();
      else host.close();
    });
    this.update();
  }

  /** Shows who is asked now, after the settings may have changed. */
  update(): void {
    this.name.textContent = assistantName();
    this.name.title = whereItGoes();
    this.box.update();
  }

  focus(): void {
    this.box.focus();
  }

  stop(): void {
    this.turn++;
    this.asked?.stop();
    this.asked = null;
    this.draft.hidden = true;
    this.box.setBusy(false);
  }

  private async send(question: string, files: readonly Chosen[]): Promise<void> {
    const turn = ++this.turn;
    this.box.setBusy(true);
    this.draft.textContent = TEXT.askWaiting;
    this.draft.hidden = false;
    try {
      const read = await readFiles(files.map(({ file }) => file).filter(({ name }) => askedAs(name)));
      if (turn !== this.turn) return;
      this.asked = ask([rules("here"), userMessage(question, materialText({ note: this.host.note() }), read)], (text) => {
        this.draft.textContent = text || TEXT.askWaiting;
        this.draft.scrollTop = this.draft.scrollHeight;
      });
      const answer = await this.asked.answer;
      if (turn !== this.turn) return;
      if (!this.host.write(toNoteText(answer))) {
        this.stop();
        this.draft.hidden = false;
        return this.box.complain(TEXT.doesNotFit);
      }
      this.host.attach(files.filter(({ attach }) => attach));
    } catch (error) {
      if (turn !== this.turn) return;
      this.stop();
      this.box.complain(assistantError(error));
      this.box.focus();
    }
  }
}

class PillWidget extends WidgetType {
  constructor(private readonly pill: AskPill) {
    super();
  }

  override eq(other: PillWidget): boolean {
    return other.pill === this.pill;
  }

  override toDOM(): HTMLElement {
    return this.pill.node;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

export interface Placed {
  pill: AskPill;
  at: number;
}

export const placePill = StateEffect.define<Placed | null>();

/** The pill in the text, if there is one. It is not part of the text, so it never gets into the saved note. */
export const pillField = StateField.define<Placed | null>({
  create: () => null,
  update(placed, transaction) {
    const asked = transaction.effects.find((effect) => effect.is(placePill));
    if (asked) return asked.value as Placed | null;
    return placed && transaction.docChanged ? { ...placed, at: transaction.changes.mapPos(placed.at, 1) } : placed;
  },
  provide: (field) => EditorView.decorations.from(field, (placed) => (placed ? Decoration.set(Decoration.widget({ widget: new PillWidget(placed.pill), side: 1 }).range(placed.at)) : Decoration.none)),
});

/** Notices when the call is typed as a word of its own, takes it out of the text and asks for the pill there. The text stays when there is nobody to call. */
export const callPill = (open: (at: number) => void): Extension => [
  pillField,
  EditorView.inputHandler.of((view, from, to, text) => {
    if (view.state.field(pillField) || view.composing) return false;
    const line = view.state.doc.lineAt(from);
    const typed = view.state.sliceDoc(line.from, from) + text;
    const before = typed.slice(0, -CALL.length);
    if (!typed.toLowerCase().endsWith(CALL) || /[^\s(]$/.test(before)) return false;
    if (!isReady()) {
      notify("error", TEXT.noKey);
      return false;
    }
    const start = line.from + before.length;
    // (several characters can arrive at once, also with something before the call)
    view.dispatch({ changes: start < from ? { from: start, to } : { from, to, insert: text.slice(0, -CALL.length) } });
    open(start);
    return true;
  }),
];
