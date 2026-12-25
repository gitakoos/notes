import { ICONS } from "../icons";
import { last } from "../last";
import type { Folder, Note } from "../pass/model";
import { sortFolders, sortNotes } from "../pass/sort";
import { childFolders, notesIn } from "../pass/tree";
import { realId } from "../places";
import { settings } from "../settings";
import { isRead, openContent, openVault, selectedNotes, type AppState } from "../state";
import { TEXT } from "../text";
import { likelyVaults, noteCount } from "../vaults";
import { AccountBar } from "./account-bar";
import type { Actions } from "./actions";
import { askButton } from "./ask-window";
import { button, el, icon, iconButton, nameTile } from "./dom";
import { dragRow, takeDragged } from "./drag";
import { Limits, Seen } from "./limits";
import { savingDot } from "./marks";
import { nameField, renameRow, startNaming } from "./naming";
import { skeletonRows } from "./place";
import type { ContextMenu, MenuItem } from "./popover";
import { dropInto, folderItems, isLostByTrash, noteChoices, noteItems, trashNote, type NamingList } from "./prompts";
import { withTools } from "./row-tools";
import { noteSortTool } from "./sorting";

const MAX_VAULTS = 5;
const NOTES_STEP = 60;

/** The open vault: its name (a click lists the ones used last), the search, the new notes, its folders and notes as a tree, and the assistant, and how saving stands. */
export class Sidebar implements NamingList {
  readonly node: HTMLElement;
  private readonly vault: HTMLButtonElement;
  private readonly writing: HTMLButtonElement[];
  private readonly tree = el("nav", "tree");
  private readonly selection = el("div", "selection");
  private readonly account: AccountBar;
  private readonly askRow: ReturnType<typeof askButton>;
  private readonly limits: Limits;
  readonly seen = new Seen();
  private state: AppState | null = null;
  /** The folder opened by the last drawing: what is in it comes down from it. */
  private opened: string | null = null;
  /** Where a selection with Shift starts. */
  private selectFrom: string | null = null;
  private isAsking = false;

  constructor(
    private readonly actions: Actions,
    private readonly menu: ContextMenu,
    private readonly redraw: () => void,
    openSearch: () => void,
    private readonly newVault: () => void,
    openAsk: () => void,
  ) {
    this.limits = new Limits(NOTES_STEP, redraw);
    this.vault = button("vault-button", [], () => this.showVaults());
    const side = (label: string, glyph: string, keys: string, run: () => void): HTMLButtonElement => button("side-button", [icon(glyph), label, el("kbd", "", [keys])], run);
    this.writing = [side(TEXT.newNote, ICONS.noteAdd, "Ctrl+N", () => actions.newNote()), side(TEXT.dailyNote, ICONS.today, "Ctrl+D", () => actions.dailyNote())];
    this.askRow = askButton(openAsk);
    const heading = el("div", "tree-head", [el("span", "", [TEXT.notes]), noteSortTool(menu, redraw), iconButton(TEXT.newFolder, ICONS.folderAdd, () => this.newFolder(this.state?.folderId ?? null))]);
    this.account = new AccountBar(actions);
    this.tree.addEventListener("contextmenu", (event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      menu.show(event.clientX, event.clientY, [
        { label: TEXT.newNote, icon: ICONS.noteAdd, keys: "Ctrl+N", run: () => actions.newNote() },
        { label: TEXT.newFolder, icon: ICONS.folderAdd, run: () => this.newFolder(null) },
      ]);
    });
    this.tree.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.state?.selected.size) actions.select([]);
      if (event.key === "Delete") this.trashSelected();
    });
    this.node = el("aside", "sidebar", [
      this.vault,
      el("div", "side-actions", [side(TEXT.search, ICONS.search, "Ctrl+K", openSearch), ...this.writing]),
      heading,
      this.tree,
      this.selection,
      this.askRow.node,
      this.account.node,
    ]);
  }

  render(state: AppState): void {
    const before = this.state;
    this.opened = before?.vaultId === state.vaultId ? ([...state.expanded].find((id) => !before.expanded.has(id)) ?? null) : null;
    this.state = state;
    const name = openVault(state)?.name ?? "";
    this.vault.replaceChildren(nameTile(name), el("span", "vault-name", [name]), icon(ICONS.chevronDown));
    for (const b of this.writing) b.disabled = !isRead(state);
    this.askRow.sync();
    this.account.render(state);
    this.renderSelection(state);
    if (!this.seen.isNew([openContent(state), state.vaultId, state.folderId, state.noteId, state.selected, state.expanded, state.changing, state.error, isRead(state)])) return;
    takeDragged(this.tree, dropInto(this.actions, openContent(state), null));
    const focused = [...this.tree.querySelectorAll("button")].indexOf(document.activeElement as HTMLButtonElement);
    this.tree.replaceChildren(...this.rows(state));
    if (focused >= 0) this.tree.querySelectorAll("button")[focused]?.focus({ preventScroll: true });
  }

  rename(target: string): void {
    const id = realId(target);
    const content = this.state && openContent(this.state);
    const folder = content?.folders.find((f) => f.id === id);
    const note = content?.notes.find((n) => n.id === id);
    const row = this.tree.querySelector(`[data-id="${id}"]`);
    if (folder) renameRow(row, folder.name, TEXT.folderName, (name) => this.actions.renameFolder(id, name), this.redraw);
    else if (note) renameRow(row, note.title, TEXT.noteTitle, (title) => this.actions.changeNote(id, { title }), this.redraw);
  }

  newFolder(target: string | null): void {
    if (!this.state || !isRead(this.state)) return;
    const parentId = realId(target);
    if (parentId && !this.state.expanded.has(parentId)) this.actions.toggleFolder(parentId);
    const parent = parentId ? this.tree.querySelector<HTMLElement>(`[data-id="${parentId}"]`) : null;
    const input = nameField("", TEXT.folderName, (name) => {
      row.remove();
      if (name) this.actions.createFolder(parentId, name);
      this.redraw();
    });
    const row = el("div", "tree-row tree-folder", [el("span", "tree-toggle"), el("div", "tree-name", [icon(ICONS.folder), input])]);
    row.style.setProperty("--depth", String(parent ? Number(parent.style.getPropertyValue("--depth")) + 1 : 0));
    if (parent) parent.after(row);
    else this.tree.prepend(row);
    startNaming(input);
  }

  private showVaults(): void {
    const { state } = this;
    if (!state) return;
    const vaults: MenuItem[] = likelyVaults(state, last().recentVaults, MAX_VAULTS).map((vault) => ({
      label: vault.name,
      lead: nameTile(vault.name),
      hint: String(noteCount(state, vault.shareId) ?? ""),
      current: vault.shareId === state.vaultId,
      run: () => this.actions.openVault(vault.shareId),
    }));
    this.menu.toggleUnder(
      this.vault,
      [
        ...vaults,
        { label: TEXT.allVaults, icon: ICONS.vaults, hint: String(state.vaults.length), divider: true, run: () => this.actions.chooseVault() },
        { label: TEXT.newVault, icon: ICONS.add, run: this.newVault },
      ],
      "wide",
    );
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
    const count = `${notes.length} ${TEXT.selectedCounted}`;
    if (this.isAsking) {
      const lost = notes.filter(isLostByTrash).length;
      this.selection.replaceChildren(
        el("p", "selection-ask", [lost ? `${TEXT.trashSelectedAsk} ${TEXT.lostByTrash}: ${lost}` : TEXT.trashSelectedAsk]),
        el("div", "selection-row", [button("pill pill-danger", `${TEXT.trash} (${notes.length})`, () => this.actions.trash(ids)), button("pill", TEXT.cancel, () => this.ask(false))]),
      );
      return;
    }
    const move = iconButton(TEXT.moveTo, ICONS.move, () => this.menu.toggleUnder(move, noteChoices(this.actions, ids, openContent(state))));
    this.selection.replaceChildren(
      el("div", "selection-row", [
        el("span", "selection-count", [count]),
        openContent(state).folders.length ? move : null,
        iconButton(TEXT.trash, ICONS.trash, () => this.ask(true)),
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
    if (!state) return;
    if (state.selected.size) return this.ask(true);
    const id = document.activeElement?.closest<HTMLElement>("[data-note]")?.dataset.id;
    const note = openContent(state).notes.find((n) => n.id === id);
    if (note) trashNote(this.actions, note);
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
    const selected = new Set(state.selected.size || !state.noteId ? state.selected : [state.noteId]);
    if (event.shiftKey) {
      const order = [...this.tree.querySelectorAll<HTMLElement>("[data-note]")].map((row) => row.dataset.id!);
      const from = Math.max(0, order.indexOf(this.selectFrom ?? state.noteId ?? id));
      const to = order.indexOf(id);
      for (const between of order.slice(Math.min(from, to), Math.max(from, to) + 1)) selected.add(between);
    } else if (!selected.delete(id)) selected.add(id);
    if (!event.shiftKey) this.selectFrom = id;
    this.actions.select([...selected]);
  }

  private rows(state: AppState): HTMLElement[] {
    if (!isRead(state)) return state.error ? [] : skeletonRows();
    const sort = settings().noteSort;
    const content = openContent(state);
    const { folders } = content;
    const isShown = (folder: Folder): boolean => state.expanded.has(folder.id) || state.folderId === folder.id;
    const level = (parentId: string | null, depth: number): HTMLElement[] => {
      const here = sortNotes(notesIn(content.notes, folders, parentId), sort);
      const inside = sortFolders(childFolders(folders, parentId), sort);
      return [
        ...this.limits.rows(
          `${state.vaultId}/${parentId}/folders`,
          inside,
          (folder) => [this.folderRow(folder, depth, state), ...(state.expanded.has(folder.id) ? this.unfold(folder.id, level(folder.id, depth + 1)) : [])],
          inside.reduce((last, folder, at) => (isShown(folder) ? at : last), -1),
        ),
        ...this.limits.rows(
          `${state.vaultId}/${parentId}`,
          here,
          (note) => this.noteRow(note, depth, state),
          here.findIndex((note) => note.id === state.noteId),
        ),
      ];
    };
    return level(null, 0);
  }

  private unfold(folderId: string, rows: HTMLElement[]): HTMLElement[] {
    if (folderId === this.opened) for (const row of rows) row.classList.add("is-unfolding");
    return rows;
  }

  private folderRow(folder: Folder, depth: number, state: AppState): HTMLElement {
    const isOpen = state.expanded.has(folder.id);
    const toggle = iconButton(TEXT.openFolder, isOpen ? ICONS.chevronDown : ICONS.chevronRight, () => this.actions.toggleFolder(folder.id), "tree-toggle");
    toggle.setAttribute("aria-expanded", String(isOpen));
    toggle.classList.toggle("is-turning", folder.id === this.opened);
    const name = button("tree-name", [icon(ICONS.folder), el("span", "tree-label", [folder.name]), savingDot(state.changing.has(folder.id) ? "pending" : folder.local)], () => this.actions.openFolder(folder.id));
    name.dataset.open = "";
    const row = el("div", "tree-row tree-folder", [toggle, name]);
    row.dataset.id = folder.id;
    row.classList.toggle("current", !state.noteId && state.folderId === folder.id);
    row.style.setProperty("--depth", String(depth));
    takeDragged(row, { ...dropInto(this.actions, openContent(state), folder.id), linger: isOpen ? undefined : () => this.actions.toggleFolder(folder.id) });
    dragRow(row, () => ({ folder: folder.id, name: folder.name }));
    return withTools(row, this.menu, [{ label: TEXT.newNoteHere, icon: ICONS.add, run: () => this.actions.newNote(folder.id) }], () => folderItems(this.actions, folder, openContent(state), this.menu, this));
  }

  private noteRow(note: Note, depth: number, state: AppState): HTMLElement {
    const name = button("tree-name", [icon(ICONS.note), el("span", "tree-label", [note.title || TEXT.untitled]), savingDot(note.moving ? "pending" : note.local)], (event) => this.pick(event, note.id));
    name.dataset.open = "";
    name.addEventListener("dblclick", () => this.actions.setEditing(true));
    const row = el("div", "tree-row", [name]);
    row.dataset.id = note.id;
    row.dataset.note = "";
    const isSelected = state.selected.has(note.id);
    row.classList.toggle("current", note.id === state.noteId && !state.selected.size);
    row.classList.toggle("selected", isSelected);
    if (isSelected) name.setAttribute("aria-pressed", "true");
    row.style.setProperty("--depth", String(depth));
    takeDragged(row, { ...dropInto(this.actions, openContent(state), note.folderId), shown: () => (note.folderId && this.tree.querySelector(`[data-id="${note.folderId}"]`)) || this.tree });
    dragRow(row, () => ({ notes: isSelected ? selectedNotes(state).map((n) => n.id) : [note.id], name: note.title || TEXT.untitled }));
    const items = (): MenuItem[] =>
      isSelected && state.selected.size > 1
        ? this.selectedItems(state)
        : [...noteItems(this.actions, note, openContent(state), this.menu, () => this.rename(note.id)).flatMap((item) => (item.divider ? [{ label: TEXT.select, icon: ICONS.select, keys: "Ctrl", run: () => this.actions.select([...state.selected, note.id]) }, item] : [item]))];
    const quick = [
      { label: TEXT.rename, icon: ICONS.rename, run: () => this.rename(note.id) },
      { label: TEXT.trash, icon: ICONS.trash, run: () => trashNote(this.actions, note) },
    ];
    return withTools(row, this.menu, quick, items);
  }

  private selectedItems(state: AppState): MenuItem[] {
    const ids = selectedNotes(state).map((note) => note.id);
    const content = openContent(state);
    return [
      ...(content.folders.length ? [{ label: TEXT.moveTo, icon: ICONS.move, run: () => this.menu.again(noteChoices(this.actions, ids, content)) }] : []),
      { label: `${TEXT.trash} (${ids.length})`, icon: ICONS.trash, run: () => this.ask(true) },
      { label: TEXT.clearSelection, icon: ICONS.close, run: () => this.actions.select([]), divider: true },
    ];
  }
}
