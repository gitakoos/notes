import { MAX_FILES, askedAs } from "../assistant/files";
import { message } from "../app-store";
import { isReady } from "../assistant/ask";
import { ICONS } from "../icons";
import type { PickedFile } from "../pass/api";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon, iconButton } from "./dom";
import { takeFiles } from "./file-drop";
import type { ContextMenu } from "./popover";
import { openSettings } from "./settings-dialog";

export interface Chosen {
  file: PickedFile;
  /** The file is attached to the note too. */
  attach: boolean;
}

export interface AskBoxEvents {
  send(question: string, files: readonly Chosen[]): void;
  stop(): void;
}

/** A small label with a cross: something that goes with the question. */
export const chip = (glyph: string, name: string, takeOff: () => void, extra: HTMLElement | null = null): HTMLElement =>
  el("span", "ask-chip", [icon(glyph), el("span", "ask-chip-name", [name]), extra, iconButton(TEXT.takeOff, ICONS.close, takeOff, "row-tool")]);

/** Where a question is written, with its files: in the small window and in a note. */
export class AskBox {
  readonly node = el("div", "ask-box");
  private readonly input = el("textarea", "ask-input");
  private readonly chips = el("div", "ask-chips");
  private readonly problem = el("p", "hint is-error");
  private readonly tools = el("div", "ask-tools");
  private files: Chosen[] = [];
  isBusy = false;
  private wasReady = false;

  constructor(
    placeholder: string,
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly events: AskBoxEvents,
    /** Whether files can be attached to a note from here. */
    private readonly canAttach: boolean,
  ) {
    this.input.placeholder = placeholder;
    this.input.setAttribute("aria-label", placeholder);
    this.input.rows = 1;
    this.input.addEventListener("input", () => this.sync());
    this.input.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        this.send();
      }
    });
    takeFiles(this.node, (files) => this.addFiles(files), () => !this.isBusy && isReady());
    this.draw();
  }

  /** Draws the box again when there is someone to ask now, or not any more. */
  update(): void {
    if (this.wasReady !== isReady()) this.draw();
  }

  private draw(): void {
    this.wasReady = isReady();
    if (!this.wasReady) {
      const open = button("pill", TEXT.settings, () => openSettings(this.actions, this.menu, () => {
        this.update();
        this.focus();
      }));
      this.node.replaceChildren(el("p", "hint", [TEXT.noKey]), open);
      return;
    }
    this.node.replaceChildren(this.chips, this.input, this.problem, this.tools);
    this.complain("");
    this.drawChips();
    this.sync();
  }

  focus(): void {
    (this.node.querySelector<HTMLElement>("textarea") ?? this.node.querySelector<HTMLElement>("button"))?.focus();
  }

  addFiles(files: readonly PickedFile[]): void {
    if (this.isBusy) return;
    this.complain("");
    for (const file of files) {
      const isRead = askedAs(file.name) !== null;
      if (!isRead && !this.canAttach) this.complain(`${file.name}: ${TEXT.askFileKind}`);
      else if (this.files.length >= MAX_FILES) this.complain(TEXT.askFileCount);
      else this.files.push({ file, attach: !isRead });
    }
    this.drawChips();
    this.focus();
  }

  setBusy(on: boolean): void {
    this.isBusy = on;
    this.input.readOnly = on;
    this.node.classList.toggle("is-busy", on);
    this.sync();
  }

  complain(words: string): void {
    this.problem.textContent = words;
    this.problem.hidden = !words;
  }

  /** Empties the box for the next question. */
  clear(): void {
    this.input.value = "";
    this.files = [];
    this.drawChips();
    this.sync();
  }

  private send(): void {
    const question = this.input.value.trim();
    if (!question || this.isBusy) return;
    this.complain("");
    this.events.send(question, this.files);
  }

  private drawChips(): void {
    this.chips.replaceChildren(
      ...this.files.map((chosen) => {
        const { file } = chosen;
        const kind = askedAs(file.name);
        const takeOff = (): void => {
          if (this.isBusy) return;
          this.files = this.files.filter((other) => other !== chosen);
          this.drawChips();
        };
        return chip(kind === "image" ? ICONS.picture : ICONS.file, file.name, takeOff, kind === null ? el("span", "ask-chip-note", [TEXT.onlyAttached]) : this.canAttach ? this.attachToggle(chosen) : null);
      }),
    );
  }

  private attachToggle(chosen: Chosen): HTMLElement {
    const toggle = button("ask-chip-toggle", [TEXT.attachToo], () => {
      if (this.isBusy) return;
      chosen.attach = !chosen.attach;
      toggle.setAttribute("aria-pressed", String(chosen.attach));
    });
    toggle.setAttribute("aria-pressed", String(chosen.attach));
    return toggle;
  }

  private sync(): void {
    const pick = iconButton(TEXT.addFile, ICONS.file, () =>
      void this.actions.pickFile().then(
        (file) => file && this.addFiles([file]),
        (error) => this.complain(message(error)),
      ),
    );
    pick.disabled = this.isBusy;
    const send = this.isBusy ? iconButton(`${TEXT.askStop} (Esc)`, ICONS.stop, () => this.events.stop()) : iconButton(`${TEXT.askSend} (Enter)`, ICONS.send, () => this.send());
    send.classList.add("ask-send");
    send.disabled = !this.isBusy && !this.input.value.trim();
    this.tools.replaceChildren(pick, send);
  }
}
