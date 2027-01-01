import { isLongPaste, MAX_FILES, askedAs } from "../assistant/files";
import { message } from "../app-store";
import { formatSize } from "../format";
import { isReady } from "../assistant/ask";
import { ICONS } from "../icons";
import { keepPasted, type PickedFile } from "../pass/api";
import { freeName, pastedName } from "../pass/files";
import { bytesOf } from "../pass/lengths";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon, iconButton, withKey } from "./dom";
import { takeFiles } from "./file-drop";

export interface Chosen {
  file: PickedFile;
  /** A long text that was pasted; it has no file in the host. */
  text?: string;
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
      if (event.key === "Enter" && !event.shiftKey && !isPhone) {
        event.preventDefault();
        this.send();
      }
    });
    this.input.addEventListener("paste", (event) => this.paste(event));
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
      const open = button("pill", TEXT.settings, () => this.actions.openSettings(() => {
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

  /** A long text and a picture go with the question, instead of filling the place where it is written. */
  private paste(event: ClipboardEvent): void {
    if (this.isBusy) return event.preventDefault();
    const text = event.clipboardData?.getData("text/plain") ?? "";
    const pictures = text ? [] : [...(event.clipboardData?.files ?? [])].filter(({ type }) => type.startsWith("image/"));
    if (!pictures.length && !isLongPaste(text)) return;
    event.preventDefault();
    if (!pictures.length) return this.addText(text.replace(/\r\n?/g, "\n").trim());
    for (const picture of pictures) {
      const name = pastedName(picture.type, new Date());
      if (!name) continue;
      void picture
        .arrayBuffer()
        .then((bytes) => keepPasted(new Uint8Array(bytes)))
        .then(
          (id) => this.addFiles([{ id, name: this.freeName(name), size: picture.size }]),
          (error) => this.complain(message(error)),
        );
    }
  }

  private freeName(wanted: string): string {
    return freeName(wanted, this.files.map(({ file }) => file.name));
  }

  private addText(text: string): void {
    this.complain("");
    if (this.files.length >= MAX_FILES) return this.complain(TEXT.askFileCount);
    this.files.push({ file: { id: -1, name: this.freeName(TEXT.pastedText), size: bytesOf(text) }, text, attach: false });
    this.drawChips();
    this.sync();
  }

  /** Puts a pasted text back where the question is written. */
  private unpack(chosen: Chosen): void {
    this.files = this.files.filter((other) => other !== chosen);
    this.input.value = [this.input.value.trimEnd(), chosen.text].filter(Boolean).join("\n\n");
    this.drawChips();
    this.sync();
    this.focus();
  }

  setBusy(on: boolean): void {
    this.isBusy = on;
    this.input.readOnly = on;
    if (on && isPhone) this.input.blur(); // (the keyboard would cover half of the answer)
    this.node.classList.toggle("is-busy", on);
    this.sync();
  }

  complain(words: string): void {
    this.problem.textContent = words;
    this.problem.hidden = !words;
  }

  /** Empties the box for the next question. What it gives puts everything back, for a question that did not go. */
  clear(): () => void {
    const [value, files] = [this.input.value, this.files];
    const fill = (words: string, chosen: Chosen[]): void => {
      this.input.value = words;
      this.files = chosen;
      this.drawChips();
      this.sync();
    };
    fill("", []);
    return () => fill(value, files);
  }

  private send(): void {
    const written = this.input.value.trim();
    if (!this.canSend() || this.isBusy) return;
    this.complain("");
    // (a pasted text alone is the question itself)
    const texts = written ? [] : this.files.filter(({ text }) => text !== undefined);
    this.events.send(written || texts.map(({ text }) => text).join("\n\n"), this.files.filter((file) => !texts.includes(file)));
  }

  private canSend(): boolean {
    return this.input.value.trim() !== "" || this.files.some(({ text }) => text !== undefined);
  }

  private drawChips(): void {
    this.chips.replaceChildren(
      ...this.files.map((chosen) => {
        const { file } = chosen;
        const kind = chosen.text === undefined ? askedAs(file.name) : "pasted";
        const takeOff = (): void => {
          if (this.isBusy) return;
          this.files = this.files.filter((other) => other !== chosen);
          this.drawChips();
          this.sync();
        };
        if (kind === "pasted") return chip(ICONS.text, `${file.name} · ${formatSize(file.size)}`, takeOff, button("ask-chip-toggle", TEXT.asText, () => !this.isBusy && this.unpack(chosen)));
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
    const send = this.isBusy ? iconButton(withKey(TEXT.askStop, "Esc"), ICONS.stop, () => this.events.stop()) : iconButton(withKey(TEXT.askSend, "Enter"), ICONS.send, () => this.send());
    send.classList.add("ask-send");
    send.disabled = !this.isBusy && !this.canSend();
    this.tools.replaceChildren(pick, send);
  }
}
