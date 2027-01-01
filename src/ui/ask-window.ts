import { toNoteText } from "../assistant/answer";
import { assistantError, assistantName, canWork, isReady, readFiles } from "../assistant/ask";
import { materialText, rules, userMessage, type ChatMessage, type Material } from "../assistant/question";
import { answerForNote, sourcesOf, type Reference } from "../assistant/references";
import { converse, type Talk } from "../assistant/talk";
import { Memory, Worker } from "../assistant/worker";
import { reachNow } from "../assistant-reach";
import { ICONS } from "../icons";
import { store } from "../app-store";
import { plainText } from "../pass/markdown";
import type { Note } from "../pass/model";
import { isPhone } from "../phone";
import { findPassage } from "../pass/search";
import { folderPath } from "../pass/tree";
import { nameIn, referIn } from "../references";
import { findNote } from "../state";
import { dailyTitle } from "../pass/title";
import { settings } from "../settings";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { AskAnswer } from "./ask-answer";
import { AskBox, chip, type Chosen } from "./ask-box";
import { rightsMenu } from "./ask-rights";
import { button, el, icon, iconButton, withKey } from "./dom";
import type { Picked } from "./editor";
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

/** The small window over the panel in which the assistant is asked. Closing it forgets the talk. */
export class AskWindow {
  readonly node = el("section", "ask-window");
  private readonly talk = el("div", "ask-talk");
  private readonly about = el("div", "ask-chips");
  private readonly name = el("span", "ask-name");
  private readonly grip = el("div", "ask-grip");
  private box: AskBox | null = null;
  private size: HTMLElement | null = null;
  private subject: Subject | null = null;
  private messages: ChatMessage[] = [];
  private going: Talk | null = null;
  private answer: AskAnswer | null = null;
  private memory = new Memory();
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
    if (!this.box) this.start();
    this.node.hidden = false;
    this.sync();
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
    this.about.hidden = !isReady();
    this.box?.update();
  }

  /** Shows a note or folder of the talk, a note at the words that were linked. The window makes room; on a phone it covers all, so it is put away with its talk. */
  private goTo(reference: Reference): void {
    if (reference.kind === "folder") {
      this.actions.openVault(reference.shareId);
      this.actions.openFolder(reference.folderId);
    } else {
      this.actions.openNote(reference.note.id);
      const place = findPassage(reference.note.text, reference.words);
      if (place) this.host.view()?.reveal(place.from, place.to);
    }
    if (isPhone) this.node.hidden = true;
    else if (this.node.classList.contains("is-large")) this.size?.click();
  }

  close(): void {
    this.forget();
    this.node.hidden = true;
    this.box = null;
  }

  private forget(): void {
    this.giveUp?.();
    this.messages = [];
    this.memory = new Memory();
    this.talk.replaceChildren();
  }

  private start(): void {
    this.box = new AskBox(TEXT.askWindowHint, this.actions, { send: (question, files) => void this.send(question, files), stop: () => this.stop() }, false);
    const size = iconButton(TEXT.enlarge, ICONS.enlarge, () => {
      const isLarge = this.node.classList.toggle("is-large");
      this.node.removeAttribute("style");
      this.node.classList.remove("is-pulled");
      size.title = isLarge ? TEXT.shrink : TEXT.enlarge;
      size.setAttribute("aria-label", size.title);
      size.replaceChildren(icon(isLarge ? ICONS.shrink : ICONS.enlarge));
    });
    size.classList.add("ask-size");
    this.size = size;
    const rights = iconButton(TEXT.assistantRights, ICONS.task, () => this.menu.toggleUnder(rights, rightsMenu(() => this.actions.openAssistantRights(), () => this.sync()), "end"));
    rights.setAttribute("aria-haspopup", "menu");
    this.node.removeAttribute("style");
    this.node.classList.remove("is-large", "is-pulled");
    this.node.setAttribute("aria-label", TEXT.assistant);
    this.node.replaceChildren(
      this.grip,
      el("header", "ask-head", [this.name, rights, size, iconButton(withKey(TEXT.close, "Esc"), ICONS.close, () => this.close())]),
      this.talk,
      this.about,
      this.box.node,
    );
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
  private material(worker: Worker): Material {
    const { subject } = this;
    if (subject?.kind === "selection") return { selection: subject.picked.text };
    const note = subject && this.host.note(subject.id);
    return note ? { note: { title: note.title, text: note.text, handle: worker.introduce(note) } } : {};
  }

  private async send(question: string, files: readonly Chosen[]): Promise<void> {
    const { box, subject } = this;
    if (!box) return;
    const names = [this.about.querySelector(".ask-chip-name")?.textContent, ...files.map(({ file }) => file.name)].filter((name) => name !== undefined && name !== null);
    const refer = referIn(this.memory.ids);
    const answer = new AskAnswer(this.menu, refer, {
      open: (id) => {
        const note = findNote(store.current, id);
        if (note) this.goTo({ kind: "note", key: "", note, words: "" });
      },
      follow: (reference) => this.goTo(reference),
      copy: (address) => this.actions.copy(address),
      grown: () => this.follow(),
      // (with nothing open the new note is what the user wants to see)
      done: ({ deed, id }) => id && deed.kind === "make" && !isPhone && !this.host.note() && this.actions.openNote(id),
    });
    const said = el("div", "ask-turn", [this.questionNode(question), names.length ? el("p", "ask-sent", [names.join(", ")]) : null, answer.node]);
    const putBack = box.clear();
    let isGivenUp = false;
    this.giveUp = () => {
      isGivenUp = true;
      this.stopTalking();
      said.remove();
      putBack();
      box.setBusy(false);
    };
    this.answer = answer;
    box.setBusy(true);
    this.talk.append(said);
    this.toEnd();
    try {
      const read = await readFiles(files);
      if (isGivenUp) return;
      const worker = new Worker(this.actions.hands, answer, reachNow, this.memory, read);
      const message = userMessage(question, materialText(this.material(worker)), read);
      const canDo = canWork();
      this.going = converse(rules("panel", canDo ? `Today is ${dailyTitle(new Date())}. ${worker.about()}` : ""), this.messages, message, worker, answer);
      const { messages, text } = await this.going.done;
      if (isGivenUp) return;
      if (!text && !answer.hasSteps) return this.giveUp();
      answer.show(text);
      this.messages = messages;
      if (text) {
        const notesOf = (ids: Iterable<string>): Note[] => [...ids].map((id) => findNote(store.current, id)).filter((note) => note !== undefined);
        const sources = sourcesOf(toNoteText(text), refer, notesOf(answer.readIds), notesOf(this.memory.ids.values())).filter(({ note }) => !answer.doneIds.has(note.id) && note.id !== subject?.id);
        if (sources.length) said.append(this.sourcesNode(sources));
        this.offer(said, answer.node, (shareId, folderId) => answerForNote(toNoteText(text), refer, nameIn(shareId, folderId)), subject, answer.hasDone);
      }
      if (canDo && !canWork()) said.append(el("p", "hint", [TEXT.modelNoTools]));
      if (this.subject === subject) this.subject = null;
      this.drawSubject();
    } catch (error) {
      if (isGivenUp) return;
      if (answer.hasSteps) said.append(el("p", "hint is-error", [assistantError(error)]));
      else {
        said.remove();
        putBack();
        box.complain(assistantError(error));
      }
    } finally {
      answer.finish();
    }
    this.giveUp = null;
    this.going = null;
    box.setBusy(false);
    if (!isPhone) box.focus();
    this.toEnd();
  }

  /** The notes an answer is from, each with its folder. */
  private sourcesNode(sources: readonly (Reference & { kind: "note" })[]): HTMLElement {
    const chips = sources.map((source) => {
      const { note } = source;
      const place = folderPath(store.current.contents[note.shareId]?.folders ?? [], note.folderId).at(-1)?.name ?? store.current.vaults.find(({ shareId }) => shareId === note.shareId)?.name;
      return button("ask-chip ask-source", [icon(ICONS.note), el("span", "ask-chip-name", [note.title.trim() || TEXT.untitled]), place ? el("span", "ask-chip-note", [place]) : null], () => this.goTo(source));
    });
    return el("section", "ask-sources", [el("h3", "ask-sources-name", [TEXT.sources]), el("div", "ask-chips", chips)]);
  }

  /** A long question shows its first lines, with a button for the rest. */
  private questionNode(question: string): HTMLElement {
    const words = el("p", "ask-question", [question]);
    const node = el("div", "", [words]);
    requestAnimationFrame(() => {
      if (words.scrollHeight <= words.clientHeight + 1) return;
      const more = button("ask-more", TEXT.showMore, () => {
        more.textContent = words.classList.toggle("is-whole") ? TEXT.showLess : TEXT.showMore;
      });
      node.append(more);
    });
    return node;
  }

  /** What can be done with an answer. After the assistant did something itself it only tells about that. */
  private offer(said: HTMLElement, answer: HTMLElement, textIn: (shareId: string | null, folderId?: string | null) => string, subject: Subject | null, isDone: boolean): void {
    const { actions, menu, host } = this;
    const isSelection = subject?.kind === "selection";
    const isWritable = host.view()?.isWritable ?? true;
    const text = textIn(null);
    const here = (): string => {
      const note = host.note();
      return textIn(note?.shareId ?? null, note?.folderId);
    };
    const makeNote = (): void => {
      const { vaultId, folderId } = store.current;
      actions.noteFrom(textIn(vaultId, folderId));
    };
    const insert = (): void => {
      const view = host.view();
      if (view) view.insertAnswer(here(), isSelection && host.note()?.id === subject.id ? subject.picked : null);
      else makeNote();
    };
    const replace = (): void => {
      if (subject?.kind === "selection") host.view()?.replacePicked(subject.picked, here());
    };
    said.append(
      el("div", "ask-offers", [
        !isDone && isSelection && isWritable && iconButton(TEXT.replaceSelected, ICONS.replace, () => (host.note()?.id === subject.id ? replace() : actions.openNote(subject.id))),
        !isDone && isWritable && host.note() && iconButton(TEXT.insertAnswer, ICONS.insert, insert),
        !isDone && iconButton(TEXT.noteFromAnswer, ICONS.noteAdd, makeNote),
        iconButton(TEXT.copy, ICONS.copy, () => actions.copy(plainText(text))),
      ]),
    );
    if (isPhone) return; // (a held finger selects words there)
    answer.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      const picked = getSelection()?.toString() ?? "";
      menu.show(event.clientX, event.clientY, [{ label: TEXT.copy, icon: ICONS.copy, run: () => actions.copy(picked || plainText(text)) }]);
    });
  }

  /** Stops the answer and keeps what there is of it. */
  private stop(): void {
    if (this.going) this.stopTalking();
    else this.giveUp?.();
  }

  private stopTalking(): void {
    this.going?.stop();
    this.going = null;
    this.answer?.finish();
  }

  /** Stays at the end of the talk while it grows, unless the user scrolled up. */
  private follow(): void {
    if (this.talk.scrollHeight - this.talk.scrollTop - this.talk.clientHeight < MIN_PX.height) this.toEnd();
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
  const node = button("side-button side-ask", [], open);
  const sync = (): void => {
    node.hidden = settings().assistant.service === "off";
    node.replaceChildren(icon(ICONS.ask), TEXT.assistant, el("kbd", "", ["Ctrl+J"]));
  };
  sync();
  return { node, sync };
}
