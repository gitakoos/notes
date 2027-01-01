import { store } from "../app-store";
import { fieldLabel } from "../field-names";
import { formatDay, formatSize } from "../format";
import { ICONS } from "../icons";
import { isFixed, type Attachment, type FieldKind, type Note, type NoteChange } from "../pass/model";
import { parseTotp, secondsLeft, totpCode, type Totp } from "../pass/totp";
import type { ShownField, ShownFiles } from "../pass/waiting";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { isPhone } from "../phone";
import { button, el, icon, iconButton, type Child } from "./dom";
import { askDrop } from "./field-form";
import { savingDot } from "./marks";
import type { ContextMenu, MenuItem } from "./popover";

const MASK = "••••••••";
const TICK_MS = 1000;

const dotOf = (change: NoteChange): HTMLElement | null => savingDot(change.mark ?? "dirty");

const problemOf = (change: NoteChange | undefined): HTMLElement | null => (change?.mark === "failed" ? el("p", "hint is-error", [change.problem ?? TEXT.notSaved]) : null);

/** What the icon of a chip does when it is pressed. */
interface Lead {
  label: string;
  icon: string;
  run: (from: HTMLElement) => void;
}

interface Chip {
  name: string;
  icon: string;
  content: HTMLElement;
  tools?: Child[];
  change?: NoteChange;
  lead?: Lead | null;
}

/** A field or a file: its icon, a small name over what it has, and what is used most at the right; a dot while Proton does not have it, and why it was refused. The icon turns into the button for the rest. */
function chip({ name, icon: glyph, content, tools = [], change, lead }: Chip): HTMLElement {
  const press = lead && button("chip-lead", [icon(glyph), icon(lead.icon)], () => lead.run(press as HTMLElement));
  if (press) {
    press.title = lead.label;
    press.setAttribute("aria-label", `${lead.label}: ${name}`);
  }
  return el("section", "chip", [press || icon(glyph), el("div", "field-main", [el("h2", "field-name", [name, change ? dotOf(change) : null]), content, problemOf(change)]), tools.length > 0 && el("div", "field-tools", tools)]);
}

/** "123456" as "123 456". */
const spaced = (code: string): string => `${code.slice(0, Math.ceil(code.length / 2))} ${code.slice(Math.ceil(code.length / 2))}`;

/** The code of a TOTP field with the time it has left; it renews itself while it is on the screen. */
function totpRow(totp: Totp, copyCode: () => void): HTMLElement {
  const code = button("totp-code", "…", copyCode);
  code.title = TEXT.copy;
  const left = el("span", "totp-left");
  const row = el("div", "secret-row", [code, left]);
  let shownFor = -1;
  const tick = (): void => {
    const now = Date.now();
    left.textContent = `${secondsLeft(totp, now)} s`;
    const step = Math.floor(now / 1000 / totp.period);
    if (step === shownFor) return;
    shownFor = step;
    void totpCode(totp, now).then((text) => (code.textContent = spaced(text)));
  };
  tick();
  const timer = setInterval(() => (row.isConnected ? tick() : clearInterval(timer)), TICK_MS);
  return row;
}

/** The icon of each kind of field. */
export const FIELD_ICONS: Record<FieldKind, string> = { text: ICONS.text, hidden: ICONS.secret, totp: ICONS.totp, timestamp: ICONS.today };

/** Why a hidden value is not here: the kept copy has none, so it comes with the reading of the vault. */
export const awayWords = (): string => (store.current.offline ? TEXT.secretAway : store.current.refreshing ? TEXT.loadingNotes : TEXT.refreshFailed);

/** On a phone a text longer than this does not fit its chip. */
const SHORT_CHARS = 40;

interface FieldTools {
  /** Opens the field for writing; without it the field is only shown. */
  write?: () => void;
  menu?: ContextMenu;
  tools?: HTMLElement[];
}

/** A right click, a long press on a phone, opens the menu of a chip. */
function openOnPress(node: HTMLElement, menu: ContextMenu, items: () => MenuItem[]): void {
  node.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    menu.show(event.clientX, event.clientY, items());
  });
}

/** On a phone a tap beside the buttons of a chip does the same as one on its value. */
const onTap = (node: HTMLElement, run: () => void): void => {
  if (isPhone) node.addEventListener("click", (event) => (event.target as Element).closest("button") || run());
};

/** The security of a network is only shown. */
export function fieldCard({ field, change }: ShownField, note: Note, actions: Actions, { write, menu, tools = [] }: FieldTools): HTMLElement {
  const name = fieldLabel(field);
  const glyph = FIELD_ICONS[field.kind];
  const lead = write && field.place !== "security" ? { label: TEXT.changeField, icon: ICONS.rename, run: write } : null;
  const retry = change?.mark === "failed" ? { label: TEXT.retry, icon: ICONS.refresh, run: () => actions.retryNote(note.id) } : null;
  const more = [retry && iconButton(retry.label, retry.icon, retry.run), ...tools];
  const base = { name, icon: glyph, change, lead };
  if (field.isEmpty) {
    const isFree = write !== undefined && !isFixed(field);
    return chip({ ...base, content: write ? button("field-empty", TEXT.addValue, write) : el("div", "hint", [TEXT.emptyField]), tools: [...more, isFree && iconButton(TEXT.trash, ICONS.trash, () => askDrop(actions, note, field))] });
  }
  if (!field.value) return chip({ ...base, change: undefined, lead: null, content: el("div", "hint", [awayWords()]) });
  const totp = field.kind === "totp" ? parseTotp(field.value) : null;
  const isPlain = field.kind === "text" || field.kind === "timestamp";
  const words = field.kind === "timestamp" ? formatDay(field.value) : field.value;
  const copy = totp ? () => void totpCode(totp, Date.now()).then((now) => actions.copySecret(now)) : () => (isPlain ? actions.copy(words) : actions.copySecret(field.value));
  const secret = isPlain || totp ? null : secretValue(field.value, copy, actions);
  const content = totp ? totpRow(totp, copy) : (secret?.value ?? el("div", "field-text", [words]));
  const node = chip({ ...base, content, tools: [...more, secret?.reveal, !isPhone && iconButton(TEXT.copy, ICONS.copy, copy)].filter((tool) => tool instanceof HTMLElement) });
  const items = (): MenuItem[] => [
    ...(retry ? [retry] : []),
    ...(secret ? [{ label: secret.isShown() ? TEXT.hide : TEXT.show, icon: secret.isShown() ? ICONS.hidden : ICONS.show, run: secret.toggle }] : []),
    { label: TEXT.copy, icon: ICONS.copy, run: copy },
    ...(lead ? [{ label: lead.label, icon: lead.icon, run: lead.run }] : []),
  ];
  const isLong = isPlain && (words.length > SHORT_CHARS || words.includes("\n"));
  if (menu) openOnPress(node, menu, items);
  if (lead && isPlain && !isPhone) node.querySelector(".field-main")?.addEventListener("click", () => getSelection()?.isCollapsed !== false && lead.run());
  if (menu) onTap(node, () => (isLong ? menu.showUnder(el("div", "sheet-head", [el("p", "field-text", [words])]), items()) : copy()));
  return node;
}

/** A covered value: a click copies it, the eye shows it. */
function secretValue(secret: string, copy: () => void, actions: Actions): { value: HTMLElement; reveal: HTMLElement; toggle: () => void; isShown: () => boolean } {
  const isShown = (): boolean => value.classList.contains("shown");
  const toggle = (): void => {
    const shown = value.classList.toggle("shown");
    value.textContent = shown ? secret : MASK;
    reveal.title = shown ? TEXT.hide : TEXT.show;
    reveal.setAttribute("aria-label", reveal.title);
    reveal.replaceChildren(icon(shown ? ICONS.hidden : ICONS.show));
  };
  // (a click that ends the selecting of a shown value is not one on it)
  const value: HTMLElement = button("secret-value", MASK, () => (isShown() && !getSelection()?.isCollapsed ? undefined : copy()));
  value.title = TEXT.copy;
  value.addEventListener("copy", (event) => {
    event.preventDefault();
    actions.copySecret(String(getSelection()));
  });
  const reveal: HTMLElement = iconButton(TEXT.show, ICONS.show, toggle);
  return { value, reveal, toggle, isShown };
}

/** An attached file; one that only waits here has a dot in the place of "save as". */
export function fileCard(note: Note, file: Attachment, actions: Actions, menu: ContextMenu, open: () => void, items: () => MenuItem[]): HTMLElement {
  const change = note.waiting?.find(({ id }) => id === file.id);
  const save = (): void => void actions.saveFile(note, file);
  const node = chip({
    name: formatSize(file.size),
    icon: ICONS.file,
    content: button("file-name", file.name, open),
    tools: change ? [] : [iconButton(TEXT.saveAs, ICONS.download, save)],
    change,
    lead: items().length ? { label: TEXT.more, icon: ICONS.more, run: (from) => menu.toggleUnder(from, items()) } : null,
  });
  openOnPress(node, menu, () => [...(change ? [] : [{ label: TEXT.saveAs, icon: ICONS.download, run: save }]), ...items()]);
  onTap(node, open);
  return node;
}

/** In the place of files whose list is not here. */
export const missingFiles = (rest: ShownFiles["rest"]): HTMLElement => (rest === "loading" ? el("div", "skeleton chip-loading") : el("p", "hint", [TEXT.filesFailed]));
