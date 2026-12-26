import { message } from "../app-store";
import { fieldLabel } from "../field-names";
import { formatAge, formatWhen } from "../format";
import { ICONS } from "../icons";
import { fieldSteps, filled, isSame, newestOf, pastVersions, stepsBack, type Content } from "../pass/history";
import type { History, Note, PastVersion } from "../pass/model";
import { fieldsOf, markOf } from "../pass/waiting";
import { isPhone } from "../phone";
import { findNote, type AppState } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, iconButton } from "./dom";
import { Editor, SILENT } from "./editor";
import { fieldCard } from "./fields";
import { play } from "./motion";
import type { ContextMenu } from "./popover";
import { menuTool } from "./tool";

/** One line of the list: an older version, or the note as it is, which has no revision and has a time when Proton has it like that. */
type Entry = Content & Partial<Pick<PastVersion, "revision" | "time">>;

const timeOf = ({ time }: Entry): string => (time === undefined ? "" : formatWhen(time * 1000));
const nameOf = (entry: Entry): string => (entry.revision === undefined ? TEXT.currentVersion : timeOf(entry));

/** What is different in a version from the one before it. */
function changesOf(version: Entry, before: Entry | undefined): string {
  if (!before) return version.revision === 1 ? TEXT.versionFirst : "";
  const steps = fieldSteps(before.fields, version.fields);
  const named = (words: string, fields: string[]): string => (fields.length ? `${words} ${fields.join(", ")}` : "");
  return [
    version.title !== before.title && TEXT.noteTitle,
    version.text.trimEnd() !== before.text.trimEnd() && TEXT.versionText,
    named(TEXT.fieldNew, steps.flatMap(({ from, to }) => (!from && to ? [fieldLabel(to)] : []))),
    named(TEXT.fieldDeleted, steps.flatMap(({ from, to }) => (from && !to ? [fieldLabel(from)] : []))),
    named(TEXT.fieldEdited, steps.flatMap(({ from, to }) => (from && to ? [fieldLabel(to)] : []))),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The earlier versions of a note, a page of its own: the version at the left, and the list with what changed when at the right. */
export class VersionsPage {
  readonly node = el("main", "full versions");
  private readonly tools = el("div", "version-tools");
  private readonly page = el("div", "version-page");
  private readonly list = el("nav", "version-list");
  /** On a phone: what changed in the version that is shown, and the way to the ones beside it. */
  private readonly change = el("div", "hint version-change");
  private text: Editor | null = null;
  private note: Note | null = null;
  private history: History | null = null;
  private entries: Entry[] = [];
  /** The revision that is shown, or undefined for the note as it is. */
  private shown: number | undefined;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
  ) {
    this.node.hidden = true;
    this.list.setAttribute("aria-label", TEXT.versions);
  }

  get isOpen(): boolean {
    return this.note !== null;
  }

  open(note: Note): void {
    if (this.isOpen) return;
    this.note = note;
    this.text = new Editor("", SILENT);
    const head = el("header", "version-head", [iconButton(TEXT.back, ICONS.back, () => this.close()), el("h1", "version-name", [TEXT.versions]), this.tools]);
    this.tools.replaceChildren();
    this.list.replaceChildren();
    this.page.replaceChildren(el("div", "skeleton viewer-loading"));
    const view = el("div", "version-view", [this.page]);
    view.tabIndex = -1;
    this.node.replaceChildren(el("div", "panel version-panel", [head, ...(isPhone ? [this.change] : []), view]), ...(isPhone ? [] : [this.list]));
    this.change.replaceChildren();
    this.node.hidden = false;
    this.redraw();
    play(view, "is-forward");
    view.focus();
    this.actions.versions(note.id).then(
      (history) => this.note?.id === note.id && this.start(history),
      (error) => this.note?.id === note.id && this.say(message(error), true),
    );
  }

  close(): void {
    if (!this.isOpen) return;
    this.menu.hide();
    this.note = this.history = null;
    this.entries = [];
    this.text?.view.destroy();
    this.text = null;
    for (const part of [this.tools, this.page, this.list, this.node]) part.replaceChildren();
    this.node.hidden = true;
    this.redraw();
  }

  /** Follows the note: what is restored here, or comes from another device, changes what "now" is. */
  render(state: AppState): void {
    if (!this.note) return;
    const note = findNote(state, this.note.id);
    if (!note || state.phase !== "ready") return this.close();
    const isSame = note.title === this.note.title && note.text === this.note.text && note.fields === this.note.fields && note.waiting === this.note.waiting;
    this.note = note;
    if (isSame || !this.history) return;
    this.fill();
    if (!markOf(note)) this.readAgain(note.id);
  }

  /** The version that was just saved belongs in the list too; without a connection the list stays as it is. */
  private readAgain(id: string): void {
    this.actions.versions(id).then(
      (history) => {
        if (this.note?.id !== id) return;
        this.history = history;
        this.fill();
      },
      () => undefined,
    );
  }

  onKey(event: KeyboardEvent): void {
    const isBack = event.key === "Escape" || (event.altKey && !event.ctrlKey && event.key === "ArrowLeft");
    const step = event.ctrlKey || event.altKey || event.shiftKey ? 0 : event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if ((!isBack && !step) || this.menu.isOpen) return;
    event.preventDefault();
    if (isBack) this.close();
    else this.step(step);
  }

  private say(words: string, isError = false): void {
    this.page.replaceChildren(el("p", `hint${isError ? " is-error" : ""}`, [words]));
  }

  private start(history: History): void {
    this.history = history;
    this.fill();
    if (this.entries.length > 1) this.show(1);
    else if (history.unopened) this.say(`${TEXT.versionsUnopened} ${history.unopened}`);
    else this.say(TEXT.noVersions);
  }

  /** Works out the list again, and keeps the version that is shown. */
  private fill(): void {
    const { title, text } = this.note!;
    const now: Entry = { title, text, fields: filled(fieldsOf(this.note!), this.history!) };
    const newest = newestOf(this.history!);
    if (newest && isSame(newest, now)) now.time = newest.time;
    this.entries = [now, ...pastVersions(this.history!, now)];
    if (this.tools.firstChild) this.show(Math.max(0, this.entries.findIndex(({ revision }) => revision === this.shown)));
  }

  private get at(): number {
    return this.entries.findIndex(({ revision }) => revision === this.shown);
  }

  private step(by: number): void {
    const next = this.at + by;
    if (!this.tools.firstChild || !this.entries[next]) return;
    this.show(next);
    this.list.querySelector<HTMLElement>("[aria-current]")?.focus({ preventScroll: true });
  }

  private show(at: number): void {
    const entry = this.entries[at]!;
    const isOther = entry.revision !== this.shown || !this.page.contains(this.text!.view.dom);
    this.shown = entry.revision;
    this.text!.setText(entry.text);
    this.page.replaceChildren(el("h2", "note-title", [entry.title || TEXT.untitled]), el("div", "note-body", [this.text!.view.dom]), this.fieldsOf(entry));
    if (isOther) this.page.parentElement!.scrollTop = 0;
    this.drawTools(at);
    this.drawList(at);
  }

  private fieldsOf({ fields, revision }: Entry): HTMLElement {
    const steps = revision === undefined ? [] : stepsBack(this.entries[0]!.fields, fields);
    const cards = fields.flatMap((field, at) => {
      const step = steps.find(({ to }) => to === field);
      const again = step && iconButton(TEXT.restoreField, ICONS.versions, () => this.actions.restoreField(this.note!.id, step));
      const isFirst = field.section !== undefined && fields[at - 1]?.place !== field.place;
      return [...(isFirst ? [el("h3", "field-section", [field.section!])] : []), fieldCard({ field }, this.note!, this.actions, { tools: again ? [again] : [] })];
    });
    return el("div", "note-fields", cards);
  }

  private drawTools(at: number): void {
    const entry = this.entries[at]!;
    const newer = iconButton(TEXT.newerVersion, ICONS.chevronUp, () => this.step(-1));
    const older = iconButton(TEXT.olderVersion, ICONS.chevronDown, () => this.step(1));
    const copy = iconButton(TEXT.copyText, ICONS.copy, () => this.actions.copy(entry.text));
    newer.disabled = at === 0;
    older.disabled = at === this.entries.length - 1;
    const restore = button("pill pill-strong", TEXT.restore, () => {
      const { title, text } = entry;
      this.actions.restore(this.note!.id, { title, text }, stepsBack(this.entries[0]!.fields, entry.fields));
      this.close();
    });
    restore.disabled = at === 0;
    const choices = menuTool(this.menu, TEXT.versions, "", () => this.entries.map((one, index) => ({ label: nameOf(one), hint: changesOf(one, this.entries[index + 1]), checked: index === at, run: () => this.show(index) })), nameOf(entry));
    if (isPhone) this.change.replaceChildren(el("span", "", [changesOf(entry, this.entries[at + 1])]), copy, newer, older);
    this.tools.replaceChildren(...(isPhone ? [choices] : [newer, older, copy]), restore);
  }

  private drawList(at: number): void {
    const { unopened } = this.history!;
    const ageOf = ({ revision, time }: Entry): string => (revision === undefined || time === undefined ? "" : formatAge(new Date(time * 1000).toISOString()));
    const rows = this.entries.flatMap((entry, index) => {
      const age = ageOf(entry);
      const changes = changesOf(entry, this.entries[index + 1]);
      const row = button("version-row", [el("span", "version-when", [nameOf(entry), entry.revision === undefined ? el("span", "version-what", [timeOf(entry)]) : null]), changes ? el("span", "version-what", [changes]) : null], () => this.show(index));
      if (index === at) row.setAttribute("aria-current", "true");
      return [...(age && age !== ageOf(this.entries[index - 1] ?? this.entries[0]!) ? [el("h2", "group-name", [age])] : []), row];
    });
    const hadFocus = this.list.contains(document.activeElement);
    this.list.replaceChildren(...rows, ...(unopened ? [el("p", "hint", [`${TEXT.versionsUnopened} ${unopened}`])] : []));
    const current = this.list.querySelector<HTMLElement>("[aria-current]");
    if (hadFocus) current?.focus({ preventScroll: true });
    current?.scrollIntoView?.({ block: "nearest" });
  }
}
