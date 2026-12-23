import { formatDate, formatShortDate } from "../format";
import { ICONS } from "../icons";
import { plainText } from "../pass/markdown";
import type { Folder, Note } from "../pass/model";
import { sortFolders, sortNotes } from "../pass/sort";
import { childFolders, countNotes, notesIn } from "../pass/tree";
import { isPhone } from "../phone";
import { realId } from "../places";
import { settings } from "../settings";
import { isRead, openContent, openPath, openVault, type AppState } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { button, el, icon } from "./dom";
import { dragRow, takeDragged } from "./drag";
import { Limits } from "./limits";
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

const preview = (note: Note): string => plainText(note.text.slice(0, PREVIEW_CHARS)).trim().replace(/\s+/g, " ");

/** What is in the open vault or folder. On a phone the bar above it has its name and tools. */
export class PlaceView implements NamingList {
  readonly node = el("div", "place");
  private readonly list = el("div", "place-list");
  private readonly limits: Limits;
  private readonly sort: HTMLElement;
  private state: AppState | null = null;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
  ) {
    this.limits = new Limits(NOTES_STEP, redraw);
    this.sort = noteSortTool(menu, redraw);
  }

  /** What the bar above the list offers on a phone. */
  menuItems(): MenuItem[] {
    const folderId = this.state?.folderId ?? null;
    return [{ label: folderId ? TEXT.newSubfolder : TEXT.newFolder, icon: ICONS.folderAdd, run: () => this.newFolder(folderId) }, noteSortItem(this.menu, this.redraw)];
  }

  render(state: AppState): void {
    this.state = state;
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
    const count = [inside.length ? `${inside.length} ${inside.length === 1 ? TEXT.oneFolder : TEXT.foldersCounted}` : "", here.length || !inside.length ? `${here.length} ${here.length === 1 ? TEXT.oneNote : TEXT.notesCounted}` : ""].filter(Boolean).join(", ");
    const rows = [...inside.map((folder) => this.folderRow(folder)), ...this.limits.rows(`${state.vaultId}/${state.folderId}`, here, (note) => this.noteRow(note))];
    this.list.replaceChildren(...(rows.length ? rows : [el("p", "hint", [TEXT.noNotes])]));
    if (isPhone) {
      this.node.replaceChildren(this.list);
      return;
    }
    this.node.replaceChildren(
      el("div", "page-head", [el("div", "page-name", [title, el("p", "page-count", [count])]), this.sort]),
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
    else if (note) renameRow(row, note.title, TEXT.noteTitle, (title) => this.actions.changeNote(id, { title }), this.redraw);
  }

  newFolder(target: string | null): void {
    if (!this.state || !isRead(this.state)) return;
    const parentId = realId(target);
    const input = nameField("", TEXT.folderName, (name) => {
      row.remove();
      if (name) this.actions.createFolder(parentId, name);
      this.redraw();
    });
    const row = el("div", "place-row", [el("div", "place-open", [icon(ICONS.folder), input])]);
    this.list.prepend(row);
    startNaming(input);
  }

  private folderRow(folder: Folder): HTMLElement {
    const { notes, folders } = openContent(this.state!);
    const open = button("place-open", [icon(ICONS.folder), el("span", "row-title", [folder.name]), savingDot(this.state!.changing.has(folder.id) ? "pending" : folder.local), el("span", "row-meta", [String(countNotes(notes, folders, folder.id))])], () => this.actions.openFolder(folder.id));
    open.dataset.open = "";
    const row = el("div", "place-row", [open]);
    row.dataset.id = folder.id;
    takeDragged(row, dropInto(this.actions, openContent(this.state!), folder.id));
    dragRow(row, () => ({ folder: folder.id, name: folder.name }));
    const quick = [{ label: TEXT.rename, icon: ICONS.rename, run: () => this.rename(folder.id) }];
    return withTools(row, this.menu, quick, () => folderItems(this.actions, folder, openContent(this.state!), this.menu, this));
  }

  private noteRow(note: Note): HTMLElement {
    const parts = [icon(ICONS.note), el("span", "row-title", [note.title || TEXT.untitled]), savingDot(note.moving ? "pending" : note.local)];
    const open = button("place-open", [...parts, settings().previews && el("span", "row-preview", [preview(note)]), el("span", "row-meta", [isPhone ? formatShortDate(note.modified) : formatDate(note.modified)])], () => this.actions.openNote(note.id));
    open.dataset.open = "";
    const row = el("div", "place-row", [open]);
    row.dataset.id = note.id;
    dragRow(row, () => ({ notes: [note.id], name: note.title || TEXT.untitled }));
    const quick = [
      { label: TEXT.rename, icon: ICONS.rename, run: () => this.rename(note.id) },
      { label: TEXT.trash, icon: ICONS.trash, run: () => trashNote(this.actions, note) },
    ];
    return withTools(row, this.menu, quick, () => noteItems(this.actions, note, openContent(this.state!), this.menu, () => this.rename(note.id)));
  }
}
