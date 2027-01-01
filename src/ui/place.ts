import { formatAge, formatShortDate } from "../format";
import { ICONS } from "../icons";
import type { Folder, Note } from "../pass/model";
import { sortFolders, sortNotes } from "../pass/sort";
import { childFolders, countNotes, notesIn } from "../pass/tree";
import { fieldsOf, markOf, waitingFiles } from "../pass/waiting";
import { realId } from "../places";
import { changeSettings, settings } from "../settings";
import { canWrite, isRead, openContent, openPath, openVault, type AppState } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, emptyPlace, icon, rowGroup, vaultTile } from "./dom";
import { FIELD_ICONS } from "./fields";
import { newItemRow, noteIcon } from "./kinds";
import { Limits, Seen } from "./limits";
import { savingDot } from "./marks";
import { nameField, renameRow, startNaming } from "./naming";
import type { ContextMenu, MenuItem } from "./popover";
import { previewWords } from "./preview";
import { folderChanges, folderItems, noteItems, vaultItems, type NamingList } from "./prompts";
import { withTools } from "./row-tools";
import { skeletonRows } from "./sidebar";
import { noteSortItem } from "./sorting";

const NOTES_STEP = 60;

/** The date a row shows: the one the list is in order of. */
const shownDate = (note: Note): string => (settings().noteSort.by === "created" ? note.created : note.modified);

/** What a note has besides its text, each kind of field once. */
const fieldSigns = (note: Note): HTMLElement[] => [...new Set(fieldsOf(note).filter(({ isEmpty }) => !isEmpty).map(({ kind }) => kind))].map((kind) => sign(FIELD_ICONS[kind], TEXT.fields));

/** A small icon that tells what else a note has. */
function sign(markup: string, label: string): HTMLElement {
  const node = icon(markup);
  node.setAttribute("role", "img");
  node.setAttribute("aria-label", label);
  return node;
}

/** The rows of the notes in order, those of the same time together under its name; what comes after the last note goes with it. */
function groupByAge(notes: readonly Note[], rows: readonly HTMLElement[], dateOf: (note: Note) => string): HTMLElement[] {
  const groups: { name: string; rows: HTMLElement[] }[] = [];
  rows.forEach((row, at) => {
    const name = notes[at] && at < rows.length ? formatAge(dateOf(notes[at])) : "";
    const last = groups.at(-1);
    if (last && (last.name === name || !row.dataset.id)) last.rows.push(row);
    else groups.push({ name, rows: [row] });
  });
  return groups.map(({ name, rows: inside }) => rowGroup(name || null, inside));
}

/** On a phone: what is in the open vault or folder. The bar above it has its name and tools. */
export class PlaceView implements NamingList {
  readonly node = el("div", "place");
  private readonly list = el("div", "place-list");
  private readonly limits: Limits;
  readonly seen = new Seen();
  private state: AppState | null = null;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
  ) {
    this.limits = new Limits(NOTES_STEP, redraw);
  }

  /** What the bar above the list offers. A phone has no folder to take notes from. */
  menuItems(): MenuItem[] {
    const folderId = this.state?.folderId ?? null;
    const { notePreviews } = settings();
    const showPreviews = (): void => {
      changeSettings({ notePreviews: !notePreviews });
      this.redraw();
    };
    const isWritable = this.state !== null && canWrite(this.state, this.state.vaultId);
    return [
      ...(isWritable ? [...newItemRow(this.actions, this.menu), { label: folderId ? TEXT.newSubfolder : TEXT.newFolder, icon: ICONS.folderAdd, run: () => this.newFolder(folderId) }] : []),
      noteSortItem(this.menu, this.redraw),
      { label: notePreviews ? TEXT.hidePreviews : TEXT.showPreviews, icon: ICONS.text, run: showPreviews },
      { label: TEXT.graph, icon: ICONS.graph, run: () => this.actions.openGraph() },
      ...(isWritable ? this.folderTools() : []),
    ];
  }

  /** What changes the open folder, or the vault at its top. */
  private folderTools(): MenuItem[] {
    const { state } = this;
    if (!state) return [];
    const folder = openPath(state).at(-1);
    const [first, ...others] = folder ? folderChanges(this.actions, folder, openContent(state), this.menu, () => this.rename(folder.id)) : this.vaultMenu();
    return first ? [{ ...first, divider: true }, ...others] : [];
  }

  vaultMenu(): MenuItem[] {
    const vault = this.state && openVault(this.state);
    if (!vault) return [];
    const save = (name: string): void => this.actions.changeVault(vault.shareId, { name });
    return vaultItems(this.actions, vault, openContent(this.state!).notes.length, this.menu, () => this.renameOpen(vault.name, TEXT.vaultName, vaultTile(vault), save));
  }

  render(state: AppState): void {
    this.state = state;
    if (!this.seen.isNew([openContent(state), state.vaultId, state.folderId, state.selected, state.changing, state.error, state.vaults, isRead(state), settings().kinds, new Date().toDateString()])) return;
    if (state.error) {
      this.node.replaceChildren(el("p", "hint is-error", [TEXT.errorPrefix + state.error]), button("pill", TEXT.retry, () => this.actions.reload()));
      return;
    }
    if (!isRead(state)) {
      this.node.replaceChildren(el("div", "page-head", [el("p", "page-count", [TEXT.loadingNotes])]), ...skeletonRows());
      return;
    }
    const { notes, folders } = openContent(state);
    const { noteSort } = settings();
    const here = sortNotes(notesIn(notes, folders, state.folderId), noteSort);
    const inside = sortFolders(childFolders(folders, state.folderId), noteSort);
    const folderRows = this.limits.rows(`${state.vaultId}/${state.folderId}/folders`, inside, (folder) => this.folderRow(folder));
    const noteRows = this.limits.rows(`${state.vaultId}/${state.folderId}`, here, (note) => this.noteRow(note));
    const byAge = noteSort.by === "title" ? [rowGroup(null, noteRows)] : groupByAge(here, noteRows, shownDate);
    const groups = [...(folderRows.length ? [rowGroup(null, folderRows)] : []), ...(noteRows.length ? byAge : [])];
    this.list.replaceChildren(...(groups.length ? groups : [emptyPlace(ICONS.note, TEXT.noNotes)]));
    this.node.replaceChildren(this.list);
  }

  rename(target: string): void {
    const id = realId(target);
    const content = this.state && openContent(this.state);
    const folder = content?.folders.find((f) => f.id === id);
    const note = content?.notes.find((n) => n.id === id);
    if (folder && id === this.state?.folderId) return this.renameOpen(folder.name, TEXT.folderName, icon(ICONS.folder), (name) => this.actions.renameFolder(id, name));
    const row = this.list.querySelector(`[data-id="${id}"]`);
    if (folder) renameRow(row, folder.name, TEXT.folderName, (name) => this.actions.renameFolder(id, name), this.redraw);
    else if (note) renameRow(row, note.title, TEXT.noteTitle, (title) => this.actions.renameNote(id, title), this.redraw);
  }

  /** Names the open place in a row over the list: the bar has its name. */
  private renameOpen(before: string, label: string, lead: HTMLElement, save: (name: string) => void): void {
    const input = nameField(before, label, (name) => {
      row.remove();
      if (name) save(name);
      this.redraw();
    });
    const row = this.nameRow(input, lead);
    this.list.prepend(row);
    startNaming(input);
  }

  private nameRow(input: HTMLElement, lead: HTMLElement = icon(ICONS.folder)): HTMLElement {
    return rowGroup(null, [el("div", "place-row", [el("div", "place-open", [lead, input])])]);
  }

  newFolder(target: string | null): void {
    if (!this.state || !isRead(this.state)) return;
    const parentId = realId(target);
    const input = nameField("", TEXT.folderName, (name) => {
      added.remove();
      if (name) this.actions.createFolder(parentId, name);
      this.redraw();
    });
    const added = this.nameRow(input);
    this.list.prepend(added);
    startNaming(input);
  }

  private folderRow(folder: Folder): HTMLElement {
    const { notes, folders } = openContent(this.state!);
    const open = button("place-open", [icon(ICONS.folder), el("span", "row-title", [folder.name]), savingDot(this.state!.changing.has(folder.id) ? "pending" : folder.local), el("span", "row-meta", [String(countNotes(notes, folders, folder.id))])], () => this.actions.openFolder(folder.id));
    open.disabled = this.state!.selected.size > 0;
    open.dataset.open = "";
    const row = el("div", "place-row", [open]);
    row.dataset.id = folder.id;
    return withTools(row, this.menu, [], () => folderItems(this.actions, folder, openContent(this.state!), this.menu, this));
  }

  private noteRow(note: Note): HTMLElement {
    const { selected } = this.state!;
    const isSelecting = selected.size > 0;
    const lead = !isSelecting ? noteIcon(note) : selected.has(note.id) ? ICONS.select : ICONS.circle;
    const parts = [icon(lead), el("span", "row-title", [note.title || TEXT.untitled]), savingDot(markOf(note))];
    const words = previewWords(note);
    const meta = [...fieldSigns(note), (note.hasFiles || waitingFiles(note).length > 0) && sign(ICONS.file, TEXT.attachments), formatShortDate(shownDate(note))];
    const open = button("place-open", [...parts, words ? el("span", "row-preview", [words]) : null, el("span", "row-meta", meta)], () => (isSelecting ? this.select(note.id) : this.actions.openNote(note.id)));
    if (isSelecting) open.setAttribute("aria-pressed", String(selected.has(note.id)));
    open.dataset.open = "";
    const row = el("div", "place-row", [open]);
    row.dataset.id = note.id;
    const select = { label: TEXT.select, icon: ICONS.select, run: () => this.select(note.id) };
    return withTools(row, this.menu, [], () => [select, ...noteItems(this.actions, note, openContent(this.state!), this.menu, () => this.rename(note.id))]);
  }

  /** Takes a note into the selection, or out of it. */
  private select(id: string): void {
    const selected = new Set(this.state!.selected);
    if (!selected.delete(id)) selected.add(id);
    this.actions.select([...selected]);
  }
}
