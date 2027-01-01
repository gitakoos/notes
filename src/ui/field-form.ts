import { message } from "../app-store";
import { fieldLabel } from "../field-names";
import { formatSize } from "../format";
import { ICONS } from "../icons";
import type { PickedFile } from "../pass/api";
import { daySeconds, isoDay } from "../pass/day";
import { renamedFile } from "../pass/files";
import { fits, MAX_ITEM_BYTES, MAX_NAME, MAX_TEXT, weightOf } from "../pass/lengths";
import { isFixed, isFreeName, type ExtraField, type FieldKind, type Note } from "../pass/model";
import { parseTotp } from "../pass/totp";
import { fieldsOf } from "../pass/waiting";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { limited } from "./counter";
import { ask } from "./dialog";
import { button, el, icon, iconButton } from "./dom";
import type { MenuItem } from "./popover";

const KINDS: Record<FieldKind, { label: string; icon: string }> = {
  hidden: { label: TEXT.addSecret, icon: ICONS.secret },
  totp: { label: TEXT.addTotp, icon: ICONS.totp },
  text: { label: TEXT.addText, icon: ICONS.text },
  timestamp: { label: TEXT.addDate, icon: ICONS.today },
};

/** What can be added to a note besides its text. */
export const addItems = (askField: (kind: FieldKind) => void, askFile: () => void, addSection?: () => void): MenuItem[] => [
  ...(addSection ? [{ label: TEXT.addPart, icon: ICONS.text, run: addSection }] : []),
  ...(Object.keys(KINDS) as FieldKind[]).filter((kind) => !addSection || kind !== "text").map((kind) => ({ ...KINDS[kind], run: () => askField(kind) })),
  { label: TEXT.addFiles, icon: ICONS.file, run: askFile, divider: true },
];

type Input = HTMLInputElement | HTMLTextAreaElement;

function plain<T extends Input>(input: T, value: string): T {
  input.className = "field-input";
  input.value = value;
  input.autocomplete = "off";
  input.autocapitalize = "off";
  input.spellcheck = false;
  return input;
}

const lineInput = (value: string): HTMLInputElement => plain(el("input"), value);

function linesInput(value: string): HTMLTextAreaElement {
  const input = plain(el("textarea"), value);
  input.rows = 1;
  return input;
}

/** What is typed under its label, which counts the characters when little room is left. */
const labelled = (label: string, input: Input, max: number, content: HTMLElement = input): HTMLLabelElement => el("label", "field-label", [el("span", "field-head", [label, limited(input, max)]), content]);

/** Where a value is typed. A hidden one is covered until the eye is pressed; one that has lines keeps them. A date is picked. */
function valueInput(actions: Actions, kind: FieldKind, value: string, hasLines = value.includes("\n")): { input: Input; node: HTMLElement } {
  if (kind === "timestamp") {
    const day = plain(el("input"), "");
    day.type = "date";
    day.value = value ? isoDay(value) : "";
    return { input: day, node: day };
  }
  const input = kind === "text" || hasLines ? linesInput(value) : plain(el("input"), value);
  if (kind === "text") return { input, node: input };
  input.classList.add("is-covered");
  input.dataset.secret = "";
  const copyPicked = (event: Event): void => {
    event.preventDefault();
    const [from, to] = [input.selectionStart ?? 0, input.selectionEnd ?? 0];
    if (from === to) return;
    actions.copySecret(input.value.slice(from, to));
    if (event.type !== "cut") return;
    input.setRangeText("", from, to, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  input.addEventListener("copy", copyPicked);
  input.addEventListener("cut", copyPicked);
  const eye = iconButton(TEXT.show, ICONS.show, (event) => {
    event.preventDefault();
    const isCovered = input.classList.toggle("is-covered");
    eye.title = isCovered ? TEXT.show : TEXT.hide;
    eye.setAttribute("aria-label", eye.title);
    eye.replaceChildren(icon(isCovered ? ICONS.show : ICONS.hidden));
  });
  return { input, node: el("div", "field-covered", [input, eye]) };
}

/** What was typed, as the field has it. */
const typed = (kind: FieldKind, input: Input): string => (kind === "timestamp" ? (daySeconds(input.value) ?? "") : input.value);

interface Form {
  glyph: string;
  title: string;
  /** What stands small beside the title. */
  hint?: string;
  rows: HTMLElement[];
  send: string;
  /** Deletes what is being changed, after a question. */
  drop?: () => void;
  /** What is wrong with what was typed; empty when it can be sent. */
  check?: () => string;
  isReady: () => boolean;
  submit: () => Promise<void> | void;
  close: () => void;
}

/** A form in the shape of a field: its icon, its name, and what is typed under each other. It stays with what was typed when sending fails. */
function inPlace({ glyph, title, hint, rows, send, drop, check, isReady, submit, close }: Form): HTMLFormElement {
  const problem = el("p", "hint is-error");
  const save = el("button", "pill pill-line", [send]);
  save.type = "submit";
  const cancel = button("pill", TEXT.cancel, close);
  const remove = drop ? button("pill pill-danger field-drop", TEXT.trash, drop) : null;
  const form = el("form", "field-card field-form", [
    icon(glyph),
    el("div", "field-main", [el("h2", "field-title", [title, hint ? el("span", "file-size", [hint]) : null]), ...rows, problem, el("div", "field-buttons", [remove, cancel, save])]),
  ]);
  const complain = (words: string): void => {
    problem.textContent = words;
    problem.hidden = !words;
  };
  const sync = (): void => void (save.disabled = !isReady());
  form.addEventListener("input", () => {
    complain("");
    sync();
  });
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !cancel.disabled) close();
    if (event.key !== "Enter" || !event.ctrlKey || save.disabled) return;
    event.preventDefault();
    form.requestSubmit();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const wrong = check?.();
    if (wrong) return complain(wrong);
    save.disabled = cancel.disabled = true;
    if (remove) remove.disabled = true;
    save.textContent = TEXT.pending;
    void Promise.resolve(submit()).then(close, (error) => {
      save.textContent = send;
      cancel.disabled = false;
      if (remove) remove.disabled = false;
      sync();
      complain(message(error));
    });
  });
  complain("");
  sync();
  return form;
}

/** The name a chosen file gets in Proton, where it cannot be changed any more. */
export function fileForm(actions: Actions, note: Note, file: PickedFile, close: () => void): HTMLFormElement {
  const name = lineInput(file.name);
  return inPlace({
    glyph: ICONS.file,
    title: TEXT.addFile,
    hint: formatSize(file.size),
    rows: [labelled(TEXT.fileName, name, MAX_NAME)],
    send: TEXT.attach,
    isReady: () => name.value.trim() !== "",
    submit: () => actions.attach(note.id, file, renamedFile(name.value, file.name)),
    close,
  });
}

/** Why a note has no room for these fields; empty when it has. */
const noRoom = ({ title, text }: Note, before: readonly ExtraField[], after: readonly ExtraField[]): string =>
  fits(weightOf({ title, text, fields: after }), weightOf({ title, text, fields: before }), MAX_ITEM_BYTES) ? "" : `${TEXT.doesNotFit} ${TEXT.itemFull}`;

/** The name and the value of a new field, written where it will be. */
export function fieldForm(actions: Actions, note: Note, kind: FieldKind, close: () => void): HTMLFormElement {
  const name = lineInput(kind === "totp" && isFreeName("TOTP", fieldsOf(note)) ? "TOTP" : "");
  const { input, node } = valueInput(actions, kind, "");
  return inPlace({
    glyph: KINDS[kind].icon,
    title: KINDS[kind].label,
    rows: [labelled(TEXT.fieldName, name, MAX_NAME), labelled(kind === "totp" ? TEXT.totpValue : TEXT.fieldValue, input, MAX_TEXT, node)],
    send: TEXT.save,
    isReady: () => name.value.trim() !== "" && typed(kind, input).trim() !== "",
    check: () => (!isFreeName(name.value, fieldsOf(note)) ? TEXT.badFieldName : kind === "totp" && !parseTotp(input.value) ? TEXT.badTotp : noRoom(note, fieldsOf(note), [...fieldsOf(note), { kind, name: name.value, value: typed(kind, input) }])),
    submit: () => actions.changeField(note.id, null, { kind, name: name.value.trim(), value: typed(kind, input).trim() }),
    close,
  });
}

/** Asks, then deletes a field; the earlier versions of the note still have it. */
export const askDrop = (actions: Actions, note: Note, field: ExtraField, done: () => void = () => undefined): void =>
  ask({ title: `${TEXT.trash}: ${field.name}`, text: TEXT.dropFieldAsk, action: TEXT.trash, isDanger: true, run: async () => (actions.changeField(note.id, field, null), done()) });

/** Another name or value for a field, written in its place, and its deletion. */
export function changeForm(actions: Actions, note: Note, field: ExtraField, close: () => void): HTMLFormElement {
  const { kind } = field;
  const isNamed = !isFixed(field);
  const before = field.isEmpty ? "" : field.value;
  const others = fieldsOf(note).filter((other) => other !== field);
  const name = lineInput(field.name);
  const { input, node } = valueInput(actions, kind, before, before.includes("\n") || field.place === "private-key");
  const isRenamed = (): boolean => name.value.trim() !== field.name;
  const isChanged = (): boolean => typed(kind, input) !== before;
  return inPlace({
    glyph: KINDS[kind].icon,
    title: isNamed ? KINDS[kind].label : fieldLabel(field),
    rows: [...(isNamed ? [labelled(TEXT.fieldName, name, MAX_NAME)] : []), labelled(kind === "totp" ? TEXT.totpValue : TEXT.fieldValue, input, MAX_TEXT, node)],
    send: TEXT.save,
    drop: isNamed ? () => askDrop(actions, note, field, close) : undefined,
    isReady: () => name.value.trim() !== "" && typed(kind, input).trim() !== "" && (isRenamed() || isChanged()),
    check: () => (isRenamed() && !isFreeName(name.value, others) ? TEXT.badFieldName : kind === "totp" && !parseTotp(input.value) ? TEXT.badTotp : noRoom(note, fieldsOf(note), [...others, { kind, name: name.value, value: typed(kind, input) }])),
    submit: () => actions.changeField(note.id, field, { ...field, name: isRenamed() ? name.value.trim() : field.name, value: typed(kind, input), isEmpty: undefined }),
    close,
  });
}
