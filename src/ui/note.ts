import { message, notify } from "../app-store";
import { formatMoment } from "../format";
import { ICONS } from "../icons";
import { askLabel, isReady, shortName, writeHereLabel } from "../assistant/ask";
import { HERE } from "../assistant/question";
import { readClipboard } from "../pass/api";
import { fileIn, isPicture, stemLength } from "../pass/files";
import { NoteIndex } from "../pass/links";
import type { PickedFile } from "../pass/api";
import type { Attachment, ExtraField, Note } from "../pass/model";
import { findRanges, type Range } from "../pass/search";
import { columnRight, dropColumn, dropRow, rowBelow } from "../pass/table";
import { isPhone } from "../phone";
import { openPictures, pictureOf, whenPictured } from "../pictures";
import type { Files } from "../state";
import { settings } from "../settings";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { AskPill, CALL } from "./ask-pill";
import { button, el, icon } from "./dom";
import { Editor, type Picked } from "./editor";
import { addItems, changeForm, fieldForm, fileForm } from "./field-form";
import { fieldCard, filesCard } from "./fields";
import { openFile } from "./viewer";
import { ask } from "./dialog";
import { takeFiles } from "./file-drop";
import type { Searched } from "./find-bar";
import { formatItems, type Tool } from "./formats";
import type { ContextMenu, FormatBar, MenuItem } from "./popover";

/** What is typed is taken over (not yet saved) this long after the last key. */
const TYPING_PAUSE_MS = 400;
/** The longest title Proton gets from here (`check_title` in the Rust host). */
const MAX_TITLE = 500;

/** The open note. It lives as long as the note is open and is updated in place, so the cursor is never lost. */
export class NoteView implements Searched {
  readonly node: HTMLElement;
  private readonly title = el("input", "note-title");
  private readonly editor: Editor;
  /** When the note was changed last, under the title on a phone. */
  private readonly moment = el("p", "note-moment");
  private readonly extra = el("div", "note-extra");
  /** The notes with a link to this one. */
  private readonly linked = el("section", "note-links");
  private typing: ReturnType<typeof setTimeout> | undefined;
  /** The title and the text in the fields as last agreed with the state: only what differs from them was typed. */
  private agreedTitle: string;
  private agreedText: string;
  private pill: AskPill | null = null;
  private files: Files | undefined;
  private shown: { fields: string; files: Files | undefined } | null = null;
  private index = new NoteIndex([]);
  /** The title links to this note have, until they are changed with it. */
  private linkedTitle: string;

  constructor(
    private note: Note,
    files: Files | undefined,
    isEditing: boolean,
    /** The notes of its vault. */
    private notes: readonly Note[],
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly bar: FormatBar,
    private readonly askAbout: () => void,
  ) {
    this.agreedTitle = this.title.value = note.title;
    this.agreedText = note.text;
    this.linkedTitle = note.title;
    this.files = files;
    this.index = new NoteIndex(notes);
    openPictures(note.id);
    whenPictured(() => this.editor.drawAgain());
    this.editor = new Editor(note.text, {
      changed: () => this.takeOverSoon(),
      edit: () => actions.setEditing(true),
      done: () => actions.setEditing(false),
      selected: (x, y) => this.showBar(x, y),
      unselected: () => bar.hide(),
      call: (at) => this.openPill(at, CALL),
      pasted: (pictures) => void actions.addPictures(this.note.id, pictures).then((names) => this.showInText(names)),
      titles: () => this.notes.filter(({ id }) => id !== this.note.id).map(({ title }) => title),
    }, {
      hasNote: (target) => target.startsWith("#") || this.index.find(target, this.note.folderId) !== undefined,
      openNote: (target) => (target.startsWith("#") ? this.showHeading(target.slice(1)) : actions.openLink(target)),
      picture: (name) => pictureOf(this.note, this.files, name),
      hasFile: (name) => (Array.isArray(this.files) ? fileIn(this.files, name) !== undefined : this.note.hasFiles),
      openFile: (name) => {
        const file = Array.isArray(this.files) && fileIn(this.files, name);
        if (file) this.openFile(file);
      },
      copyAddress: (address) => actions.copy(address),
    });
    this.listenTitle();
    const body = el("div", "note-body", [this.editor.view.dom]);
    body.addEventListener("contextmenu", (event) => {
      if (isPhone || (event.target as Element).closest(".ask-pill")) return;
      event.preventDefault();
      this.menu.show(event.clientX, event.clientY, this.textItems());
    });
    const form = el("div", "note-form");
    const closeForm = (): void => {
      form.replaceChildren();
      add.hidden = false;
    };
    const openForm = (content: HTMLFormElement): void => {
      form.replaceChildren(content);
      add.hidden = true;
      const inputs = [...form.querySelectorAll("input")];
      (inputs.find((input) => !input.value) ?? inputs[0])?.focus();
    };
    const askFile = (): void =>
      void this.actions.pickFile().then(
        (file) => {
          if (!file) return;
          openForm(fileForm(this.actions, this.note, file, closeForm));
          form.querySelector("input")?.setSelectionRange(0, stemLength(file.name));
        },
        (error) => notify("error", message(error)),
      );
    const add = button("pill add-button", [icon(ICONS.add), TEXT.add], () =>
      this.menu.toggleBeside(
        add,
        addItems((kind) => openForm(fieldForm(this.actions, this.note, kind, closeForm)), askFile),
      ),
    );
    this.node = el("article", "note-view", [this.title, isPhone && this.moment, body, this.extra, form, add, this.linked]);
    takeFiles(this.node, (files) => void this.attachAll(files));
    this.listenEmptySpace(body);
    this.update(note, files, isEditing, notes);
    this.drawLinked();
  }

  update(note: Note, files: Files | undefined, isEditing: boolean, notes: readonly Note[]): void {
    this.note = note;
    this.title.readOnly = !isEditing;
    this.editor.setEditing(isEditing);
    if (this.title.value === this.agreedTitle && this.agreedTitle.trim() !== note.title) this.title.value = this.agreedTitle = note.title;
    if (this.editor.text === this.agreedText && this.agreedText !== note.text) {
      this.agreedText = note.text;
      this.editor.setText(note.text);
    }
    const isOther = notes !== this.notes || files !== this.files;
    if (notes !== this.notes) {
      this.notes = notes;
      this.index = new NoteIndex(notes);
      this.drawLinked();
    }
    this.files = files;
    if (isOther) this.editor.drawAgain();
    this.moment.textContent = note.local === "draft" ? "" : `${TEXT.changed} ${formatMoment(note.modified)}`;
    this.pill?.update();
    this.drawExtra(files);
  }

  /** Puts the cursor where writing starts: the title when there is none yet, otherwise the end of the text. */
  startWriting(): void {
    if (this.note.title) this.editor.focusEnd();
    else this.title.focus();
  }

  /** Starts writing the title. */
  renameTitle(): void {
    this.actions.setEditing(true);
    this.title.focus();
    this.title.select();
  }

  /** Shows a part of the text, selected. */
  reveal(from: number, to: number): void {
    this.editor.reveal(from, to);
  }

  placesOf(phrase: string): Range[] {
    return findRanges(this.editor.text, phrase);
  }

  showFound(places: readonly Range[], current: number): void {
    this.editor.showFound(places, current);
  }

  /** The part of the text that is selected. */
  get picked(): Picked | null {
    return this.editor.picked;
  }

  /** Puts an answer after a part of the text, or at the cursor; at the end when the note is only read. */
  insertAnswer(text: string, after: Picked | null): void {
    const at = after ? this.find(after) : null;
    this.write(text, at === null ? (this.title.readOnly ? this.editor.text.length : this.editor.cursor) : at + after!.raw.length);
  }

  /** Puts an answer in the place of a part of the text, if it is still there. */
  replacePicked(picked: Picked, text: string): void {
    const at = this.find(picked);
    if (at === null) notify("error", TEXT.selectionGone);
    else this.write(text, at, at + picked.raw.length);
  }

  /** The note is left: a question asked in it is given up. */
  leave(): void {
    this.bar.hide();
    this.pill?.stop();
    queueMicrotask(() => this.relink()); // (it changes other notes, and this one is left while the window is drawn)
  }

  destroy(): void {
    clearTimeout(this.typing);
    this.editor.view.destroy();
  }

  showHeading(words: string): void {
    this.editor.showHeading(words);
  }

  /** The links to this note follow its new title, once it is finished. */
  relink(): void {
    const { id } = this.note;
    const title = this.agreedTitle.trim();
    const old = this.linkedTitle;
    this.linkedTitle = title;
    if (old && title && old !== title) this.actions.relink(id, old);
  }

  /** Shows pictures of the note in its text. */
  private showInText(names: readonly string[]): void {
    if (!names.length || !this.node.isConnected) return;
    this.editor.insertLine(names.map((name) => `![[${name}]]`).join("\n"));
    this.takeOver();
  }

  private openFile(file: Attachment): void {
    openFile(this.menu, this.actions, {
      name: file.name,
      size: file.size,
      read: () => this.actions.readFile(this.note, file),
      items: (close) => [
        { label: TEXT.saveAs, icon: ICONS.download, run: () => this.actions.saveFile(this.note, file) },
        ...this.fileItems(file, close),
      ],
    });
  }

  /** What can be done with an attached file besides saving it. */
  private fileItems(file: Attachment, close: () => void = () => undefined): MenuItem[] {
    const run = (): Promise<void> => this.actions.detach(this.note.id, file).then(close);
    return [
      ...(isPicture(file.name) ? [{ label: TEXT.showInText, icon: ICONS.picture, run: () => (close(), this.showInText([file.name])) }] : []),
      { label: TEXT.trash, icon: ICONS.trash, divider: true, run: () => ask({ title: `${TEXT.trash}: ${file.name}`, text: TEXT.dropFileAsk, action: TEXT.trash, isDanger: true, run }) },
    ];
  }

  /** The list of the notes with a link here. */
  private drawLinked(): void {
    const from = this.index.linkingTo(this.note);
    const row = (note: Note): HTMLElement => button("link-row", [icon(ICONS.note), el("span", "row-title", [note.title || TEXT.untitled])], () => this.actions.openNote(note.id));
    this.linked.replaceChildren(...(from.length ? [el("h2", "field-name", [TEXT.linkedFrom]), ...from.map(row)] : []));
  }

  /** Hands over what is typed but not taken over yet. */
  takeOver(): void {
    clearTimeout(this.typing);
    const title = this.title.value;
    const { text } = this.editor;
    const before = this.agreedText;
    const change: { title?: string; text?: string } = {};
    if (title.trim() && title !== this.agreedTitle) change.title = title.trim();
    if (text !== this.agreedText) change.text = text;
    if (change.title !== undefined) this.agreedTitle = title;
    if (change.text !== undefined) this.agreedText = text;
    if (Object.keys(change).length) this.actions.changeNote(this.note.id, change, before);
  }

  /** Where a part of the text is now; null when it changed or could be in more places. */
  private find({ from, raw }: Picked): number | null {
    const { text } = this.editor;
    if (text.startsWith(raw, from)) return from;
    const at = text.indexOf(raw);
    return at >= 0 && at === text.lastIndexOf(raw) ? at : null;
  }

  private write(text: string, from: number, to = from, isFromPill = false): void {
    this.actions.setEditing(true);
    this.editor.write(text, from, to, isFromPill);
    this.takeOver();
  }

  /** Puts the pill of the assistant in the text; `typed` comes back when it is closed. */
  private openPill(at: number, typed = ""): void {
    const pill: AskPill = new AskPill(this.actions, this.menu, {
      note: () => {
        const { text, pillAt } = this.editor;
        const here = pillAt ?? text.length;
        return { title: this.title.value, text: text.slice(0, here) + HERE + text.slice(here) };
      },
      write: (answer) => {
        this.pill = null;
        const at = this.editor.pillAt ?? this.editor.text.length;
        this.write(answer, at, at, true);
      },
      close: () => {
        this.pill = null;
        this.editor.closePill(typed);
      },
      attach: (files) => void this.attachAll(files.map(({ file }) => file)),
    });
    this.pill = pill;
    this.editor.openPill(pill, at);
    pill.focus();
  }

  /** Attaches files one after the other; what goes wrong with one is shown and the rest still go. */
  private async attachAll(files: readonly PickedFile[]): Promise<void> {
    const { id } = this.note;
    const names: string[] = [];
    for (const file of files) await this.actions.attach(id, file.id, file.name).then(() => names.push(file.name), () => undefined);
    if (this.note.id === id) this.showInText(names.filter(isPicture));
  }

  private takeOverSoon(): void {
    clearTimeout(this.typing);
    this.typing = setTimeout(() => this.takeOver(), TYPING_PAUSE_MS);
  }

  /** A click beside or below the text puts the cursor at its end, a double click there starts writing. */
  private listenEmptySpace(body: HTMLElement): void {
    const isEmptySpace = (event: MouseEvent): boolean => event.button === 0 && (event.target === body || event.target === this.node);
    this.node.addEventListener("mousedown", (event) => {
      if (!isEmptySpace(event)) return;
      event.preventDefault();
      if (!this.title.readOnly) this.editor.focusEnd();
    });
    this.node.addEventListener("dblclick", (event) => {
      if (!isEmptySpace(event)) return;
      this.actions.setEditing(true);
      this.editor.focusEnd();
    });
  }

  private listenTitle(): void {
    const { title } = this;
    title.placeholder = TEXT.noteTitle;
    title.setAttribute("aria-label", TEXT.noteTitle);
    title.autocomplete = "off";
    title.spellcheck = false;
    title.maxLength = MAX_TITLE;
    title.addEventListener("input", () => this.takeOverSoon());
    title.addEventListener("blur", () => {
      this.takeOver();
      title.value = this.agreedTitle = this.agreedTitle.trim();
      this.relink();
    });
    title.addEventListener("dblclick", () => {
      if (title.readOnly) this.actions.setEditing(true);
    });
    title.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.actions.setEditing(false);
      if (event.key !== "Enter" && event.key !== "ArrowDown") return;
      event.preventDefault();
      this.editor.view.focus();
    });
  }

  private readonly format = (format: Tool): void => {
    if (isPhone && format === "table" && this.editor.isInTable) return this.menu.show(0, 0, this.tableItems());
    this.editor.format(format);
    this.takeOver();
  };

  private showBar(x: number, y: number): void {
    this.bar.show(x, y, this.node.getBoundingClientRect().left, {
      apply: this.format,
      copy: () => this.actions.copy(this.editor.selected),
      undo: this.editor.canUndo ? () => this.editor.undo() : null,
      ask: settings().assistant.service === "off" ? null : { label: shortName(), run: this.askAbout },
    });
  }

  private textItems(): MenuItem[] {
    const { editor, note, actions } = this;
    const isEditing = !this.title.readOnly;
    const picked = editor.selected;
    const items: MenuItem[] = [];
    if (picked && isEditing) items.push({ label: TEXT.cut, icon: ICONS.cut, keys: "Ctrl+X", run: () => void navigator.clipboard.writeText(picked).then(() => editor.insert("")) });
    if (picked) items.push({ label: TEXT.copy, icon: ICONS.copy, keys: "Ctrl+C", run: () => actions.copy(picked) });
    if (isEditing) items.push({ label: TEXT.paste, icon: ICONS.paste, keys: "Ctrl+V", run: () => void readClipboard().then((text) => text && editor.insert(text.replace(/\r\n?/g, "\n"))) });
    if (!isEditing) items.push({ label: TEXT.editing, icon: ICONS.rename, keys: "Ctrl+E", run: () => actions.setEditing(true) });
    items.push({ label: TEXT.selectAll, icon: ICONS.selectAll, keys: "Ctrl+A", run: () => editor.selectAll() });
    if (settings().assistant.service !== "off") {
      if (picked) items.push({ label: askLabel(), icon: ICONS.ask, keys: "Ctrl+J", run: this.askAbout, divider: true });
      else if (isEditing && !this.pill) items.push({ label: writeHereLabel(), icon: ICONS.ask, keys: CALL, run: () => (isReady() ? this.openPill(editor.cursor) : notify("error", TEXT.noKey)), divider: true });
    }
    if (isEditing && editor.isInTable && !picked) items.push(...this.tableItems());
    if (picked || isEditing) items.push(...formatItems(this.format, picked !== ""));
    if (picked) return items;
    items.push({ label: TEXT.copyAll, icon: ICONS.copy, run: () => actions.copy(note.text), divider: true });
    return items;
  }

  private tableItems(): MenuItem[] {
    const { editor } = this;
    return [
      { label: TEXT.addRow, icon: ICONS.add, divider: !isPhone, run: () => editor.changeTable((_, place) => rowBelow(place)) },
      { label: TEXT.addColumn, icon: ICONS.add, run: () => editor.changeTable(columnRight) },
      { label: TEXT.dropRow, icon: ICONS.trash, run: () => editor.changeTable((_, place) => dropRow(place)) },
      { label: TEXT.dropColumn, icon: ICONS.trash, run: () => editor.changeTable(dropColumn) },
    ];
  }

  private fieldCard(field: ExtraField): HTMLElement {
    const card = fieldCard(field, this.note, this.actions, () => {
      const form = changeForm(this.actions, this.note, field, () => {
        form.replaceWith(this.fieldCard(this.note.fields.find((now) => now.name === field.name) ?? field));
        this.drawExtra(this.files);
      });
      card.replaceWith(form);
      form.querySelector<HTMLInputElement | HTMLTextAreaElement>(".field-input")?.focus();
    });
    return card;
  }

  /** The fields and files; drawn again only when they changed, so a revealed value stays. */
  private drawExtra(files: Files | undefined): void {
    this.files = files;
    if (this.extra.querySelector("form")) return; // (a value is being typed there)
    const fields = JSON.stringify([this.note.fields, this.note.hasFiles, this.note.itemId]);
    if (this.shown?.fields === fields && this.shown.files === files) return;
    this.shown = { fields, files };
    this.extra.replaceChildren(...this.note.fields.map((field) => this.fieldCard(field)), ...(this.note.hasFiles ? [filesCard(this.note, files, this.actions, this.menu, (file) => this.openFile(file), (file) => this.fileItems(file))] : []));
  }
}
