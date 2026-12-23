import { toNoteText } from "../assistant/answer";
import { ask, assistantError, assistantName, isReady, readFiles, whereItGoes, type Asked } from "../assistant/ask";
import { materialText, rules, userMessage, type ChatMessage, type Material } from "../assistant/question";
import { ICONS } from "../icons";
import { plainText } from "../pass/markdown";
import type { Note } from "../pass/model";
import { settings } from "../settings";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { AskBox, chip, type Chosen } from "./ask-box";
import { button, el, icon, iconButton } from "./dom";
import { Editor, type Picked } from "./editor";
import type { NoteView } from "./note";
import type { ContextMenu } from "./popover";

export interface AskHost {
  /** The open note, or the one with this id, as it is now with what is being typed in it. */
  note(id?: string): Note | null;
  view(): NoteView | null;
}

/** What goes with the next question; the answer can be put back in its place. */
type Subject = { kind: "note"; id: string; title: string } | { kind: "selection"; id: string; picked: Picked };

/** The narrowest and lowest the window can be pulled. */
const MIN_PX = { width: 288, height: 240 };

const NO_EVENTS = { changed: () => undefined, edit: () => undefined, done: () => undefined, selected: () => undefined, unselected: () => undefined, call: () => undefined };

/** The small window over the panel in which the assistant is asked. Closing it forgets the talk. */
export class AskWindow {
  readonly node = el("section", "ask-window");
  private readonly talk = el("div", "ask-talk");
  private readonly about = el("div", "ask-chips");
  private readonly name = el("span", "ask-name");
  private readonly where = el("span", "ask-where");
  private readonly grip = el("div", "ask-grip");
  private box: AskBox | null = null;
  private subject: Subject | null = null;
  private messages: ChatMessage[] = [];
  private asked: Asked | null = null;
  /** Who is asked: the service and, for an own model, its address. */
  private asks = "";
  /** Gives up a question that did not go yet; null when there is none. */
  private giveUp: (() => void) | null = null;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly host: AskHost,
  ) {
    this.node.hidden = true;
    this.node.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || menu.isOpen) return;
      event.preventDefault();
      if (this.box?.isBusy) this.stop();
      else this.close();
    });
    this.listenGrip();
  }

  /** Opens the window about the selected text, or about the open note when nothing is selected. */
  open(): void {
    const note = this.host.note();
    const picked = this.host.view()?.picked ?? null;
    this.subject = !note ? null : picked ? { kind: "selection", id: note.id, picked } : { kind: "note", id: note.id, title: note.title || TEXT.untitled };
    if (this.node.hidden || !this.box) this.start();
    this.drawSubject();
    this.box?.focus();
  }

  /** Shows who is asked now. After a change of that the talk starts again, so nothing said to one goes to the other. */
  sync(): void {
    if (this.node.hidden) return;
    const { service, localUrl } = settings().assistant;
    const asks = service === "local" ? localUrl : service;
    if (asks !== this.asks) this.forget();
    this.asks = asks;
    this.name.textContent = assistantName();
    this.where.textContent = service === "off" ? "" : whereItGoes();
    this.about.hidden = !isReady();
    this.box?.update();
  }

  close(): void {
    this.forget();
    this.node.hidden = true;
    this.box = null;
  }

  private forget(): void {
    this.giveUp?.();
    this.messages = [];
    this.talk.replaceChildren();
  }

  private start(): void {
    this.box = new AskBox(TEXT.askWindowHint, this.actions, this.menu, { send: (question, files) => void this.send(question, files), stop: () => this.stop() }, false);
    const size = iconButton(TEXT.enlarge, ICONS.enlarge, () => {
      const isLarge = this.node.classList.toggle("is-large");
      this.node.removeAttribute("style");
      this.node.classList.remove("is-pulled");
      size.title = isLarge ? TEXT.shrink : TEXT.enlarge;
      size.setAttribute("aria-label", size.title);
      size.replaceChildren(icon(isLarge ? ICONS.shrink : ICONS.enlarge));
    });
    this.node.removeAttribute("style");
    this.node.classList.remove("is-large", "is-pulled");
    this.node.setAttribute("aria-label", TEXT.assistant);
    this.node.replaceChildren(
      this.grip,
      el("header", "ask-head", [this.name, this.where, size, iconButton(`${TEXT.close} (Esc)`, ICONS.close, () => this.close())]),
      this.talk,
      this.about,
      this.box.node,
    );
    this.node.hidden = false;
    this.sync();
  }

  private drawSubject(): void {
    const { subject } = this;
    const words = subject?.kind === "selection" ? `${TEXT.selectedText}: ${subject.picked.text.replace(/\s+/g, " ")}` : (subject?.title ?? "");
    const takeOff = (): void => {
      this.subject = null;
      this.drawSubject();
      this.box?.focus();
    };
    this.about.replaceChildren(...(subject ? [chip(subject.kind === "selection" ? ICONS.text : ICONS.note, words, takeOff)] : []));
  }

  /** The text of what the question is about; the note as it is when the question goes. */
  private material(): Material {
    const { subject } = this;
    if (subject?.kind === "selection") return { selection: subject.picked.text };
    const note = subject && this.host.note(subject.id);
    return note ? { note } : {};
  }

  private async send(question: string, files: readonly Chosen[]): Promise<void> {
    const { box, subject } = this;
    if (!box) return;
    const sent = [this.about.querySelector(".ask-chip-name")?.textContent, ...files.map(({ file }) => file.name)].filter(Boolean).join(", ");
    const answer = el("div", "ask-answer", [el("p", "hint", [TEXT.askWaiting])]);
    const said = el("div", "ask-turn", [el("p", "ask-question", [question]), sent ? el("p", "ask-sent", [sent]) : null, answer]);
    let isGivenUp = false;
    this.giveUp = () => {
      isGivenUp = true;
      this.stopAsking();
      said.remove();
      box.setBusy(false);
    };
    box.setBusy(true);
    this.talk.append(said);
    this.toEnd();
    try {
      const message = userMessage(question, materialText(this.material()), await readFiles(files.map(({ file }) => file)));
      if (isGivenUp) return;
      const messages = [...this.messages, message];
      let shown: Editor | null = null;
      const show = (text: string): void => {
        if (!text) return;
        if (!shown) {
          shown = new Editor("", NO_EVENTS);
          answer.replaceChildren(shown.view.dom);
        }
        const isAtEnd = this.talk.scrollHeight - this.talk.scrollTop - this.talk.clientHeight < MIN_PX.height / 4;
        shown.setText(toNoteText(text));
        if (isAtEnd) this.toEnd();
      };
      this.asked = ask([rules("panel"), ...messages], show);
      const text = await this.asked.answer;
      if (isGivenUp) return;
      if (!text) return this.giveUp();
      show(text);
      this.messages = [...messages, { role: "assistant", content: text }];
      this.offer(said, answer, toNoteText(text), subject);
      if (this.subject === subject) this.subject = null;
      this.drawSubject();
      box.clear();
    } catch (error) {
      if (isGivenUp) return;
      said.remove();
      box.complain(assistantError(error));
    }
    this.giveUp = null;
    this.asked = null;
    box.setBusy(false);
    box.focus();
    this.toEnd();
  }

  /** What can be done with an answer. Nothing gets into a note without one of these. */
  private offer(said: HTMLElement, answer: HTMLElement, text: string, subject: Subject | null): void {
    const { actions, menu, host } = this;
    const isSelection = subject?.kind === "selection";
    const insert = (): void => {
      const view = host.view();
      if (view) view.insertAnswer(text, isSelection && host.note()?.id === subject.id ? subject.picked : null);
      else actions.noteFrom(text);
    };
    const replace = (): void => {
      if (subject?.kind === "selection") host.view()?.replacePicked(subject.picked, text);
    };
    said.append(
      el("div", "ask-offers", [
        isSelection ? iconButton(TEXT.replaceSelected, ICONS.replace, () => (host.note()?.id === subject.id ? replace() : actions.openNote(subject.id))) : null,
        iconButton(TEXT.insertAnswer, ICONS.insert, insert),
        iconButton(TEXT.noteFromAnswer, ICONS.noteAdd, () => actions.noteFrom(text)),
        iconButton(TEXT.copy, ICONS.copy, () => actions.copy(plainText(text))),
      ]),
    );
    answer.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      const picked = getSelection()?.toString() ?? "";
      menu.show(event.clientX, event.clientY, [{ label: TEXT.copy, icon: ICONS.copy, run: () => actions.copy(picked || plainText(text)) }]);
    });
  }

  /** Stops the answer and keeps what there is of it. */
  private stop(): void {
    if (this.asked) this.stopAsking();
    else this.giveUp?.();
  }

  private stopAsking(): void {
    this.asked?.stop();
    this.asked = null;
  }

  private toEnd(): void {
    this.talk.scrollTop = this.talk.scrollHeight;
  }

  /** The corner at the top left pulls the window larger; its other corner stays. */
  private listenGrip(): void {
    this.grip.addEventListener("pointerdown", (down) => {
      if (down.button !== 0) return;
      down.preventDefault();
      const { width, height } = this.node.getBoundingClientRect();
      const move = (event: PointerEvent): void => {
        this.node.classList.add("is-pulled");
        this.node.style.width = `${Math.max(MIN_PX.width, width + down.clientX - event.clientX)}px`;
        this.node.style.height = `${Math.max(MIN_PX.height, height + down.clientY - event.clientY)}px`;
      };
      this.grip.setPointerCapture(down.pointerId);
      this.grip.addEventListener("pointermove", move);
      this.grip.addEventListener("lostpointercapture", () => this.grip.removeEventListener("pointermove", move), { once: true });
    });
  }
}

/** The row that opens the window, with its key; it only stands there when there is someone to ask. */
export function askButton(open: () => void): { node: HTMLElement; sync: () => void } {
  const node = button("side-button", [], open);
  const sync = (): void => {
    node.hidden = settings().assistant.service === "off";
    node.replaceChildren(icon(ICONS.ask), TEXT.askWho.replace("{}", assistantName()), el("kbd", "", ["Ctrl+J"]));
  };
  sync();
  return { node, sync };
}
