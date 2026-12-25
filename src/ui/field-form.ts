import { message } from "../app-store";
import { formatSize } from "../format";
import { ICONS } from "../icons";
import type { PickedFile } from "../pass/api";
import { renamedFile } from "../pass/files";
import { isChangeable, isFreeName, isRemakeable, type ExtraField, type FieldKind, type Note } from "../pass/model";
import { parseTotp } from "../pass/totp";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { ask } from "./dialog";
import { button, el, icon, iconButton } from "./dom";
import type { MenuItem } from "./popover";

type NewKind = Exclude<FieldKind, "timestamp">;

const KINDS: Record<NewKind, { label: string; icon: string }> = {
  hidden: { label: TEXT.addSecret, icon: ICONS.secret },
  totp: { label: TEXT.addTotp, icon: ICONS.totp },
  text: { label: TEXT.addText, icon: ICONS.text },
};

/** The longest name Proton gets from here (`check_title` in the Rust host). */
const MAX_NAME = 500;

/** What can be added to a note besides its text. */
export const addItems = (askField: (kind: NewKind) => void, askFile: () => void): MenuItem[] => [
  ...(Object.keys(KINDS) as NewKind[]).map((kind) => ({ ...KINDS[kind], run: () => askField(kind) })),
  { label: TEXT.addFile, icon: ICONS.file, run: askFile, divider: true },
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

function lineInput(value: string): HTMLInputElement {
  const input = plain(el("input"), value);
  input.maxLength = MAX_NAME;
  return input;
}

function linesInput(value: string): HTMLTextAreaElement {
  const input = plain(el("textarea"), value);
  input.rows = 1;
  return input;
}

const labelled = (label: string, content: HTMLElement): HTMLLabelElement => el("label", "field-label", [label, content]);

/** Where a value is typed. A hidden one is covered until the eye is pressed; one that has lines keeps them. */
function valueInput(actions: Actions, kind: NewKind, value: string): { input: Input; node: HTMLElement } {
  const input = kind === "text" || value.includes("\n") ? linesInput(value) : plain(el("input"), value);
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

interface Form {
  glyph: string;
  title: string;
  /** What stands small beside the title. */
  hint?: string;
  rows: HTMLElement[];
  send: string;
  /** Deletes what is being changed, after a question. */
  drop?: () => void;
  /** What saving will do beyond the plain; empty when nothing. */
  explain?: () => string;
  /** What is wrong with what was typed; empty when it can be sent. */
  check?: () => string;
  isReady: () => boolean;
  submit: () => Promise<void>;
  close: () => void;
}

/** A form in the shape of a field: its icon, its name, and what is typed under each other. It stays with what was typed when sending fails. */
function inPlace({ glyph, title, hint, rows, send, drop, explain, check, isReady, submit, close }: Form): HTMLFormElement {
  const problem = el("p", "hint is-error");
  const save = el("button", "pill pill-line", [send]);
  save.type = "submit";
  const cancel = button("pill", TEXT.cancel, close);
  const remove = drop ? button("pill pill-danger field-drop", TEXT.trash, drop) : null;
  const explanation = el("p", "hint");
  const form = el("form", "field-card field-form", [
    icon(glyph),
    el("div", "field-main", [el("h2", "field-title", [title, hint ? el("span", "file-size", [hint]) : null]), ...rows, explanation, problem, el("div", "field-buttons", [remove, cancel, save])]),
  ]);
  const complain = (words: string): void => {
    problem.textContent = words;
    problem.hidden = !words;
  };
  const sync = (): void => {
    save.disabled = !isReady();
    explanation.textContent = explain?.() ?? "";
    explanation.hidden = !explanation.textContent;
  };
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
    void submit().then(close, (error) => {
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
    rows: [labelled(TEXT.fileName, name)],
    send: TEXT.attach,
    isReady: () => name.value.trim() !== "",
    submit: () => actions.attach(note.id, file.id, renamedFile(name.value, file.name)),
    close,
  });
}

/** The name and the value of a new field, written where it will be. */
export function fieldForm(actions: Actions, note: Note, kind: NewKind, close: () => void): HTMLFormElement {
  const name = lineInput(kind === "totp" && isFreeName("TOTP", note.fields) ? "TOTP" : "");
  const { input, node } = valueInput(actions, kind, "");
  return inPlace({
    glyph: KINDS[kind].icon,
    title: KINDS[kind].label,
    rows: [labelled(TEXT.fieldName, name), labelled(kind === "totp" ? TEXT.totpValue : TEXT.fieldValue, node)],
    send: TEXT.save,
    isReady: () => name.value.trim() !== "" && input.value.trim() !== "",
    check: () => (!isFreeName(name.value, note.fields) ? TEXT.badFieldName : kind === "totp" && !parseTotp(input.value) ? TEXT.badTotp : ""),
    submit: () => actions.setField(note.id, kind, name.value.trim(), input.value.trim()),
    close,
  });
}

/** Another name or value for a field, written in its place, and its deletion. */
export function changeForm(actions: Actions, note: Note, field: ExtraField, close: () => void): HTMLFormElement {
  const kind = field.kind === "timestamp" ? "text" : field.kind;
  const canRemake = isRemakeable(note);
  const others = note.fields.filter((other) => other !== field);
  const name = lineInput(field.name);
  const { input, node } = valueInput(actions, kind, field.value);
  const isRenamed = (): boolean => name.value.trim() !== field.name;
  const isChanged = (): boolean => input.value !== field.value;
  const drop = (): void =>
    ask({ title: `${TEXT.trash}: ${field.name}`, text: TEXT.remakeHint, action: TEXT.trash, isDanger: true, run: () => actions.changeField(note.id, field, null).then(close) });
  return inPlace({
    glyph: KINDS[kind].icon,
    title: canRemake ? KINDS[kind].label : field.name,
    rows: [...(canRemake ? [labelled(TEXT.fieldName, name)] : []), labelled(kind === "totp" ? TEXT.totpValue : TEXT.fieldValue, node)],
    send: TEXT.save,
    drop: canRemake ? drop : undefined,
    explain: () => (!canRemake ? TEXT.onlyValueHere : isRenamed() || (isChanged() && !isChangeable(field, note.fields)) ? TEXT.remakeHint : ""),
    isReady: () => name.value.trim() !== "" && input.value.trim() !== "" && (isRenamed() || isChanged()),
    check: () => (isRenamed() && !isFreeName(name.value, others) ? TEXT.badFieldName : kind === "totp" && !parseTotp(input.value) ? TEXT.badTotp : ""),
    submit: () => actions.changeField(note.id, field, { kind, name: isRenamed() ? name.value.trim() : field.name, value: input.value }),
    close,
  });
}
