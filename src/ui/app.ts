import { inSentence } from "../format";
import { ICONS } from "../icons";
import { hasAssistant } from "../assistant/ask";
import { readClipboard } from "../pass/api";
import type { Range } from "../pass/search";
import { isPhone } from "../phone";
import { offlineWords } from "../save-status";
import { findNote, isRead, openContent, openNote, openPath, openVault, selectedNotes, type AppState } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { AskWindow } from "./ask-window";
import { isDialogOpen } from "./dialog";
import { button, el, icon, iconButton, nameTile } from "./dom";
import { isDragging } from "./drag";
import { watchFiles } from "./file-drop";
import { FindBar } from "./find-bar";
import { LockPage } from "./lock-page";
import { isNaming } from "./naming";
import { NoteView } from "./note";
import { openPalette, type Scope } from "./palette";
import { play } from "./motion";
import { PhoneBar } from "./phone-bar";
import { PlaceView } from "./place";
import { savingDot } from "./marks";
import { ContextMenu, FormatBar, type MenuItem } from "./popover";
import { noteChoices, noteItems, trashSelected } from "./prompts";
import { Pull } from "./pull";
import { SettingsPage } from "./settings-page";
import { Sidebar } from "./sidebar";
import { titlebar } from "./titlebar";
import { VaultPage } from "./vault-page";
import { openFile, type FileToShow } from "./viewer";
import { WelcomePage } from "./welcome";

/** The name of the open note or folder keeps at least this much of a narrow path. */
const LAST_CRUMB_PX = 112;

/** Hides steps of the path, the topmost first, until its last step has room for its name. */
function fitTrail(trail: Element): void {
  const crumbs = [...trail.querySelectorAll<HTMLElement>(".crumb")];
  const last = crumbs.at(-1);
  const name = last?.querySelector(".crumb-name");
  const above = crumbs.slice(0, -1);
  const hide = (crumb: HTMLElement, hidden: boolean): void => {
    crumb.hidden = hidden;
    (crumb.nextElementSibling as HTMLElement).hidden = hidden;
  };
  for (const crumb of above) hide(crumb, false);
  if (!last || !name) return;
  const isTight = (): boolean => trail.scrollWidth > trail.clientWidth || (name.scrollWidth > name.clientWidth && last.clientWidth < LAST_CRUMB_PX);
  for (const crumb of above) if (isTight()) hide(crumb, true);
}

/** The places a note is in, for a phone; without room the topmost are cut, and the last stays. */
const wayTo = (names: readonly string[]): HTMLElement[] => [
  ...(names.length > 1 ? [el("span", "crumb-above", [el("bdi", "", [names.slice(0, -1).join(" › ")])]), el("span", "", ["›"])] : []),
  el("span", "crumb-name", [names.at(-1) ?? ""]),
];

/** How deep the window is in the vaults: a page that is deeper than the one before comes from the right. */
const depthOf = (state: AppState): number => (state.vaultId ? 1 : 0) + openPath(state).length + (state.noteId ? 1 : 0);

/** On a phone a long press on text is Android's own: it selects, and has its own menu for copy and paste. */
function keepOwnMenu(event: Event): void {
  if (!(event.target as Element).closest("input, textarea, .cm-editor")) event.preventDefault();
}

/** The window: its title bar, the open vault at the left, and the vaults, a folder or a note on the panel. */
export class App {
  readonly menu = new ContextMenu();
  private readonly bar = new FormatBar();
  private readonly sidebar: Sidebar;
  private readonly place: PlaceView;
  private readonly vaultPage: VaultPage;
  private readonly welcome: WelcomePage;
  private readonly ask: AskWindow;
  private readonly phoneBar: PhoneBar | null;
  private readonly settings: SettingsPage;
  private readonly lock: LockPage;
  private pull: Pull | null = null;
  private readonly offline = el("p", "offline");
  private readonly crumbs = el("header", "crumbs");
  private readonly back = iconButton(isPhone ? TEXT.backTo : `${TEXT.back} (Alt+←)`, ICONS.back, () => this.goBack());
  /** The end of the path: the name of what is open. */
  private readonly here = button("crumb crumb-here", [], () => this.menu.toggleUnder(this.here, this.ways));
  /** The places above the open one, the topmost first. */
  private ways: MenuItem[] = [];
  private readonly content = el("div", "content");
  private readonly workspace: HTMLElement;
  private readonly full = el("main", "full");
  private readonly toast = el("div", "toast");
  private toastId: number | undefined;
  private note: { id: string; view: NoteView } | null = null;
  /** The search in the open note on a phone. */
  private finding: FindBar | null = null;
  private state: AppState | null = null;
  /** The state to draw when the mouse button is up, and the name typed in a list is finished. */
  private held: AppState | null = null;
  private pressed = false;

  constructor(
    root: HTMLElement,
    private readonly actions: Actions,
  ) {
    const redraw = (): void => {
      const state = this.held ?? this.state;
      this.sidebar.seen.forget();
      this.place.seen.forget();
      if (state) this.render(state);
    };
    this.sidebar = new Sidebar(
      actions,
      this.menu,
      redraw,
      () => this.search("all"),
      () => {
        actions.chooseVault();
        this.vaultPage.create();
      },
      () => this.askAbout(),
    );
    this.ask = new AskWindow(actions, this.menu, {
      note: (id) => {
        this.commit();
        const state = this.held ?? this.state;
        return (state && (id ? findNote(state, id) : openNote(state))) ?? null;
      },
      view: () => this.note?.view ?? null,
    });
    this.place = new PlaceView(actions, this.menu, redraw);
    this.vaultPage = new VaultPage(actions, this.menu, redraw);
    this.workspace = el("div", "workspace", [this.sidebar.node, el("main", "panel", [this.crumbs, this.content])]);
    this.welcome = new WelcomePage(actions);
    this.settings = new SettingsPage(actions, this.menu, redraw);
    this.lock = new LockPage(actions);
    for (const node of [this.back, this.here]) {
      node.setAttribute("aria-haspopup", "menu");
      this.menu.openOnHover(node, () => this.ways);
    }
    this.toast.setAttribute("role", "status");
    this.toast.popover = "manual";
    this.phoneBar = isPhone ? new PhoneBar(actions, this.menu, () => this.search("all"), () => this.askAbout()) : null;
    this.offline.setAttribute("role", "status");
    for (const node of [this.workspace, this.offline, this.phoneBar?.node]) if (node) node.hidden = true;
    root.replaceChildren(el("div", "app-shell", this.phoneBar ? [this.workspace, this.full, this.settings.node, this.offline, this.phoneBar.node] : [titlebar(this.offline), this.workspace, this.full, this.settings.node]), this.ask.node, this.toast);
    document.body.append(this.lock.node);
    if (isPhone) {
      const canPull = (): boolean => this.state?.phase === "ready" && !this.state.noteId && !this.state.selected.size && !this.state.refreshing && !this.settings.isOpen && !this.menu.isOpen && !isNaming();
      this.pull = new Pull(root, canPull, () => actions.reload());
      root.append(this.pull.node);
    }
    watchFiles();
    document.addEventListener("contextmenu", (event) => {
      if (event.defaultPrevented) return;
      if (isPhone) return keepOwnMenu(event);
      event.preventDefault();
      const field = (event.target as HTMLElement).closest<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
      if (field) this.showFieldMenu(field, event.clientX, event.clientY);
      else if (this.state?.vaultId && !isDialogOpen() && !this.settings.isOpen) this.showPaneMenu(event.clientX, event.clientY);
    });
    window.addEventListener("resize", () => {
      const trail = this.crumbs.querySelector(".trail");
      if (trail) fitTrail(trail);
    });
    document.addEventListener("keydown", (event) => this.onKey(event));
    document.addEventListener("pointerdown", () => (this.pressed = true), true);
    document.addEventListener("pointerup", () => setTimeout(() => this.release(), 0), true);
    document.addEventListener("pointercancel", () => this.release(), true);
    document.addEventListener("click", () => this.release(), true);
  }

  /** Shown as a popover, so that it is above an open dialog too. */
  private renderToast(toast: AppState["toast"]): void {
    if (this.state?.locked || toast?.id === this.toastId) return;
    this.toastId = toast?.id;
    this.toast.hidePopover();
    if (!toast) return;
    this.toast.className = `toast toast-${toast.kind}`;
    this.toast.textContent = toast.text;
    this.toast.showPopover();
  }

  /** The lock comes at once, also over a name that is being typed. */
  private renderLock(locked: boolean): void {
    document.documentElement.classList.toggle("is-locked", locked);
    if (locked) {
      this.menu.hide();
      this.bar.hide();
      this.toast.hidePopover();
    }
    this.lock.render(locked);
  }

  /** Hides the window's content while it is left, before the lock is due. */
  cover(on: boolean): void {
    document.documentElement.classList.toggle("is-covered", on);
  }

  /** Says something on the page of the lock, where no message can stand. */
  tellLocked(words: string): void {
    this.lock.tell(words);
  }

  askUnlock(): void {
    void this.lock.ask();
  }

  private release(): void {
    this.pressed = false;
    const state = this.held;
    this.held = null;
    if (state) this.render(state);
  }

  /** Leaving a text field changes the state while the mouse is down: drawing then would replace the button being clicked. */
  render(state: AppState): void {
    this.renderLock(state.locked);
    if ((this.pressed && !isDragging()) || isNaming()) {
      this.held = state;
      return;
    }
    const moved = !this.state || state.vaultId !== this.state.vaultId || state.folderId !== this.state.folderId || state.noteId !== this.state.noteId;
    const isArriving = state.vaultId === null && this.state?.vaultId !== null;
    const isDeeper = !this.state || depthOf(state) >= depthOf(this.state);
    const way = isDeeper ? "is-forward" : "is-backward";
    const hasOtherNote = state.noteId !== null && state.noteId !== this.state?.noteId;
    const wasReady = this.state?.phase === "ready";
    this.held = null;
    this.state = state;
    this.renderToast(state.toast);
    this.ask.sync();

    const words = offlineWords(state);
    this.offline.hidden = words === null;
    if (words !== null && this.offline.textContent !== words) this.offline.replaceChildren(words);

    const inVault = state.phase === "ready" && state.vaultId !== null;
    if (this.settings.isOpen && (hasOtherNote || state.phase !== "ready")) this.settings.close();
    if (state.phase === "ready" && !wasReady) this.settings.resume();
    this.settings.render(state);
    const isCovered = this.settings.isOpen;
    if (this.finding && (!inVault || moved)) this.stopFinding();
    this.workspace.hidden = !inVault || isCovered;
    if (this.phoneBar) {
      this.phoneBar.node.hidden = state.phase !== "ready" || state.noteId !== null || state.selected.size > 0 || isCovered;
      this.phoneBar.render(state);
      this.pull?.sync(state.refreshing);
    }
    this.full.hidden = inVault || isCovered;
    if (!inVault) {
      this.note?.view.leave();
      this.note = null;
      if (state.phase !== "ready") {
        this.ask.close();
        document.querySelector<HTMLDialogElement>(".palette[open]")?.close();
        this.welcome.render(state);
        if (this.welcome.node.parentNode !== this.full) this.full.replaceChildren(this.welcome.node);
        return;
      }
      if (isArriving) this.vaultPage.reset();
      this.vaultPage.render(state);
      const isShown = this.vaultPage.node.parentNode === this.full;
      if (!isShown) this.full.replaceChildren(this.vaultPage.node);
      if (!isShown || isArriving) play(this.vaultPage.node, way);
      return;
    }
    if (!isPhone) this.sidebar.render(state); // (a phone does not show it)
    this.renderCrumbs(state);
    this.renderContent(state);
    if (!moved) return;
    this.content.scrollTop = 0;
    if (this.content.firstElementChild) play(this.content.firstElementChild as HTMLElement, way);
  }

  /** Takes over what is being typed in the open note. */
  commit(): void {
    this.note?.view.takeOver();
  }

  /** Takes over what is being typed, and the links to the open note follow its title now. */
  finishTitle(): void {
    this.commit();
    this.note?.view.relink();
  }

  /** Gives up every question to the assistant. */
  stopAsking(): void {
    this.note?.view.leave();
    this.ask.close();
  }

  /** One step back on a phone: closes what is open over the page, then goes one step up. False at the first page. */
  stepBack(): boolean {
    if (this.state?.locked) return false;
    const dialog = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].at(-1);
    if (this.menu.isOpen) this.menu.hide();
    else if (dialog) dialog.close();
    else if (isNaming()) (document.activeElement as HTMLElement | null)?.blur();
    else if (this.settings.isOpen) this.settings.back();
    else if (!this.ask.node.hidden) this.ask.close();
    else if (this.finding) this.stopFinding();
    else if (this.state?.selected.size) this.actions.select([]);
    else if (this.state?.phase === "ready" && this.state.vaultId) this.actions.back();
    else return false;
    return true;
  }

  /** Closes what is open over the page. */
  clear(): void {
    this.menu.hide();
    for (const dialog of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) dialog.close();
    if (isNaming()) (document.activeElement as HTMLElement | null)?.blur();
    this.ask.close();
    this.settings.close();
    this.stopFinding();
  }

  openSettings(onClose?: () => void): void {
    this.commit();
    this.bar.hide();
    this.settings.open(onClose);
  }

  openSync(): void {
    this.commit();
    this.bar.hide();
    this.settings.openSync();
  }

  /** Asks a question with a few choices in a sheet. */
  choose(question: string, choices: MenuItem[]): void {
    this.menu.ask(question, choices);
  }

  /** Shows a file over the window. */
  showFile(file: FileToShow): void {
    openFile(this.menu, this.actions, file);
  }

  startWriting(): void {
    this.note?.view.startWriting();
  }

  showHeading(words: string): void {
    this.note?.view.showHeading(words);
  }

  /** Opens the window of the assistant about the selected text or the open note. */
  private askAbout(): void {
    if (this.state?.phase !== "ready" || isDialogOpen()) return;
    this.ask.open();
    if (isPhone) this.bar.hide();
  }

  private stopFinding(): void {
    this.finding?.end();
    this.finding = null;
    this.crumbs.hidden = false;
  }

  /** Looks for a word in the open note while the note stays in view. */
  private findInNote({ view }: { view: NoteView }): void {
    this.stopFinding();
    this.bar.hide();
    this.finding = new FindBar(view, () => this.stopFinding());
    this.crumbs.hidden = true;
    this.crumbs.before(this.finding.node);
    this.finding.focus();
  }

  search(scope: Scope): void {
    if (this.state?.phase !== "ready" || isDialogOpen()) return;
    this.commit();
    if (isPhone && scope === "note") return this.note ? this.findInNote(this.note) : undefined;
    openPalette(this.state, this.actions, this.menu, scope, ({ from, to }: Range) => this.note?.view.reveal(from, to));
  }

  private onKey(event: KeyboardEvent): void {
    if (isDialogOpen() || isNaming() || event.defaultPrevented) return;
    if (this.settings.isOpen) return this.settings.onKey(event);
    const run = (action: () => void): void => {
      event.preventDefault();
      if (this.state?.phase === "ready") action();
    };
    if (event.key === "F5") return run(() => this.actions.reload());
    if (event.altKey && !event.ctrlKey && event.key === "ArrowLeft") return run(() => this.actions.back());
    if (!event.ctrlKey || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === "n") run(() => this.actions.newNote());
    if (key === "d") run(() => this.actions.dailyNote());
    if (key === "e") run(() => this.state?.noteId && this.actions.setEditing(!this.state.editing));
    if (key === "j") run(() => this.askAbout());
    if (key === "o") run(() => this.actions.openOther());
    if (key === "k") run(() => this.search("all"));
    if (key === "f") run(() => (this.state?.noteId ? this.search("note") : this.state?.vaultId || isPhone ? this.search("all") : this.vaultPage.focusSearch()));
    if (key === "r") run(() => this.actions.reload());
  }

  /** The arrow of the path: a phone has its own way for one step back, so there it asks where to, when there is more than one place. */
  private goBack(): void {
    if (isPhone && this.ways.length > 1) return this.menu.toggleUnder(this.back, this.ways);
    this.menu.hide();
    this.actions.back();
  }

  /** Where the window is, as "vault › folder › note"; the arrow and the last step list all that is above, the vaults too. */
  private renderCrumbs(state: AppState): void {
    const note = openNote(state);
    const vaultName = openVault(state)?.name ?? "";
    const steps: { name: string; lead: HTMLElement; go: () => void }[] = [
      { name: isPhone ? TEXT.notes : TEXT.vaults, lead: icon(isPhone ? ICONS.noteText : ICONS.vaults), go: () => this.actions.chooseVault() },
      { name: vaultName, lead: nameTile(vaultName), go: () => this.actions.openFolder(null) },
      ...openPath(state).map((folder) => ({ name: folder.name, lead: icon(ICONS.folder), go: () => this.actions.openFolder(folder.id) })),
    ];
    if (note) steps.push({ name: note.title || TEXT.newNote, lead: icon(ICONS.note), go: () => undefined });
    const here = steps.pop()!;
    this.ways = steps.map(({ name, lead, go }, depth) => ({ label: name, lead, depth, run: go }));
    const above = steps.slice(1);
    const crumbs = isPhone ? [] : above.flatMap(({ name, lead, go }) => [button("crumb", [lead.cloneNode(true), el("span", "crumb-name", [name])], go), icon(ICONS.chevronRight)]);
    const name = el("span", "crumb-name", [here.name]);
    this.here.replaceChildren(...(!isPhone ? [here.lead, name, icon(ICONS.chevronDown)] : note ? wayTo(above.map((step) => step.name)) : [name]));
    this.here.setAttribute("aria-label", `${here.name}, ${inSentence(TEXT.backTo)}`);
    if (isPhone && state.selected.size) return this.renderSelection(state);
    const trail = el("nav", "trail", [...crumbs, this.here]);
    this.crumbs.classList.toggle("is-head", !note);
    if (this.crumbs.firstChild !== this.back) this.crumbs.replaceChildren(this.back);
    for (const old of [...this.crumbs.children].slice(1)) old.remove();
    this.crumbs.append(trail);
    if (note) this.crumbs.append(this.noteTools(state, note));
    else if (isPhone && isRead(state)) this.crumbs.append(this.placeTools());
    fitTrail(trail);
  }

  /** On a phone the bar has the selected notes while there are some: how many, and what can be done with them. */
  private renderSelection(state: AppState): void {
    const notes = selectedNotes(state);
    const content = openContent(state);
    const move = iconButton(TEXT.moveTo, ICONS.move, () => this.menu.ask(TEXT.moveTo, noteChoices(this.actions, notes.map((note) => note.id), content, state.folderId)));
    const trash = iconButton(TEXT.trash, ICONS.trash, () => trashSelected(this.actions, notes));
    const count = el("span", "crumb-name selection-count", [`${notes.length} ${TEXT.selectedCounted}`]);
    count.setAttribute("role", "status");
    this.crumbs.classList.add("is-head");
    this.crumbs.replaceChildren(iconButton(TEXT.clearSelection, ICONS.close, () => this.actions.select([])), count, el("div", "note-tools", [content.folders.length > 0 && move, trash]));
  }

  /** What only the keyboard does elsewhere. */
  private phoneItems(): MenuItem[] {
    if (!isPhone || !this.note) return [];
    return [{ label: TEXT.searchNote, icon: ICONS.search, run: () => this.search("note") }];
  }

  /** On a phone the bar is the head of the open vault or folder too. */
  private placeTools(): HTMLElement {
    const more = iconButton(TEXT.more, ICONS.more, () => this.menu.toggleUnder(more, this.place.menuItems()));
    return el("div", "note-tools", [more]);
  }

  /** At the right of the path: one button that shows the mode and changes it, on a phone what it does, and the menu of the note. */
  private noteTools(state: AppState, note: NonNullable<ReturnType<typeof openNote>>): HTMLElement {
    const change = state.editing ? iconButton(TEXT.finish, ICONS.check, () => this.actions.setEditing(false)) : iconButton(TEXT.editing, ICONS.rename, () => this.actions.setEditing(true));
    const mode = isPhone
      ? change
      : state.editing
      ? iconButton(`${TEXT.editing} (Ctrl+E: ${inSentence(TEXT.reading)})`, ICONS.rename, () => this.actions.setEditing(false))
      : iconButton(`${TEXT.reading} (Ctrl+E: ${inSentence(TEXT.editing)})`, ICONS.read, () => this.actions.setEditing(true));
    const more = iconButton(TEXT.more, ICONS.more, () => this.menu.toggleUnder(more, [...this.phoneItems(), ...noteItems(this.actions, note, openContent(state), this.menu, () => this.note?.view.renameTitle())]));
    const dot = isPhone ? savingDot(note.local) : null;
    if (dot) more.append(dot);
    const ask = isPhone && hasAssistant() ? iconButton(TEXT.assistant, ICONS.ask, () => this.askAbout()) : null;
    return el("div", "note-tools", [ask, mode, more]);
  }

  private renderContent(state: AppState): void {
    const note = openNote(state);
    const left = this.note && this.note.id !== note?.id ? this.note.view : null;
    left?.leave();
    if (!note) {
      this.note = null;
      this.place.render(state);
      if (this.place.node.parentNode !== this.content) this.content.replaceChildren(this.place.node);
      left?.destroy();
      return;
    }
    if (this.note?.id === note.id) {
      this.note.view.update(note, state.files[note.id], state.editing, openContent(state).notes);
      return;
    }
    const view = new NoteView(note, state.files[note.id], state.editing, openContent(state).notes, this.actions, this.menu, this.bar, () => this.askAbout());
    this.note = { id: note.id, view };
    this.content.replaceChildren(view.node);
    left?.destroy();
  }

  /** The right click in a one-line field: cut, copy, paste, select all. */
  private showFieldMenu(field: HTMLInputElement | HTMLTextAreaElement, x: number, y: number): void {
    const start = field.selectionStart ?? 0;
    const end = field.selectionEnd ?? 0;
    const type = (text: string): void => {
      field.focus();
      field.setSelectionRange(start, end);
      document.execCommand(text ? "insertText" : "delete", false, text);
    };
    const items: MenuItem[] = [];
    if (end > start && field.type !== "password") {
      const picked = field.value.slice(start, end);
      const copy = (): void => (field.dataset.secret === undefined ? this.actions.copy(picked) : this.actions.copySecret(picked));
      const cut = (): void => {
        copy();
        type("");
      };
      if (!field.readOnly) items.push({ label: TEXT.cut, icon: ICONS.cut, keys: "Ctrl+X", run: cut });
      items.push({ label: TEXT.copy, icon: ICONS.copy, keys: "Ctrl+C", run: copy });
    }
    if (!field.readOnly) items.push({ label: TEXT.paste, icon: ICONS.paste, keys: "Ctrl+V", run: () => void readClipboard().then((text) => text && type(text)) });
    items.push({
      label: TEXT.selectAll,
      icon: ICONS.selectAll,
      keys: "Ctrl+A",
      run: () => {
        field.focus();
        field.select();
      },
    });
    this.menu.show(x, y, items);
  }

  private showPaneMenu(x: number, y: number): void {
    this.menu.show(x, y, [
      { label: TEXT.newNote, icon: ICONS.noteAdd, keys: "Ctrl+N", run: () => this.actions.newNote() },
      { label: TEXT.dailyNote, icon: ICONS.today, keys: "Ctrl+D", run: () => this.actions.dailyNote() },
      { label: TEXT.newFolder, icon: ICONS.folderAdd, run: () => (this.state?.noteId ? this.sidebar : this.place).newFolder(this.state?.folderId ?? null) },
      { label: TEXT.refresh, icon: ICONS.refresh, keys: "F5", run: () => this.actions.reload(), divider: true },
    ]);
  }
}
