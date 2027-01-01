import { formatShortDate } from "../format";
import { ICONS } from "../icons";
import type { Note } from "../pass/model";
import { findNotes, snippetOf } from "../pass/search";
import { sortNotes } from "../pass/sort";
import { notesUnder } from "../pass/tree";
import { markOf } from "../pass/waiting";
import { realId } from "../places";
import { changeSettings, settings } from "../settings";
import { canWrite, isRead, openContent, openPath, openVault, selectedNotes, type AppState } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon, iconButton, takeWordsAsTyped } from "./dom";
import { dragRow } from "./drag";
import { newItemRow, noteIcon } from "./kinds";
import { Limits, Seen } from "./limits";
import { savingDot } from "./marks";
import { play } from "./motion";
import { renameRow } from "./naming";
import type { ContextMenu, MenuItem } from "./popover";
import { previewWords } from "./preview";
import { folderChanges, isLostByTrash, noteChoices, noteItems, trashNote, type NamingList } from "./prompts";
import { withTools } from "./row-tools";
import { skeletonRows } from "./sidebar";
import { onMiddleClick } from "./tab-strip";
import { noteSortTool } from "./sorting";
import { movesWindow } from "./window-drag";

const NOTES_STEP = 60;

/** The notes of the open folder with the start of each, or all of the vault, beside the open note. */
export class NoteList {
  readonly node: HTMLElement;
  readonly seen = new Seen();
  private readonly name = el("h1", "notes-name");
  private readonly add: HTMLButtonElement;
  private readonly search = el("input", "search-input");
  private readonly list = el("div", "notes-rows");
  private readonly selection = el("div", "selection");
  private readonly limits: Limits;
  private state: AppState | null = null;
  /** Where a selection with Shift starts. */
  private selectFrom: string | null = null;
  private isAsking = false;
  /** The vault and folder the word in the search was typed for. */
  private place = "";

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
    private readonly folders: NamingList,
  ) {
    this.limits = new Limits(NOTES_STEP, redraw);
    this.add = iconButton(`${TEXT.newNote} (Ctrl+N)`, ICONS.noteAdd, () => actions.newNote());
    const more: HTMLButtonElement = iconButton(TEXT.more, ICONS.more, () => menu.toggleUnder(more, this.menuItems()));
    this.search.type = "search";
    takeWordsAsTyped(this.search);
    this.search.addEventListener("input", redraw);
    this.search.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown") this.step(event, 1);
      if (event.key !== "Escape" || !this.search.value) return;
      this.search.value = "";
      redraw();
    });
    this.list.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.state?.selected.size) actions.select([]);
      if (event.key === "Delete") this.trashSelected();
      if (event.key === "ArrowDown" || event.key === "ArrowUp") this.step(event, event.key === "ArrowDown" ? 1 : -1);
    });
    const head = el("header", "notes-head", [this.name, noteSortTool(menu, redraw), this.add, more]);
    this.node = el("section", "notes", [head, el("label", "search-field", [icon(ICONS.search), this.search]), this.list, this.selection]);
    movesWindow(this.node);
  }

  render(state: AppState): void {
    this.state = state;
    const place = `${state.vaultId}/${state.folderId}`;
    if (place !== this.place) {
      this.place = place;
      this.search.value = "";
      this.selectFrom = null;
      this.isAsking = false;
    }
    this.add.disabled = !isRead(state);
    this.add.hidden = !canWrite(state, state.vaultId);
    this.renderSelection(state);
    if (!this.seen.isNew([openContent(state), place, state.noteId, state.selected, state.error, isRead(state), settings().kinds, new Date().toDateString()])) return;
    const folder = openPath(state).at(-1);
    const name = folder?.name ?? TEXT.allNotes;
    this.name.textContent = this.name.title = name;
    this.search.placeholder = `${TEXT.searchIn} ${folder?.name ?? openVault(state)?.name ?? ""}`;
    this.search.setAttribute("aria-label", this.search.placeholder);
    const focused = document.activeElement?.closest<HTMLElement>(".note-row")?.dataset.id;
    this.list.replaceChildren(...this.rows(state));
    if (focused) this.rowOf(focused)?.querySelector("button")?.focus({ preventScroll: true });
  }

  /** Another folder is listed: from its top, unless the open note is further down. */
  arrive(): void {
    play(this.list);
    this.list.scrollTop = 0;
    this.list.querySelector(".current")?.scrollIntoView({ block: "nearest" });
  }

  focusSearch(): void {
    this.search.focus();
    this.search.select();
  }

  rename(target: string): void {
    const id = realId(target);
    const note = this.state && openContent(this.state).notes.find((n) => n.id === id);
    if (note) renameRow(this.rowOf(id), note.title, TEXT.noteTitle, (title) => this.actions.renameNote(id, title), this.redraw);
  }

  private rowOf(id: string): HTMLElement | null {
    return this.list.querySelector(`[data-id="${id}"]`);
  }

  /** What is done with the open folder and the whole vault. */
  private menuItems(): MenuItem[] {
    const { actions, menu, state } = this;
    if (!state) return [];
    const folder = openPath(state).at(-1);
    const { notePreviews } = settings();
    const showPreviews = (): void => {
      changeSettings({ notePreviews: !notePreviews });
      this.redraw();
    };
    const isWritable = canWrite(state, state.vaultId);
    const [first, ...others] = !isWritable ? [] : folder ? folderChanges(actions, folder, openContent(state), menu, () => this.folders.rename(folder.id)) : this.folders.vaultMenu(state.vaultId ?? "");
    return [
      ...(isRead(state) && isWritable ? [...newItemRow(actions, menu), { label: folder ? TEXT.newSubfolder : TEXT.newFolder, icon: ICONS.folderAdd, run: () => this.folders.newFolder(state.folderId) }] : []),
      { label: notePreviews ? TEXT.hidePreviews : TEXT.showPreviews, icon: ICONS.text, run: showPreviews },
      { label: TEXT.graph, icon: ICONS.graph, run: () => actions.openGraph() },
      { label: TEXT.importNotes, icon: ICONS.importNotes, divider: true, run: () => actions.importNotes() },
      { label: TEXT.exportNotes, icon: ICONS.exportNotes, run: () => actions.exportNotes() },
      ...(first ? [{ ...first, divider: true }, ...others] : []),
    ];
  }

  private rows(state: AppState): HTMLElement[] {
    if (state.error) return [el("p", "hint is-error", [TEXT.errorPrefix + state.error]), button("pill", TEXT.retry, () => this.actions.reload())];
    if (!isRead(state)) return skeletonRows();
    const { notes, folders } = openContent(state);
    const all = sortNotes(notesUnder(notes, folders, state.folderId), settings().noteSort);
    const query = this.search.value.trim();
    const { inTitle, inText } = findNotes(all, query);
    const shown = query ? [...inTitle, ...inText] : all;
    if (!shown.length) return [el("p", "hint", [query ? TEXT.noMatch : TEXT.noNotes])];
    return this.limits.rows(`${state.vaultId}/${state.folderId}`, shown, (note) => this.noteRow(note, state, query), shown.findIndex(({ id }) => id === state.noteId));
  }

  private noteRow(note: Note, state: AppState, query: string): HTMLElement {
    const { noteSort } = settings();
    const date = formatShortDate(noteSort.by === "created" ? note.created : note.modified);
    const head = el("span", "note-row-head", [note.kind ? icon(noteIcon(note)) : null, el("span", "row-title", [note.title || TEXT.untitled]), savingDot(markOf(note)), el("time", "row-meta", [date])]);
    const snippet = query ? snippetOf(note, query) : null;
    const words = previewWords(note);
    const place = note.folderId === state.folderId ? undefined : openContent(state).folders.find(({ id }) => id === note.folderId);
    const name = button(
      "note-row-open",
      [head, snippet ? el("span", "note-row-words", [snippet.before, el("mark", "", [snippet.hit]), snippet.after]) : words ? el("span", "note-row-words", [words]) : null, place ? el("span", "note-row-place", [icon(ICONS.folder), el("span", "", [place.name])]) : null],
      (event) => this.pick(event, note.id),
    );
    name.dataset.open = "";
    name.addEventListener("dblclick", () => this.actions.setEditing(true));
    const row = el("div", "note-row", [name]);
    const openInTab = (): void => this.actions.openNote(note.id, true);
    onMiddleClick(row, openInTab);
    row.dataset.id = note.id;
    const isSelected = state.selected.has(note.id);
    const isCurrent = note.id === state.noteId && !state.selected.size;
    row.classList.toggle("current", isCurrent);
    row.classList.toggle("selected", isSelected);
    if (isCurrent) name.setAttribute("aria-current", "true");
    if (isSelected) name.setAttribute("aria-pressed", "true");
    dragRow(row, () => ({ notes: isSelected ? selectedNotes(state).map((n) => n.id) : [note.id], name: note.title || TEXT.untitled }));
    const select = { label: TEXT.select, icon: ICONS.select, keys: "Ctrl", run: () => this.actions.select([...state.selected, note.id]) };
    const inTab: MenuItem[] = state.noteId === null || isCurrent ? [] : [{ label: TEXT.openInTab, icon: ICONS.add, run: openInTab }];
    const items = (): MenuItem[] =>
      isSelected && state.selected.size > 1 ? this.selectedItems(state) : [...inTab, ...noteItems(this.actions, note, openContent(state), this.menu, () => this.rename(note.id)).flatMap((item) => (item.divider ? [select, item] : [item]))];
    return withTools(row, this.menu, [{ label: TEXT.trash, icon: ICONS.trash, run: () => trashNote(this.actions, note) }], items);
  }

  /** Goes to the row above or below; Enter opens it. */
  private step(event: KeyboardEvent, by: number): void {
    event.preventDefault();
    const rows = [...this.list.querySelectorAll<HTMLElement>(".note-row-open")];
    rows[Math.max(0, rows.indexOf(document.activeElement as HTMLElement) + by)]?.focus();
  }

  /** Ctrl adds a note to the selection or takes it out, Shift selects up to it, a plain click opens it. */
  private pick(event: MouseEvent, id: string): void {
    const { state } = this;
    if (!state) return;
    if (!event.ctrlKey && !event.shiftKey) {
      this.selectFrom = id;
      if (state.selected.size) this.actions.select([]);
      this.actions.openNote(id);
      return;
    }
    const selected = new Set(state.selected.size || !state.noteId || !this.rowOf(state.noteId) ? state.selected : [state.noteId]);
    if (event.shiftKey) {
      const order = [...this.list.querySelectorAll<HTMLElement>(".note-row")].map((row) => row.dataset.id!);
      const from = Math.max(0, order.indexOf(this.selectFrom ?? state.noteId ?? id));
      const to = order.indexOf(id);
      for (const between of order.slice(Math.min(from, to), Math.max(from, to) + 1)) selected.add(between);
    } else if (!selected.delete(id)) selected.add(id);
    if (!event.shiftKey) this.selectFrom = id;
    this.actions.select([...selected]);
  }

  /** The selected notes and what can be done with all of them. The trash is asked here, in its place. */
  private renderSelection(state: AppState): void {
    const notes = selectedNotes(state);
    this.selection.hidden = !notes.length;
    if (!notes.length) {
      this.isAsking = false;
      return;
    }
    const ids = notes.map((note) => note.id);
    if (this.isAsking) {
      const lost = notes.filter(isLostByTrash).length;
      this.selection.replaceChildren(
        el("p", "selection-ask", [lost ? `${TEXT.trashSelectedAsk} ${TEXT.lostByTrash}: ${lost}` : TEXT.trashSelectedAsk]),
        el("div", "selection-row", [button("pill pill-danger", `${TEXT.trash} (${notes.length})`, () => this.actions.trash(ids)), button("pill", TEXT.cancel, () => this.ask(false))]),
      );
      return;
    }
    const isWritable = canWrite(state, state.vaultId);
    const move: HTMLButtonElement = iconButton(TEXT.moveTo, ICONS.move, () => this.menu.toggleUnder(move, noteChoices(this.actions, ids, openContent(state))));
    this.selection.replaceChildren(
      el("div", "selection-row", [
        el("span", "selection-count", [`${notes.length} ${TEXT.selectedCounted}`]),
        isWritable && openContent(state).folders.length > 0 && move,
        isWritable && iconButton(TEXT.trash, ICONS.trash, () => this.ask(true)),
        iconButton(TEXT.clearSelection, ICONS.close, () => this.actions.select([])),
      ]),
    );
  }

  private ask(on: boolean): void {
    this.isAsking = on;
    if (this.state) this.renderSelection(this.state);
  }

  private trashSelected(): void {
    const { state } = this;
    if (!state || !canWrite(state, state.vaultId)) return;
    if (state.selected.size) return this.ask(true);
    const id = document.activeElement?.closest<HTMLElement>(".note-row")?.dataset.id;
    const note = openContent(state).notes.find((n) => n.id === id);
    if (note) trashNote(this.actions, note);
  }

  private selectedItems(state: AppState): MenuItem[] {
    const ids = selectedNotes(state).map((note) => note.id);
    const content = openContent(state);
    const isWritable = canWrite(state, state.vaultId);
    return [
      ...(isWritable && content.folders.length ? [{ label: TEXT.moveTo, icon: ICONS.move, run: () => this.menu.again(noteChoices(this.actions, ids, content)) }] : []),
      ...(isWritable ? [{ label: `${TEXT.trash} (${ids.length})`, icon: ICONS.trash, run: () => this.ask(true) }] : []),
      { label: TEXT.clearSelection, icon: ICONS.close, run: () => this.actions.select([]), divider: true },
    ];
  }
}
