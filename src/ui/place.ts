import { counted, formatAge, formatDate, formatShortDate } from "../format";
import { ICONS } from "../icons";
import { plainText } from "../pass/markdown";
import type { Folder, Note } from "../pass/model";
import { sortFolders, sortNotes } from "../pass/sort";
import { childFolders, countNotes, notesIn } from "../pass/tree";
import { isPhone } from "../phone";
import { realId } from "../places";
import { changeSettings, settings } from "../settings";
import { isRead, openContent, openPath, openVault, type AppState } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, emptyPlace, icon, iconButton, rowGroup } from "./dom";
import { dragRow, takeDragged } from "./drag";
import { FIELD_ICONS } from "./fields";
import { Limits, Seen } from "./limits";
import { savingDot } from "./marks";
import { nameField, renameRow, startNaming } from "./naming";
import type { ContextMenu, MenuItem } from "./popover";
import { dropInto, folderItems, noteItems, trashNote, type NamingList } from "./prompts";
import { withTools } from "./row-tools";
import { noteSortItem, noteSortTool } from "./sorting";

const SKELETON_ROWS = 4;
const PREVIEW_CHARS = 200;
const NOTES_STEP = 60;

export const skeletonRows = (): HTMLElement[] => Array.from({ length: SKELETON_ROWS }, () => el("div", "skeleton skel-row"));

/** The date a row of a phone shows: the one the list is in order of. */
const shownDate = (note: Note): string => (settings().noteSort.by === "created" ? note.created : note.modified);

/** What a note has besides its text, each kind of field once. */
const fieldSigns = ({ fields }: Note): HTMLElement[] => [...new Set(fields.map(({ kind }) => kind))].map((kind) => sign(FIELD_ICONS[kind], TEXT.fields));

/** A small icon that tells what else a note has. */
function sign(markup: string, label: string): HTMLElement {
  const node = icon(markup);
  node.setAttribute("role", "img");
  node.setAttribute("aria-label", label);
  return node;
}

const preview = (note: Note): string => plainText(note.text.slice(0, PREVIEW_CHARS)).trim().replace(/\s+/g, " ");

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

/** What is in the open vault or folder. On a phone the bar above it has its name and tools. */
export class PlaceView implements NamingList {
  readonly node = el("div", "place");
  private readonly list = el("div", "place-list");
  private readonly limits: Limits;
  readonly seen = new Seen();
  private readonly sort: HTMLElement;
  private readonly more: HTMLElement;
  private state: AppState | null = null;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
  ) {
    this.limits = new Limits(NOTES_STEP, redraw);
    this.sort = noteSortTool(menu, redraw);
    const more = iconButton(TEXT.more, ICONS.more, () => menu.toggleUnder(more, this.vaultTools(), "end"));
    this.more = more;
  }

  /** What the bar above the list offers on a phone. */
  menuItems(): MenuItem[] {
    const folderId = this.state?.folderId ?? null;
    const { previews } = settings();
    const showPreviews = (): void => {
      changeSettings({ previews: !previews });
      this.redraw();
    };
    return [
      { label: folderId ? TEXT.newSubfolder : TEXT.newFolder, icon: ICONS.folderAdd, run: () => this.newFolder(folderId) },
      noteSortItem(this.menu, this.redraw),
      { label: previews ? TEXT.hidePreviews : TEXT.showPreviews, icon: ICONS.text, run: showPreviews },
      ...this.vaultTools(),
    ];
  }

  /** What is done with the whole vault. A phone has no folder to take notes from. */
  private vaultTools(): MenuItem[] {
    const { actions } = this;
    return [
      { label: TEXT.graph, icon: ICONS.graph, run: () => actions.openGraph() },
      ...(isPhone
        ? []
        : [
            { label: TEXT.importNotes, icon: ICONS.importNotes, divider: true, run: () => actions.importNotes() },
            { label: TEXT.exportNotes, icon: ICONS.exportNotes, run: () => actions.exportNotes() },
          ]),
    ];
  }

  render(state: AppState): void {
    this.state = state;
    if (!this.seen.isNew([openContent(state), state.vaultId, state.folderId, state.selected, state.changing, state.error, state.vaults, isRead(state), new Date().toDateString()])) return;
    const title = !isPhone && el("h1", "place-title", [openPath(state).at(-1)?.name ?? openVault(state)?.name ?? ""]);
    if (state.error) {
      this.node.replaceChildren(...(title ? [title] : []), el("p", "hint is-error", [TEXT.errorPrefix + state.error]), button("pill", TEXT.retry, () => this.actions.reload()));
      return;
    }
    if (!isRead(state)) {
      this.node.replaceChildren(el("div", "page-head", [el("div", "page-name", [title, el("p", "page-count", [TEXT.loadingNotes])])]), ...skeletonRows());
      return;
    }
    const { notes, folders } = openContent(state);
    const { noteSort } = settings();
    const here = sortNotes(notesIn(notes, folders, state.folderId), noteSort);
    const inside = sortFolders(childFolders(folders, state.folderId), noteSort);
    const count = [inside.length ? counted(inside.length, TEXT.oneFolder, TEXT.foldersCounted) : "", here.length || !inside.length ? counted(here.length, TEXT.oneNote, TEXT.notesCounted) : ""].filter(Boolean).join(", ");
    const folderRows = this.limits.rows(`${state.vaultId}/${state.folderId}/folders`, inside, (folder) => this.folderRow(folder));
    const noteRows = this.limits.rows(`${state.vaultId}/${state.folderId}`, here, (note) => this.noteRow(note));
    if (isPhone) {
      const byAge = noteSort.by === "title" ? [rowGroup(null, noteRows)] : groupByAge(here, noteRows, shownDate);
      const groups = [...(folderRows.length ? [rowGroup(null, folderRows)] : []), ...(noteRows.length ? byAge : [])];
      this.list.replaceChildren(...(groups.length ? groups : [emptyPlace(ICONS.note, TEXT.noNotes)]));
      this.node.replaceChildren(this.list);
      return;
    }
    const rows = [...folderRows, ...noteRows];
    this.list.replaceChildren(...(rows.length ? rows : [el("p", "hint", [TEXT.noNotes])]));
    this.node.replaceChildren(
      el("div", "page-head", [el("div", "page-name", [title, el("p", "page-count", [count])]), this.sort, this.more]),
      el("div", "place-actions", [
        button("pill", [icon(ICONS.noteAdd), TEXT.newNote], () => this.actions.newNote()),
        button("pill", [icon(ICONS.folderAdd), state.folderId ? TEXT.newSubfolder : TEXT.newFolder], () => this.newFolder(state.folderId)),
      ]),
      this.list,
    );
  }

  rename(target: string): void {
    const id = realId(target);
    const content = this.state && openContent(this.state);
    const folder = content?.folders.find((f) => f.id === id);
    const note = content?.notes.find((n) => n.id === id);
    const row = this.list.querySelector(`[data-id="${id}"]`);
    if (folder) renameRow(row, folder.name, TEXT.folderName, (name) => this.actions.renameFolder(id, name), this.redraw);
    else if (note) renameRow(row, note.title, TEXT.noteTitle, (title) => this.actions.renameNote(id, title), this.redraw);
  }

  newFolder(target: string | null): void {
    if (!this.state || !isRead(this.state)) return;
    const parentId = realId(target);
    const input = nameField("", TEXT.folderName, (name) => {
      added.remove();
      if (name) this.actions.createFolder(parentId, name);
      this.redraw();
    });
    const row = el("div", "place-row", [el("div", "place-open", [icon(ICONS.folder), input])]);
    const added = isPhone ? rowGroup(null, [row]) : row;
    this.list.prepend(added);
    startNaming(input);
  }

  private folderRow(folder: Folder): HTMLElement {
    const { notes, folders } = openContent(this.state!);
    const open = button("place-open", [icon(ICONS.folder), el("span", "row-title", [folder.name]), savingDot(this.state!.changing.has(folder.id) ? "pending" : folder.local), el("span", "row-meta", [String(countNotes(notes, folders, folder.id))])], () => this.actions.openFolder(folder.id));
    open.disabled = isPhone && this.state!.selected.size > 0;
    open.dataset.open = "";
    const row = el("div", "place-row", [open]);
    row.dataset.id = folder.id;
    takeDragged(row, dropInto(this.actions, openContent(this.state!), folder.id));
    dragRow(row, () => ({ folder: folder.id, name: folder.name }));
    const quick = [{ label: TEXT.rename, icon: ICONS.rename, run: () => this.rename(folder.id) }];
    return withTools(row, this.menu, quick, () => folderItems(this.actions, folder, openContent(this.state!), this.menu, this));
  }

  private noteRow(note: Note): HTMLElement {
    const { selected } = this.state!;
    const isSelecting = isPhone && selected.size > 0;
    const lead = !isSelecting ? ICONS.note : selected.has(note.id) ? ICONS.select : ICONS.circle;
    const parts = [icon(lead), el("span", "row-title", [note.title || TEXT.untitled]), savingDot(note.moving ? "pending" : note.local)];
    const words = settings().previews && (!isPhone || preview(note)) ? el("span", "row-preview", [preview(note)]) : null;
    const meta = isPhone ? [...fieldSigns(note), note.hasFiles && sign(ICONS.file, TEXT.attachments), formatShortDate(shownDate(note))] : [formatDate(note.modified)];
    const open = button("place-open", [...parts, words, el("span", "row-meta", meta)], () => (isSelecting ? this.select(note.id) : this.actions.openNote(note.id)));
    if (isSelecting) open.setAttribute("aria-pressed", String(selected.has(note.id)));
    open.dataset.open = "";
    const row = el("div", "place-row", [open]);
    row.dataset.id = note.id;
    dragRow(row, () => ({ notes: [note.id], name: note.title || TEXT.untitled }));
    const quick = [
      { label: TEXT.rename, icon: ICONS.rename, run: () => this.rename(note.id) },
      { label: TEXT.trash, icon: ICONS.trash, run: () => trashNote(this.actions, note) },
    ];
    const items = (): MenuItem[] => noteItems(this.actions, note, openContent(this.state!), this.menu, () => this.rename(note.id));
    const select = { label: TEXT.select, icon: ICONS.select, run: () => this.select(note.id) };
    return withTools(row, this.menu, quick, () => (isPhone ? [select, ...items()] : items()));
  }

  /** Takes a note into the selection, or out of it. */
  private select(id: string): void {
    const selected = new Set(this.state!.selected);
    if (!selected.delete(id)) selected.add(id);
    this.actions.select([...selected]);
  }
}
