import { message } from "../app-store";
import { formatSize } from "../format";
import { ICONS } from "../icons";
import type { PickedFile } from "../pass/api";
import { renamedFile } from "../pass/files";
import type { FieldKind, Note } from "../pass/model";
import { parseTotp } from "../pass/totp";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon } from "./dom";
import type { MenuItem } from "./popover";

/** The names a new field cannot have: the CLI would change the note or an older field instead. */
const OWN_FIELDS = ["title", "note", "notes", "name"];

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

function textField(label: string, value: string, type: string): HTMLInputElement {
  const input = el("input", "field-input");
  input.type = type;
  input.value = value;
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  input.autocomplete = "off";
  input.spellcheck = false;
  return input;
}

/** The name a chosen file gets in Proton, where it cannot be changed any more. */
export function fileForm(actions: Actions, note: Note, file: PickedFile, close: () => void): HTMLFormElement {
  const name = textField(TEXT.fileName, file.name, "text");
  name.maxLength = MAX_NAME;
  const save = el("button", "pill", [TEXT.attach]);
  save.type = "submit";
  const cancel = button("pill", TEXT.cancel, close);
  const form = el("form", "field-card field-form", [
    el("h2", "field-name", [icon(ICONS.file), TEXT.addFile, el("span", "file-size", [formatSize(file.size)])]),
    el("div", "field-inputs is-single", [name]),
    el("div", "field-buttons", [save, cancel]),
  ]);
  const sync = (): void => void (save.disabled = !name.value.trim());
  form.addEventListener("input", sync);
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !cancel.disabled) close();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    save.disabled = name.disabled = cancel.disabled = true;
    void actions.attach(note.id, file.id, renamedFile(name.value, file.name)).then(close, () => {
      name.disabled = cancel.disabled = false;
      sync();
    });
  });
  return form;
}

/** The name and the value of a new field, written where it will be. It stays with what was typed when saving fails. */
export function fieldForm(actions: Actions, note: Note, kind: NewKind, close: () => void): HTMLFormElement {
  const taken = new Set([...OWN_FIELDS, ...note.fields.map((field) => field.name.toLowerCase())]);
  const name = textField(TEXT.fieldName, kind === "totp" && !taken.has("totp") ? "TOTP" : "", "text");
  const value = textField(kind === "totp" ? TEXT.totpValue : TEXT.fieldValue, "", kind === "text" ? "text" : "password");
  name.maxLength = MAX_NAME;
  const problem = el("p", "hint is-error");
  const save = el("button", "pill", [TEXT.save]);
  save.type = "submit";
  const form = el("form", "field-card field-form", [
    el("h2", "field-name", [icon(KINDS[kind].icon), KINDS[kind].label]),
    el("div", "field-inputs", [name, value]),
    problem,
    el("div", "field-buttons", [save, button("pill", TEXT.cancel, close)]),
  ]);
  const complain = (words: string): void => {
    problem.textContent = words;
    problem.hidden = !words;
  };
  const sync = (): void => void (save.disabled = !name.value.trim() || !value.value.trim());
  form.addEventListener("input", () => {
    complain("");
    sync();
  });
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const title = name.value.trim();
    const content = value.value.trim();
    if (taken.has(title.toLowerCase()) || title.includes("=")) return complain(TEXT.badFieldName);
    if (kind === "totp" && !parseTotp(content)) return complain(TEXT.badTotp);
    save.disabled = true;
    save.textContent = TEXT.pending;
    void actions.addField(note.id, kind, title, content).then(close, (error) => {
      save.textContent = TEXT.save;
      sync();
      complain(message(error));
    });
  });
  complain("");
  sync();
  return form;
}
