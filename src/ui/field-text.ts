import { notify } from "../app-store";
import { ICONS } from "../icons";
import { MAX_NAME } from "../pass/lengths";
import { emptied, isFixed, type ExtraField } from "../pass/model";
import type { ShownField } from "../pass/waiting";
import { isPhone } from "../phone";
import { TEXT } from "../text";
import { el, fitLines, iconButton } from "./dom";
import { Editor, type EditorEvents } from "./editor";
import { savingDot } from "./marks";
import type { ContextMenu, MenuItem } from "./popover";
import type { TextWorld } from "./text-world";

export interface FieldTextHost {
  /** Takes the field over as it is now; a new one without `from`. */
  write(from: ExtraField | null, to: ExtraField): void;
  /** Whether the note still has the field as it was. */
  isThere(field: ExtraField): boolean;
  isNameFree(name: string, field: ExtraField): boolean;
  /** This name, or one like it that no field has. */
  nameFor(name: string): string;
  isWritable(): boolean;
  copy(text: string): void;
  retry(): void;
  /** Deletes the field, or takes away a new one nothing was typed in. */
  drop(field: ExtraField | null): void;
}

let made = 0;

/** A text field as a section of the note: its name is a title, its text is written in place like the one of the note. */
export class FieldText {
  /** Stays the same while the field gets other names and texts. */
  readonly key = `text ${made++}`;
  readonly node: HTMLElement;
  readonly editor: Editor;
  private readonly name = el("textarea", "part-name");
  private readonly mark = el("span", "part-mark");
  private readonly problem = el("p", "hint is-error");
  /** Null for a new one nothing was typed in yet. */
  private field: ExtraField | null;
  private isFailed = false;
  /** The text as last agreed with the state. */
  private agreed: string;

  constructor(
    shown: ShownField | null,
    private readonly events: EditorEvents,
    world: TextWorld,
    private readonly host: FieldTextHost,
    menu: ContextMenu,
  ) {
    this.field = shown?.field ?? null;
    this.agreed = this.field?.value ?? "";
    this.name.value = this.field?.name ?? "";
    this.editor = new Editor(this.agreed, events, world);
    const more: HTMLElement = iconButton(TEXT.more, ICONS.more, () => menu.toggleUnder(more, this.items()));
    const copy = !isPhone && iconButton(TEXT.copy, ICONS.copy, () => host.copy(this.editor.text));
    this.node = el("section", "note-part", [el("header", "part-head", [this.name, this.mark, el("div", "part-tools", [copy, more])]), this.problem, this.editor.view.dom]);
    this.listen();
  }

  /** Whether it is not a field of the note yet. */
  get isNew(): boolean {
    return this.field === null;
  }

  /** The text as the note has it, without what is only typed. */
  get value(): string {
    return this.agreed;
  }

  /** Whether something is typed that was not taken over yet. */
  get isAhead(): boolean {
    return this.editor.text !== this.agreed;
  }

  /** Whether the text shown here is the one of this field, whatever its name is. */
  holds({ value, kind, place }: ExtraField): boolean {
    return this.field !== null && kind === "text" && value === this.agreed && place === this.field.place;
  }

  /** Whether this is the field that is shown here. */
  isOf({ name, kind, place }: ExtraField): boolean {
    return this.field !== null && kind === "text" && name === this.field.name && place === this.field.place;
  }

  update({ field, change }: ShownField, isEditing: boolean): void {
    // (what another device wrote meanwhile stays apart from what is typed here: `change` sees that the field is gone)
    const isOther = this.isAhead && field.value !== this.agreed && field.value !== this.editor.text;
    if (!isOther) {
      if (document.activeElement !== this.name || this.name.value === this.field?.name) this.name.value = field.name;
      this.field = field;
      if (!this.isAhead) this.editor.setText(field.value);
      this.agreed = field.value;
    }
    this.setEditing(isEditing);
    this.isFailed = change?.mark === "failed";
    this.mark.replaceChildren(...[change && savingDot(change.mark ?? "dirty")].filter((dot) => dot instanceof HTMLElement));
    this.problem.textContent = this.isFailed ? (change?.problem ?? TEXT.notSaved) : "";
    if (this.node.isConnected) fitLines(this.name);
    else requestAnimationFrame(() => fitLines(this.name));
  }

  setEditing(on: boolean): void {
    this.name.readOnly = !on;
    this.editor.setEditing(on);
  }

  /** Starts writing a new one. */
  focus(): void {
    this.name.focus();
  }

  /** Hands over what is typed but not taken over yet. While the writing only rests, a new one waits for its title. */
  takeOver(isPause: boolean): void {
    const { text } = this.editor;
    if (this.field && !isPause) this.takeName();
    if (this.field) {
      if (text === this.agreed) return;
      this.agreed = text;
      return this.change(this.withText(this.field, text));
    }
    const name = this.name.value.trim();
    if ((!name && !text.trim()) || (isPause && (!name || document.activeElement === this.name))) return;
    this.agreed = text;
    this.change(this.withText({ name: this.host.nameFor(name || TEXT.partName), kind: "text", value: "" }, text));
    this.name.value = this.field!.name;
  }

  destroy(): void {
    this.editor.view.destroy();
  }

  private withText(field: ExtraField, text: string): ExtraField {
    return text.trim() ? { ...field, value: text, isEmpty: undefined } : emptied(field);
  }

  private change(to: ExtraField): void {
    const from = this.field;
    if (!from || from.place || this.host.isThere(from)) {
      this.field = to;
      return this.host.write(from, to);
    }
    this.field = { ...to, name: this.host.nameFor(to.name) };
    this.name.value = this.field.name;
    notify("ok", `${TEXT.fieldElsewhere} ${this.field.name}`);
    this.host.write(null, this.field);
  }

  private takeName(): void {
    const { field } = this;
    if (!field) return this.takeOver(true);
    const name = this.name.value.trim();
    const isFree = this.host.isNameFree(name, field);
    if (name && name !== field.name && isFree) this.change({ ...field, name });
    else if (name && !isFree) notify("error", TEXT.badFieldName);
    this.name.value = this.field!.name;
    fitLines(this.name);
  }

  private items(): MenuItem[] {
    const { host } = this;
    return [
      { label: TEXT.copy, icon: ICONS.copy, run: () => host.copy(this.editor.text) },
      ...(this.isFailed ? [{ label: TEXT.retry, icon: ICONS.refresh, run: () => host.retry() }] : []),
      ...(host.isWritable() && !(this.field && isFixed(this.field)) ? [{ label: TEXT.trash, icon: ICONS.trash, divider: true, run: () => host.drop(this.field) }] : []),
    ];
  }

  private listen(): void {
    const { name, editor } = this;
    name.rows = 1;
    name.maxLength = MAX_NAME;
    name.autocomplete = "off";
    name.spellcheck = false;
    name.placeholder = TEXT.noteTitle;
    name.setAttribute("aria-label", TEXT.noteTitle);
    name.addEventListener("input", () => {
      if (name.value.includes("\n")) name.value = name.value.replace(/\s*\n\s*/g, " ");
      fitLines(name);
    });
    name.addEventListener("blur", () => this.takeName());
    name.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.events.done();
      if (event.key !== "Enter") return;
      event.preventDefault();
      editor.view.focus();
    });
    this.node.addEventListener("focusout", ({ relatedTarget }) => {
      const isEmpty = this.isNew && !name.value.trim() && !editor.text.trim();
      if (isEmpty && relatedTarget instanceof Node && !this.node.contains(relatedTarget)) queueMicrotask(() => this.isNew && this.host.drop(null));
    });
    if (isPhone) return;
    name.addEventListener("click", () => {
      if (!name.readOnly) return;
      this.events.edit();
      name.focus();
    });
    editor.view.contentDOM.addEventListener("click", (event) => {
      const isOnLink = (event.target as Element).closest("[data-note], [data-file], [data-address], input, button");
      if (name.readOnly && !isOnLink && getSelection()?.isCollapsed !== false) editor.writeAt(event.clientX, event.clientY);
    });
  }
}
