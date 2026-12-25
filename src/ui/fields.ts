import { notify } from "../app-store";
import { formatDate, formatSize } from "../format";
import { ICONS } from "../icons";
import { isChangeable, isRemakeable, type Attachment, type ExtraField, type FieldKind, type Note } from "../pass/model";
import { parseTotp, secondsLeft, totpCode, type Totp } from "../pass/totp";
import type { Files } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon, iconButton } from "./dom";
import type { FileToShow } from "./viewer";

const MASK = "••••••••";
const TICK_MS = 1000;

/** A field in one row: its icon, its name over what it has, and its tools at the right. */
const card = (name: string, glyph: string, content: HTMLElement, tools: HTMLElement[] = []): HTMLElement =>
  el("section", "field-card", [icon(glyph), el("div", "field-main", [el("h2", "field-name", [name]), content]), tools.length > 0 && el("div", "field-tools", tools)]);

/** "123456" as "123 456". */
const spaced = (code: string): string => `${code.slice(0, Math.ceil(code.length / 2))} ${code.slice(Math.ceil(code.length / 2))}`;

/** The code of a TOTP field with the time it has left; it renews itself while it is on the screen. */
function totpCard(name: string, totp: Totp, actions: Actions, change: HTMLElement): HTMLElement {
  const copyCode = (): void => void totpCode(totp, Date.now()).then((now) => actions.copySecret(now));
  const code = button("totp-code", "…", copyCode);
  code.title = TEXT.copy;
  const left = el("span", "totp-left");
  const bar = el("span", "totp-bar", [el("span", "totp-fill")]);
  const row = el("div", "secret-row", [code, bar, left]);
  let shownFor = -1;
  const tick = (): void => {
    const now = Date.now();
    const seconds = secondsLeft(totp, now);
    left.textContent = `${seconds} s`;
    bar.style.setProperty("--left", String(seconds / totp.period));
    const step = Math.floor(now / 1000 / totp.period);
    if (step === shownFor) return;
    shownFor = step;
    void totpCode(totp, now).then((text) => (code.textContent = spaced(text)));
  };
  tick();
  const timer = setInterval(() => (row.isConnected ? tick() : clearInterval(timer)), TICK_MS);
  return card(name, ICONS.totp, row, [change, iconButton(TEXT.copy, ICONS.copy, copyCode)]);
}

/** The icon of each kind of field. */
export const FIELD_ICONS: Record<FieldKind, string> = { text: ICONS.text, hidden: ICONS.secret, totp: ICONS.totp, timestamp: ICONS.today };

/** `change` opens the field for writing; the CLI cannot do that for every note, and then the button says where it can be done. */
export function fieldCard(field: ExtraField, note: Note, actions: Actions, change: () => void): HTMLElement {
  const canRemake = isRemakeable(note);
  const edit = iconButton(canRemake ? TEXT.changeField : TEXT.changeValue, ICONS.rename, canRemake || isChangeable(field, note.fields) ? change : () => notify("ok", TEXT.fieldElsewhere));
  if (field.kind === "text") return card(field.name, ICONS.text, el("div", "field-text", [field.value]), [edit, iconButton(TEXT.copy, ICONS.copy, () => actions.copy(field.value))]);
  if (field.kind === "timestamp") return card(field.name, ICONS.today, el("div", "field-text", [formatDate(field.value) || field.value]));
  const glyph = FIELD_ICONS[field.kind];
  if (!field.value) return card(field.name, glyph, el("div", "hint", [TEXT.secretAway]));
  const totp = field.kind === "totp" ? parseTotp(field.value) : null;
  if (totp) return totpCard(field.name, totp, actions, edit);
  const toggle = (): void => {
    if (value.classList.contains("shown") && !getSelection()?.isCollapsed) return;
    const shown = value.classList.toggle("shown");
    value.textContent = shown ? field.value : MASK;
    value.title = reveal.title = shown ? TEXT.hide : TEXT.show;
    reveal.setAttribute("aria-label", reveal.title);
    reveal.replaceChildren(icon(shown ? ICONS.hidden : ICONS.show));
  };
  const value = button("secret-value", MASK, toggle);
  value.title = TEXT.show;
  value.addEventListener("copy", (event) => {
    event.preventDefault();
    actions.copySecret(String(getSelection()));
  });
  const reveal = iconButton(TEXT.show, ICONS.show, toggle);
  return card(field.name, glyph, value, [reveal, edit, iconButton(TEXT.copy, ICONS.copy, () => actions.copySecret(field.value))]);
}

export function filesCard(note: Note, files: Files | undefined, actions: Actions, show: (file: FileToShow) => void): HTMLElement {
  const row = (file: Attachment): HTMLElement =>
    el("li", "file-row", [
      button("file-name", file.name, () => show({ name: file.name, size: file.size, read: () => actions.readFile(note, file), items: () => [{ label: TEXT.saveAs, icon: ICONS.download, run: () => actions.saveFile(note, file) }] })),
      el("span", "file-size", [formatSize(file.size)]),
      iconButton(TEXT.saveAs, ICONS.download, () => actions.saveFile(note, file)),
    ]);
  const content = files === undefined || files === "loading" ? el("div", "skeleton skel-row") : files === "failed" ? el("p", "hint", [TEXT.filesFailed]) : el("ul", "file-list", files.map(row));
  return card(TEXT.attachments, ICONS.file, content);
}
