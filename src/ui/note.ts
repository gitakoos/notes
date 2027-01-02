import { message, notify, store } from "../app-store";
import { formatLongMoment, formatMoment, formatNumber, formatSize } from "../format";
import { ICONS } from "../icons";
import { askLabel, isReady, shortName, writeHereLabel } from "../assistant/ask";
import { HERE } from "../assistant/question";
import { pasteWith } from "../paste";
import { webAddress } from "../pass/address";
import { fileIn, isPicture, stemLength } from "../pass/files";
import { bytesOf, fitsNote, MAX_ITEM_BYTES, MAX_NAME, MAX_TEXT, weightOf } from "../pass/lengths";
import { NoteIndex } from "../pass/links";
import { openLink, type PickedFile } from "../pass/api";
import { freeName, isFreeName, isSection, type Attachment, type ExtraField, type Note, type VaultContent } from "../pass/model";
import { findRanges, type Range } from "../pass/search";
import { columnRight, dropColumn, dropRow, rowBelow } from "../pass/table";
import { fieldsOf, isMeant, shownFields, shownFiles, type ShownField } from "../pass/waiting";
import { isPhone } from "../phone";
import { openPictures, pictureOf, whenPictured } from "../pictures";
import { askToNotify, whenFrom } from "../reminders";
import { canWrite, type Files } from "../state";
import { settings } from "../settings";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { AskPill, CALL } from "./ask-pill";
import { Counter } from "./counter";
import { button, el, fitLines, icon, setChildren, type Child } from "./dom";
import { Editor, type EditorEvents, type Picked } from "./editor";
import { addItems, askDrop, changeForm, fieldForm, fileForm } from "./field-form";
import { awayWords, fieldCard, fileCard, missingFiles } from "./fields";
import { FieldText } from "./field-text";
import { openFile } from "./viewer";
import { ask } from "./dialog";
import { takeFiles } from "./file-drop";
import type { Searched } from "./find-bar";
import { textCommands } from "./commands";
import { formatItems, type Tool } from "./formats";
import { openReminderMenu, replaceReminder } from "./reminder-menu";
import { noteIcon } from "./kinds";
import type { ContextMenu, FormatBar, MenuItem } from "./popover";
import type { TextWorld } from "./text-world";
import type { Command } from "./typing-menu";

/** What is typed is taken over (not yet saved) this long after the last key. */
const TYPING_PAUSE_MS = 400;
/** Between the cursor or a reminder and the menu under it. */
const CHIP_GAP_PX = 4;

/** What can be done with the link that was clicked, if it is one. */
function linkItems(target: Element, world: TextWorld): MenuItem[] {
  const { note, file, address } = target.closest<HTMLElement>("[data-note], [data-file], [data-address]")?.dataset ?? {};
  if (note) return [{ label: TEXT.open, icon: ICONS.note, run: () => world.openNote(note) }];
  if (file) return [{ label: TEXT.open, icon: ICONS.openFile, run: () => world.openFile(file) }];
  if (!address) return [];
  const copy = { label: TEXT.copyLink, icon: ICONS.link, run: () => world.copyAddress(address) };
  return webAddress(address) ? [{ label: TEXT.open, icon: ICONS.web, run: () => world.openAddress(address) }, copy] : [copy];
}

/** The open note. It lives as long as the note is open and is updated in place, so the cursor is never lost. */
export class NoteView implements Searched {
  readonly node: HTMLElement;
  private readonly title = el("textarea", "note-title");
  private readonly editor: Editor;
  /** The text that is written: the one of the note or of a long field. */
  private active: Editor;
  private readonly world: TextWorld;
  /** The long text fields, which stand under the text as more of it. */
  private texts: FieldText[] = [];
  private readonly more = el("div", "note-parts");
  private readonly counter = new Counter();
  /** When the note was changed last, under the title. */
  private readonly moment = el("p", "note-moment");
  private readonly extra = el("div", "note-extra");
  private readonly add = button("add-button", [icon(ICONS.add), TEXT.add], () => this.menu.toggleBeside(this.add, this.addItems()));
  private readonly form = el("div", "note-form");
  /** The notes with a link to this one. */
  private readonly linked = el("section", "note-links");
  private typing: ReturnType<typeof setTimeout> | undefined;
  /** The title and the text in the fields as last agreed with the state: only what differs from them was typed. */
  private agreedTitle: string;
  private agreedText: string;
  private pill: AskPill | null = null;
  private files: Files | undefined;
  /** What stands under the text, by what it was drawn from: only what changed is drawn again, so a shown value stays. */
  private cards = new Map<string, HTMLElement>();
  private index = new NoteIndex([]);
  private drawnWaiting: Note["waiting"];
  /** The title links to this note have, until they are changed with it. */
  private linkedTitle: string;

  constructor(
    private note: Note,
    files: Files | undefined,
    isEditing: boolean,
    /** The notes and folders of its vault. */
    private content: VaultContent,
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly bar: FormatBar,
    private readonly askAbout: () => void,
  ) {
    this.agreedTitle = this.title.value = note.title;
    this.agreedText = note.text;
    this.linkedTitle = note.title;
    this.files = files;
    this.index = new NoteIndex(content.notes, content.folders);
    openPictures(note.id);
    whenPictured(() => this.editors.forEach((editor) => editor.drawAgain()));
    const world: TextWorld = (this.world = {
      hasNote: (target) => target.startsWith("#") || this.index.find(target, this.note.folderId) !== undefined,
      openNote: (target) => (target.startsWith("#") ? this.showHeading(target.slice(1)) : actions.openLink(target)),
      picture: (name) => pictureOf(this.note, this.files, name),
      hasFile: (name) => {
        const { list, rest } = shownFiles(this.note, this.files);
        return rest !== null || fileIn(list, name) !== undefined;
      },
      openFile: (name) => {
        const file = fileIn(shownFiles(this.note, this.files).list, name);
        if (file) this.openFile(file);
      },
      openAddress: (address) => {
        const page = webAddress(address);
        if (page) void openLink(page).catch(() => notify("error", TEXT.noBrowser));
        else actions.copy(address);
      },
      copyAddress: (address) => actions.copy(address),
      openReminder: (view, from, at, chip) => {
        if (!this.isWritable) return;
        const { left, bottom } = chip.getBoundingClientRect();
        openReminderMenu(menu, left, bottom + CHIP_GAP_PX, (next) => {
          replaceReminder(view, from, at, next);
          if (next) askToNotify();
        }, at);
      },
    });
    this.editor = this.active = new Editor(note.text, {
      ...this.eventsOf(() => this.editor),
      call: (at) => this.openPill(at, CALL),
      room: () => this.room(),
      tooLong: () => this.tellRoom(),
      commands: () => [...textCommands(this.editor, this.tableItems(this.editor), this.addItems(), () => this.askReminder(this.editor)), ...this.callItems()],
      callable: () => this.callItems(),
    }, world);
    this.listenTitle();
    const body = el("div", "note-body", [this.editor.view.dom]);
    body.addEventListener("contextmenu", (event) => this.openTextMenu(event, this.editor));
    const code = note.kind === "wifi" && button("add-button", [icon(ICONS.qrCode), TEXT.qrCode], () => actions.openWifiCode(this.note.id));
    const fields = [el("div", "note-fields", [this.extra, code, this.add]), this.form];
    const parts: Child[] = isPhone || note.kind ? [...fields, body, this.more] : [body, this.more, ...fields];
    this.node = el("article", `note-view${note.kind ? " is-item" : ""}`, [this.title, this.moment, ...parts, this.linked, this.counter.node]);
    takeFiles(this.node, (files) => void this.addAll(files));
    this.listenEmptySpace(body);
    this.update(note, files, isEditing, content);
    this.drawLinked();
  }

  /** What every text of the note does, the one of a long field too. */
  private eventsOf(of: () => Editor): Omit<EditorEvents, "call" | "room" | "tooLong" | "commands" | "callable"> {
    return {
      changed: () => this.takeOverSoon(),
      edit: () => this.actions.setEditing(true),
      done: () => this.actions.setEditing(false),
      selected: (x, y, bottom) => {
        this.active = of();
        this.showBar(x, y, bottom);
      },
      unselected: () => this.bar.hide(),
      pasted: (pictures) => void this.actions.addPictures(this.note.id, pictures).then((names) => this.showInText(names, of())),
      isFixed: () => !this.isWritable,
      titles: () => this.content.notes.filter(({ id, title }) => id !== this.note.id && title.trim()).map((note) => this.index.nameOf(note, this.note.folderId)),
    };
  }

  private openTextMenu(event: MouseEvent, editor: Editor): void {
    if (isPhone || (event.target as Element).closest(".ask-pill")) return;
    event.preventDefault();
    this.active = editor;
    const [first, ...others] = this.textItems();
    const links = linkItems(event.target as Element, this.world);
    this.menu.show(event.clientX, event.clientY, links.length ? [...links, { ...first!, divider: true }, ...others] : [first!, ...others]);
  }

  /** A long text field, written in its place. The assistant is not called in it: it never gets a field. */
  private fieldText(shown: ShownField | null): FieldText {
    const events: EditorEvents = {
      ...this.eventsOf(() => text.editor),
      call: null,
      room: () => MAX_ITEM_BYTES - this.weight() + bytesOf(text.value),
      tooLong: () => notify("error", `${TEXT.doesNotFit} ${TEXT.itemFull}`),
      commands: () => textCommands(text.editor, this.tableItems(text.editor), [], () => this.askReminder(text.editor)),
      callable: () => [],
    };
    const text: FieldText = new FieldText(shown, events, this.world, {
      write: (from, to) => this.actions.writeField(this.note.id, from, to),
      isThere: (field) => shownFields(this.note).some((shown) => isMeant(shown.field, field)),
      isNameFree: (name, { name: own }) => isFreeName(name, fieldsOf(this.note).filter((field) => field.name !== own)),
      isWritable: () => this.isWritable,
      copy: (value) => this.actions.copy(value),
      retry: () => this.actions.retryNote(this.note.id),
      nameFor: (name) => freeName(name, fieldsOf(this.note)),
      drop: (field) => (field ? askDrop(this.actions, this.note, field) : this.dropText(text)),
    }, this.menu);
    text.editor.view.dom.addEventListener("contextmenu", (event) => this.openTextMenu(event, text.editor));
    return text;
  }

  /** Starts a new section under the others. It is a field of the note as soon as something is typed in it. */
  private readonly addSection = (): void => {
    const open = this.texts.find(({ isNew }) => isNew);
    this.actions.setEditing(true);
    const text = open ?? this.fieldText(null);
    if (!open) {
      this.texts.push(text);
      text.setEditing(true);
      this.more.append(text.node);
    }
    text.node.scrollIntoView({ block: "nearest" });
    text.focus();
  };

  private dropText(text: FieldText): void {
    if (this.active === text.editor) this.active = this.editor;
    this.texts = this.texts.filter((one) => one !== text);
    text.node.remove();
    text.destroy();
  }

  /** The field a text shows: the same one, or the one that only got another name or value meanwhile. */
  private readonly shownBy = (text: FieldText, fields: readonly ShownField[]): ShownField | undefined =>
    fields.find(({ field }) => text.isOf(field) && text.holds(field)) ?? fields.find(({ field }) => field.value && text.holds(field)) ?? fields.find(({ field }) => text.isOf(field));

  /** The long text of a field that is shown; one that is written stays one when it gets short. */
  private drawTexts(fields: readonly ShownField[]): Map<ShownField, FieldText> {
    const shown = new Map<ShownField, FieldText>();
    const left = new Set(this.texts);
    for (const one of fields) {
      const known = [...left].find((text) => this.shownBy(text, fields) === one);
      if (!known && !isSection(one.field, this.note)) continue;
      const text = known ?? this.fieldText(one);
      left.delete(text);
      text.update(one, !this.title.readOnly);
      shown.set(one, text);
    }
    if ([...left].some(({ editor }) => editor === this.active)) this.active = this.editor;
    this.texts = [...shown.values()];
    const started = [...left].filter((text) => text.isNew || text.isAhead);
    for (const text of started) {
      left.delete(text);
      text.setEditing(!this.title.readOnly);
      this.texts.push(text);
    }
    if (!this.note.kind) setChildren(this.more, this.texts.map(({ node }) => node));
    for (const text of left) text.destroy();
    return shown;
  }

  private openForm(content: HTMLFormElement): void {
    this.form.replaceChildren(content);
    this.add.hidden = true;
    const inputs = [...this.form.querySelectorAll("input")];
    (inputs.find((input) => !input.value) ?? inputs[0])?.focus();
  }

  private readonly closeForm = (): void => {
    this.form.replaceChildren();
    this.add.hidden = !this.isWritable;
  };

  selectAll(): void {
    this.editor.selectAll();
  }

  /** What can be added to the note besides its text. */
  addItems(): MenuItem[] {
    const askFile = async (): Promise<void> => {
      const [file, ...others] = await this.actions.pickFiles();
      if (!file) return;
      if (others.length) {
        await this.attachAll([file, ...others]);
        return [file, ...others].forEach(this.actions.letGo);
      }
      this.openForm(fileForm(this.actions, this.note, file, () => (this.closeForm(), this.actions.letGo(file))));
      this.form.querySelector("input")?.setSelectionRange(0, stemLength(file.name));
    };
    return addItems(
      (kind) => this.openForm(fieldForm(this.actions, this.note, kind, this.closeForm)),
      () => void askFile().catch((error) => notify("error", message(error))),
      this.note.kind ? undefined : this.addSection,
    );
  }

  update(note: Note, files: Files | undefined, isEditing: boolean, content: VaultContent): void {
    this.note = note;
    this.add.hidden = !this.isWritable || this.form.childElementCount > 0;
    this.title.readOnly = !isEditing;
    this.node.classList.toggle("is-editing", isEditing);
    this.editor.setEditing(isEditing);
    if (this.title.value === this.agreedTitle && this.agreedTitle.trim() !== note.title) this.title.value = this.agreedTitle = note.title;
    if (this.node.isConnected) this.fitTitle();
    else requestAnimationFrame(() => this.fitTitle());
    if (this.editor.text === this.agreedText && this.agreedText !== note.text) {
      this.agreedText = note.text;
      this.editor.setText(note.text);
    }
    const isMoved = content.notes !== this.content.notes || content.folders !== this.content.folders;
    const isOther = isMoved || files !== this.files || note.waiting !== this.drawnWaiting;
    this.drawnWaiting = note.waiting;
    if (isMoved) {
      this.content = content;
      this.index = new NoteIndex(content.notes, content.folders);
      this.drawLinked();
    }
    this.files = files;
    if (isOther) for (const editor of this.editors) editor.drawAgain();
    this.moment.textContent = [!this.isWritable && TEXT.viewOnly, note.local !== "draft" && `${TEXT.changed} ${formatMoment(note.modified)}`].filter(Boolean).join(" · ");
    this.pill?.update();
    this.drawExtra(files);
    this.count();
  }

  /** Counts what is typed, the title or the text, when little room is left. */
  private count(): void {
    if (this.title.readOnly) return this.counter.hide();
    if (document.activeElement === this.title) this.counter.show(this.title.value.length, MAX_NAME);
    else {
      const { length } = this.editor;
      const weight = this.weight();
      if (weight / MAX_ITEM_BYTES > length / MAX_TEXT) this.counter.show(weight, MAX_ITEM_BYTES, formatSize);
      else this.counter.show(length, MAX_TEXT);
    }
  }

  private weight(text = this.editor.text): number {
    return weightOf({ title: this.title.value, text, fields: fieldsOf(this.note) });
  }

  private readonly room = (): number => MAX_ITEM_BYTES - this.weight("");

  private tellRoom(): void {
    const isFull = this.weight() / MAX_ITEM_BYTES > this.editor.length / MAX_TEXT;
    if (isFull) return notify("error", `${TEXT.doesNotFit} ${TEXT.itemFull}`);
    notify("error", `${TEXT.doesNotFit} ${TEXT.roomLeft} ${formatNumber(Math.max(0, MAX_TEXT - this.editor.length))}`);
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

  /** Shows a part of the texts, selected; the places are counted as if they were one. */
  reveal(from: number, to: number): void {
    let start = 0;
    for (const editor of this.editors) {
      if (from <= start + editor.length) return editor.reveal(from - start, to - start);
      start += editor.length + 1;
    }
  }

  /** Every text of the note, as they stand under each other. */
  private get editors(): Editor[] {
    return [this.editor, ...this.texts.map(({ editor }) => editor)];
  }

  /** Where a phrase is in the texts, as if they were one. */
  placesOf(phrase: string): Range[] {
    let start = 0;
    return this.editors.flatMap(({ text }) => {
      const places = findRanges(text, phrase).map(({ from, to }) => ({ from: from + start, to: to + start }));
      start += text.length + 1;
      return places;
    });
  }

  showFound(places: readonly Range[], current: number): void {
    let start = 0;
    for (const editor of this.editors) {
      const end = start + editor.length;
      const first = places.findIndex(({ from }) => from >= start);
      const own = places.filter(({ from, to }) => from >= start && to <= end).map(({ from, to }) => ({ from: from - start, to: to - start }));
      editor.showFound(own, own.length ? current - first : -1);
      start = end + 1;
    }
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

  /** Closes what is open in the note as Escape does. False when there is nothing. */
  stepBack(): boolean {
    const open = this.pill?.node ?? this.form.firstElementChild ?? (this.active.isOffering ? this.active.view.contentDOM : null);
    open?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    return open !== null;
  }

  /** The note is left: a question asked in it is given up. */
  leave(): void {
    this.bar.hide();
    this.pill?.stop();
    queueMicrotask(() => this.relink()); // (it changes other notes, and this one is left while the window is drawn)
  }

  destroy(): void {
    clearTimeout(this.typing);
    for (const { view } of this.editors) view.destroy();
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
  private showInText(names: readonly string[], editor = this.editor): void {
    if (!names.length || !editor.view.dom.isConnected) return;
    editor.insertLine(names.map((name) => `![[${name}]]`).join("\n"));
    this.takeOver();
  }

  private openFile(file: Attachment): void {
    openFile(this.menu, this.actions, {
      name: file.name,
      size: file.size,
      read: () => this.actions.readFile(this.note, file),
      items: (close) => [
        ...(this.changeOf(file) ? [] : [{ label: TEXT.saveAs, icon: ICONS.download, run: () => this.actions.saveFile(this.note, file) }]),
        ...this.fileItems(file, close),
      ],
    });
  }

  /** False in a vault that is shared only to be looked at. */
  get isWritable(): boolean {
    return canWrite(store.current, this.note.shareId);
  }

  /** What Proton does not have yet of a file. */
  private readonly changeOf = (file: Attachment) => this.note.waiting?.find(({ id }) => id === file.id);

  /** What can be done with an attached file besides saving it. */
  private fileItems(file: Attachment, close: () => void = () => undefined): MenuItem[] {
    const run = async (): Promise<void> => (this.actions.detach(this.note.id, file), close());
    return [
      ...(this.changeOf(file)?.mark === "failed" ? [{ label: TEXT.retry, icon: ICONS.refresh, run: () => this.actions.retryNote(this.note.id) }] : []),
      ...(!this.isWritable ? [] : isPicture(file.name) ? [{ label: TEXT.showInText, icon: ICONS.picture, run: () => (close(), this.showInText([file.name])) }] : []),
      ...(this.isWritable ? [{ label: TEXT.trash, icon: ICONS.trash, divider: true, run: () => ask({ title: `${TEXT.trash}: ${file.name}`, text: TEXT.dropFileAsk, action: TEXT.trash, isDanger: true, run }) }] : []),
    ];
  }

  /** The list of the notes with a link here. */
  private drawLinked(): void {
    const from = this.index.linkingTo(this.note);
    const row = (note: Note): HTMLElement => button("link-row", [icon(noteIcon(note)), el("span", "row-title", [note.title || TEXT.untitled])], () => this.actions.openNote(note.id));
    this.linked.replaceChildren(...(from.length ? [el("h2", "field-name", [TEXT.linkedFrom]), ...from.map(row)] : []));
  }

  /** Hands over what is typed but not taken over yet; a new section without a title gets one, unless it is still being written. */
  takeOver(isPause = false): void {
    clearTimeout(this.typing);
    const title = this.title.value;
    const { text } = this.editor;
    const before = { title: this.agreedTitle.trim(), text: this.agreedText };
    const change: { title?: string; text?: string } = {};
    if (title.trim() && title !== this.agreedTitle) change.title = title.trim();
    if (text !== this.agreedText) change.text = text;
    if (change.title !== undefined) this.agreedTitle = title;
    if (change.text !== undefined) this.agreedText = text;
    if (Object.keys(change).length) this.actions.changeNote(this.note.id, change, before);
    for (const text of this.texts) text.takeOver(isPause);
  }

  /** Where a part of the text is now; null when it changed or could be in more places. */
  private find({ from, raw }: Picked): number | null {
    const { text } = this.editor;
    if (text.startsWith(raw, from)) return from;
    const at = text.indexOf(raw);
    return at >= 0 && at === text.lastIndexOf(raw) ? at : null;
  }

  /** Puts a text of the assistant in this one; false when it is too long for it. */
  private write(text: string, from: number, to = from, isFromPill = false): boolean {
    if (!this.isWritable) {
      notify("error", TEXT.noPermission);
      return false;
    }
    const before = this.editor.text;
    if (!fitsNote(before.slice(0, from) + text + before.slice(to), before, this.room())) {
      if (!isFromPill) this.tellRoom();
      return false;
    }
    this.actions.setEditing(true);
    this.editor.write(text, from, to, isFromPill);
    this.takeOver();
    return true;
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
        const at = this.editor.pillAt ?? this.editor.length;
        const isWritten = this.write(answer, at, at, true);
        if (isWritten) this.pill = null;
        return isWritten;
      },
      close: () => {
        this.pill = null;
        this.editor.closePill(typed);
      },
      attach: (files) => void this.addAll(files.map(({ file }) => file)),
    });
    this.pill = pill;
    this.editor.openPill(pill, at);
    pill.focus();
  }

  /** Attaches files one after the other; what goes wrong with one is shown and the rest still go. */
  private async attachAll(files: readonly PickedFile[]): Promise<string[]> {
    const { id } = this.note;
    const names: string[] = [];
    for (const file of files) await this.actions.attach(id, file, file.name).then(() => names.push(file.name), () => undefined);
    return names;
  }

  /** Attaches files and shows the pictures among them in the text. */
  private async addAll(files: readonly PickedFile[]): Promise<void> {
    const { id } = this.note;
    const names = await this.attachAll(files);
    if (this.note.id === id) this.showInText(names.filter(isPicture));
  }

  private takeOverSoon(): void {
    this.count();
    clearTimeout(this.typing);
    this.typing = setTimeout(() => this.takeOver(true), TYPING_PAUSE_MS);
  }

  /** A click beside or below the text puts the cursor at its end, a double click there starts writing. */
  private listenEmptySpace(body: HTMLElement): void {
    const isEmptySpace = (event: MouseEvent): boolean => event.button === 0 && (event.target === body || event.target === this.node);
    this.node.addEventListener("mousedown", (event) => {
      if (!isEmptySpace(event)) return;
      event.preventDefault();
      if (!this.title.readOnly) this.textAt(event.clientY).focusEnd();
    });
    this.node.addEventListener("dblclick", (event) => {
      if (!isEmptySpace(event)) return;
      this.actions.setEditing(true);
      this.textAt(event.clientY).focusEnd();
    });
  }

  /** The text beside or above this height of the window. */
  private textAt(y: number): Editor {
    return this.texts.filter(({ node }) => node.getBoundingClientRect().top <= y).at(-1)?.editor ?? this.editor;
  }

  private listenTitle(): void {
    const { title } = this;
    title.placeholder = TEXT.noteTitle;
    title.setAttribute("aria-label", TEXT.noteTitle);
    title.rows = 1;
    title.autocomplete = "off";
    title.spellcheck = false;
    title.maxLength = MAX_NAME;
    title.addEventListener("beforeinput", (event) => {
      if (!/^insert(LineBreak|Paragraph)$/.test(event.inputType)) return;
      event.preventDefault();
      this.editor.view.focus();
    });
    title.addEventListener("input", () => {
      if (title.value.includes("\n")) title.value = title.value.replace(/\s*\n\s*/g, " ");
      this.fitTitle();
      this.takeOverSoon();
    });
    title.addEventListener("focus", () => this.count());
    title.addEventListener("blur", () => {
      this.count();
      this.takeOver();
      title.value = this.agreedTitle = this.agreedTitle.trim();
      this.relink();
    });
    title.addEventListener("dblclick", () => {
      if (title.readOnly) this.actions.setEditing(true);
    });
    title.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.actions.setEditing(false);
      const isInside = title.selectionEnd < title.value.length && title.clientHeight > 1.5 * parseFloat(getComputedStyle(title).lineHeight);
      if (event.key !== "Enter" && (event.key !== "ArrowDown" || isInside)) return;
      event.preventDefault();
      this.editor.view.focus();
    });
  }

  private readonly fitTitle = (): void => fitLines(this.title);

  private readonly format = (format: Tool): void => {
    if (isPhone && format === "table" && this.active.isInTable) return this.menu.show(0, 0, this.tableItems());
    if (format === "reminder") return this.askReminder(this.active);
    this.active.format(format);
    this.takeOver();
  };

  /** Asks when to remind, where the cursor is. */
  private askReminder(editor: Editor): void {
    this.actions.setEditing(true);
    const { left = 0, bottom = 0 } = editor.view.coordsAtPos(editor.cursor) ?? {};
    openReminderMenu(this.menu, left, bottom + CHIP_GAP_PX, (at) => (at ? this.remind(editor, at) : editor.view.focus()));
  }

  private remind(editor: Editor, at: Date): void {
    editor.remind(at);
    this.takeOver();
    askToNotify();
  }

  private showBar(x: number, y: number, bottom: number): void {
    const { active } = this;
    const { raw = "", text = "" } = active.picked ?? {};
    const moment = this.isWritable && !raw.includes("@") ? whenFrom(text) : null;
    this.bar.show(x, y, bottom, this.node.getBoundingClientRect().left, {
      apply: this.format,
      copy: () => this.actions.copy(active.selected),
      undo: active.canUndo ? () => active.undo() : null,
      ask: active !== this.editor || settings().assistant.service === "off" ? null : { label: shortName(), run: this.askAbout },
      remind: moment && { label: `${TEXT.reminder}: ${formatLongMoment(moment)}`, run: () => this.remind(active, moment) },
    });
  }

  private textItems(): MenuItem[] {
    const { active: editor, actions } = this;
    const isEditing = !this.title.readOnly;
    const picked = editor.selected;
    const items: MenuItem[] = [];
    if (picked && isEditing) items.push({ label: TEXT.cut, icon: ICONS.cut, keys: "Ctrl+X", run: () => void navigator.clipboard.writeText(picked).then(() => editor.insert(""), () => notify("error", TEXT.clipboardFailed)) });
    if (picked) items.push({ label: TEXT.copy, icon: ICONS.copy, keys: "Ctrl+C", run: () => actions.copy(picked) });
    if (isEditing) items.push({ label: TEXT.paste, icon: ICONS.paste, keys: "Ctrl+V", run: () => pasteWith((text) => editor.paste(text.replace(/\r\n?/g, "\n"))) });
    if (!isEditing && this.isWritable) items.push({ label: TEXT.editing, icon: ICONS.rename, keys: "Ctrl+E", run: () => actions.setEditing(true) });
    items.push({ label: TEXT.selectAll, icon: ICONS.selectAll, keys: "Ctrl+A", run: () => editor.selectAll() });
    if (editor === this.editor && settings().assistant.service !== "off") {
      if (picked) items.push({ label: askLabel(), icon: ICONS.ask, keys: "Ctrl+J", run: this.askAbout, divider: true });
      else if (isEditing) items.push(...this.callItems().map((item) => ({ ...item, keys: CALL, divider: true })));
    }
    if (isEditing && editor.isInTable && !picked) items.push(...this.tableItems());
    if (isEditing || (picked && this.isWritable)) items.push(...formatItems(this.format, picked !== ""));
    if (picked) return items;
    items.push({ label: TEXT.copyAll, icon: ICONS.copy, run: () => actions.copy(editor.text), divider: true });
    return items;
  }

  /** The assistant, called to the cursor. */
  private callItems(): Command[] {
    if (settings().assistant.service === "off" || this.pill) return [];
    return [{ label: writeHereLabel(), icon: ICONS.ask, words: "lumo assistant ai", run: () => (isReady() ? this.openPill(this.editor.cursor) : notify("error", TEXT.noKey)) }];
  }

  private tableItems(editor = this.active): MenuItem[] {
    return [
      { label: TEXT.addRow, icon: ICONS.add, divider: !isPhone, run: () => editor.changeTable((_, place) => rowBelow(place)) },
      { label: TEXT.addColumn, icon: ICONS.add, run: () => editor.changeTable(columnRight) },
      { label: TEXT.dropRow, icon: ICONS.trash, run: () => editor.changeTable((_, place) => dropRow(place)) },
      { label: TEXT.dropColumn, icon: ICONS.trash, run: () => editor.changeTable(dropColumn) },
    ];
  }

  private fieldCard(shown: ShownField): HTMLElement {
    const write = (): void => {
      const form = changeForm(this.actions, this.note, shown.field, () => {
        form.replaceWith(card);
        this.drawExtra(this.files);
      });
      card.replaceWith(form);
      const inputs = [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(".field-input")];
      inputs.at(-1)?.focus();
    };
    const card = fieldCard(shown, this.note, this.actions, { write: this.isWritable ? write : undefined, menu: this.menu });
    return card;
  }

  /** The fields and files; drawn again only when they changed, so a revealed value stays. */
  private drawExtra(files: Files | undefined): void {
    this.files = files;
    const fields = shownFields(this.note);
    const texts = this.drawTexts(fields);
    if (this.extra.querySelector("form")) return; // (a value is being typed there)
    const attached = shownFiles(this.note, files);
    const drawFile = (file: Attachment): HTMLElement => fileCard(this.note, file, this.actions, this.menu, () => this.openFile(file), () => this.fileItems(file));
    const isFirstOf = ({ place, section }: ExtraField, at: number): boolean => section !== undefined && fields[at - 1]?.field.place !== place;
    const drawField = (shown: ShownField, at: number): [string, () => HTMLElement][] => {
      const text = texts.get(shown);
      if (text) return this.note.kind ? [[text.key, () => text.node]] : [];
      return [[JSON.stringify([at, this.isWritable, shown.field, shown.change?.mark ?? (shown.change ? "waits" : ""), shown.change?.problem, shown.field.value ? "" : awayWords()]), () => this.fieldCard(shown)]];
    };
    const parts = fields.flatMap((shown, at): [string, () => HTMLElement][] => [
      ...(isFirstOf(shown.field, at) ? [[`section ${at} ${shown.field.section}`, () => el("h2", "field-section", [shown.field.section!])] as [string, () => HTMLElement]] : []),
      ...drawField(shown, at),
    ]);
    parts.push(...attached.list.map((file): [string, () => HTMLElement] => [JSON.stringify([file, this.isWritable, this.changeOf(file)]), () => drawFile(file)]));
    if (attached.rest) parts.push([`files ${attached.rest}`, () => missingFiles(attached.rest)]);
    const cards = new Map(parts.map(([key, draw]) => [key, this.cards.get(key) ?? draw()]));
    if (cards.size === this.cards.size && [...cards].every(([key, card]) => this.cards.get(key) === card)) return;
    this.cards = cards;
    setChildren(this.extra, [...cards.values()]);
  }
}
