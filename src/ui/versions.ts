import { message, store } from "../app-store";
import { fieldLabel } from "../field-names";
import { formatDayOf, formatNumber, formatTime } from "../format";
import { ICONS } from "../icons";
import { countChanges, diffLines } from "../pass/diff";
import { fieldSteps, filled, isSame, newestOf, pastVersions, stepsBack, type Content } from "../pass/history";
import { isSection, type ExtraField, type History, type Note, type PastVersion } from "../pass/model";
import { fieldsOf, markOf } from "../pass/waiting";
import { isPhone } from "../phone";
import { canWrite, findNote, type AppState } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { comparison, pieceNode } from "./comparison";
import { button, el, iconButton } from "./dom";
import { Editor, SILENT } from "./editor";
import { fieldCard } from "./fields";
import { play } from "./motion";
import type { ContextMenu } from "./popover";
import { segments } from "./setting-rows";
import { skeletonRows } from "./sidebar";
import { menuTool } from "./tool";

/** One line of the list: an older version, or the note as it is, which has no revision and has a time when Proton has it like that. */
type Entry = Content & Partial<Pick<PastVersion, "revision" | "time">>;

type View = "changes" | "whole";

const nameOf = ({ revision, time }: Entry): string => (revision === undefined ? TEXT.currentVersion : `${formatDayOf(time! * 1000)}, ${formatTime(time! * 1000)}`);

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

/** The earlier versions of a note: on a computer the list stands where the notes stood, and the version where the note was. What changed in it is marked, or its whole text is shown. On a phone the time is a menu in the bar. */
export class VersionsPage {
  readonly node = el("main", isPhone ? "full versions" : "versions");
  private readonly tools = el("div", "version-tools");
  private readonly page = el("div", "version-page");
  private readonly list = el("nav", "version-list");
  /** Which version it is, and what changed in it. */
  private readonly about = el("div", "version-about");
  private readonly switch = el("div", "version-switch");
  private text: Editor | null = null;
  /** The long fields of the version that is shown. */
  private readonly long: Editor[] = [];
  private note: Note | null = null;
  private history: History | null = null;
  private entries: Entry[] = [];
  /** The revision that is shown, or undefined for the note as it is. */
  private shown: number | undefined;
  private view: View = "changes";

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
    this.shown = undefined;
    this.text = new Editor("", SILENT);
    for (const part of [this.tools, this.about, this.switch]) part.replaceChildren();
    this.list.replaceChildren(...skeletonRows());
    this.page.replaceChildren(el("div", "skeleton viewer-loading"));
    const view = el("div", "version-view", isPhone ? [this.switch, this.page] : [this.page]);
    view.tabIndex = -1;
    const back = iconButton(TEXT.back, ICONS.back, () => this.close());
    const name = el("h1", "version-name", [TEXT.versions]);
    this.node.replaceChildren(
      ...(isPhone
        ? [el("div", "panel version-panel", [el("header", "version-head", [back, name, this.tools]), this.about, view])]
        : [el("section", "version-side", [el("header", "version-top", [back, name]), this.list]), el("section", "panel version-panel", [el("header", "version-head", [this.about, this.switch, this.tools]), view])]),
    );
    this.node.hidden = false;
    this.redraw();
    play(this.node);
    view.focus();
    this.actions.versions(note.id).then(
      (history) => this.note?.id === note.id && this.start(history),
      (error) => this.note?.id === note.id && this.fail(message(error)),
    );
  }

  close(): void {
    if (!this.isOpen) return;
    this.menu.hide();
    this.note = this.history = null;
    this.entries = [];
    this.text?.view.destroy();
    for (const text of this.long.splice(0)) text.view.destroy();
    this.text = null;
    for (const part of [this.tools, this.about, this.switch, this.page, this.list, this.node]) part.replaceChildren();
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

  private fail(words: string): void {
    this.list.replaceChildren();
    this.page.replaceChildren(el("p", "hint is-error", [words]));
  }

  private start(history: History): void {
    this.history = history;
    this.fill();
    this.show(Math.min(1, this.entries.length - 1));
    play(this.page);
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
    const isOther = entry.revision !== this.shown;
    this.shown = entry.revision;
    this.drawPage(at);
    if (isOther) this.settle();
    this.drawTools(at);
    this.drawList(at);
  }

  /** Another version, or the other view of it: it fades in, at its first change. */
  private settle(): void {
    play(this.page);
    this.page.parentElement!.scrollTop = 0;
    const first = this.view === "changes" && this.page.querySelector(":is(ins, del)");
    if (first) first.scrollIntoView({ block: "center" });
  }

  private drawPage(at: number): void {
    const entry = this.entries[at]!;
    const before = this.entries[at + 1];
    const isWhole = this.view === "whole" || !before;
    const hasSameText = isWhole || before.text.trimEnd() === entry.text.trimEnd();
    if (hasSameText) this.text!.setText(entry.text);
    const title = isWhole || before.title === entry.title ? [entry.title || TEXT.untitled] : diffLines(before.title, entry.title).flatMap(({ pieces }) => pieces.map(pieceNode));
    const body = hasSameText ? this.text!.view.dom : comparison(diffLines(before.text, entry.text));
    this.page.replaceChildren(el("h2", "note-title", title), el("div", "note-body", [body]), ...this.fieldsOf(entry));
  }

  private fieldsOf({ fields, revision }: Entry): HTMLElement[] {
    const steps = revision === undefined ? [] : stepsBack(this.entries[0]!.fields, fields);
    for (const text of this.long.splice(0)) text.view.destroy();
    const cards = fields.flatMap((field, at) => {
      const step = steps.find(({ to }) => to === field);
      const again = step && canWrite(store.current, this.note!.shareId) && iconButton(TEXT.restoreField, ICONS.versions, () => this.actions.restoreField(this.note!.id, step));
      const isFirst = field.section !== undefined && fields[at - 1]?.place !== field.place;
      return [...(isFirst ? [el("h3", "field-section", [field.section!])] : []), isSection(field, this.note!) ? this.longField(field, again || null) : fieldCard({ field }, this.note!, this.actions, { tools: again ? [again] : [] })];
    });
    const sections = cards.filter((card) => card.matches(".note-part"));
    return this.note!.kind ? [el("div", "note-fields", cards)] : [...sections, el("div", "note-fields", cards.filter((card) => !sections.includes(card)))];
  }

  private longField({ name, value }: ExtraField, again: HTMLElement | null): HTMLElement {
    const text = new Editor(value, SILENT);
    this.long.push(text);
    return el("section", "note-part", [el("header", "part-head", [el("h2", "part-name", [name]), again]), text.view.dom]);
  }

  private drawTools(at: number): void {
    const entry = this.entries[at]!;
    const before = this.entries[at + 1];
    const copy = iconButton(TEXT.copyText, ICONS.copy, () => this.actions.copy(entry.text));
    const restore = button("pill pill-strong", TEXT.restore, () => {
      const { title, text } = entry;
      this.actions.restore(this.note!.id, { title, text }, stepsBack(this.entries[0]!.fields, entry.fields));
      this.close();
    });
    restore.hidden = at === 0 || !canWrite(store.current, this.note!.shareId);
    const choose = (view: View): void => {
      this.view = view;
      this.drawPage(at);
      this.settle();
    };
    const views: readonly [View, string][] = [["changes", TEXT.versionChanges], ["whole", TEXT.versionWhole]];
    this.switch.replaceChildren(...(before ? [segments(views, this.view, choose)] : []));
    if (!isPhone) {
      this.about.replaceChildren(el("h2", "version-title", [nameOf(entry)]), el("p", "version-what", [changesOf(entry, before)]));
      this.tools.replaceChildren(copy, restore);
      return;
    }
    const newer = iconButton(TEXT.newerVersion, ICONS.chevronUp, () => this.step(-1));
    const older = iconButton(TEXT.olderVersion, ICONS.chevronDown, () => this.step(1));
    newer.disabled = at === 0;
    older.disabled = !before;
    const choices = menuTool(this.menu, TEXT.versions, "", () => this.entries.map((one, index) => ({ label: nameOf(one), hint: changesOf(one, this.entries[index + 1]), checked: index === at, run: () => this.show(index) })), nameOf(entry));
    this.about.replaceChildren(el("span", "", [changesOf(entry, before) || this.missing()]), copy, newer, older);
    this.tools.replaceChildren(choices, restore);
  }

  /** What is said when there is less in the list than one looks for. */
  private missing(): string {
    const { unopened } = this.history!;
    return unopened ? `${TEXT.versionsUnopened} ${unopened}` : this.entries.length < 2 ? TEXT.noVersions : "";
  }

  private drawList(at: number): void {
    if (isPhone) return;
    let day = "";
    const rows = this.entries.flatMap((entry, index) => {
      const before = this.entries[index + 1];
      const ms = entry.time === undefined ? null : entry.time * 1000;
      const here = ms === null ? TEXT.sinceToday : formatDayOf(ms);
      const head = here === day ? [] : [el("h2", "group-name", [here])];
      day = here;
      const time = ms === null ? "" : formatTime(ms);
      const { added, gone } = before ? countChanges(diffLines(before.text, entry.text)) : { added: 0, gone: 0 };
      const isNow = entry.revision === undefined;
      const row = button("version-row", [
        el("span", "version-when", [isNow ? TEXT.currentVersion : time]),
        el("span", "version-count", [[added && `+${formatNumber(added)}`, gone && `−${formatNumber(gone)}`].filter(Boolean).join(" ")]),
        el("span", "version-what", [[isNow && time, changesOf(entry, before)].filter(Boolean).join(" · ")]),
      ], () => this.show(index));
      if (index === at) row.setAttribute("aria-current", "true");
      return [...head, row];
    });
    const hadFocus = this.list.contains(document.activeElement);
    const missing = this.missing();
    this.list.replaceChildren(...rows, ...(missing ? [el("p", "hint", [missing])] : []));
    const current = this.list.querySelector<HTMLElement>("[aria-current]");
    if (hadFocus) current?.focus({ preventScroll: true });
    current?.scrollIntoView?.({ block: "nearest" });
  }
}
