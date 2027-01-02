import { inSentence } from "../format";
import { ICONS } from "../icons";
import { pasteWith } from "../paste";
import type { Note } from "../pass/model";
import type { Range } from "../pass/search";
import { folderPath } from "../pass/tree";
import { markOf } from "../pass/waiting";
import { isPhone } from "../phone";
import { realId } from "../places";
import { offlineWords } from "../save-status";
import { canShare, canWrite, findNote, isRead, openContent, openNote, openPath, openVault, selectedNotes, type AppState } from "../state";
import { TEXT } from "../text";
import type { Actions } from "./actions";
import { AskWindow } from "./ask-window";
import { DeskPage } from "./desk-page";
import { cancelDialog, isDialogOpen } from "./dialog";
import { button, el, emptyPlace, icon, iconButton, vaultTile } from "./dom";
import { isDragging } from "./drag";
import { watchFiles } from "./file-drop";
import { FindBar } from "./find-bar";
import { LockPage } from "./lock-page";
import { HomePage } from "./home-page";
import { newItemRow } from "./kinds";
import { isNaming } from "./naming";
import { NoteView } from "./note";
import { NoteList } from "./note-list";
import { openPalette, type Scope } from "./palette";
import { play } from "./motion";
import { openAccount, PhoneBar } from "./phone-bar";
import { PlaceView } from "./place";
import { savingDot } from "./marks";
import { ContextMenu, FormatBar, type MenuItem } from "./popover";
import { folderItems, noteChoices, noteItems, trashSelected } from "./prompts";
import { withMenu } from "./row-tools";
import { Pull } from "./pull";
import { VersionsPage } from "./versions";
import { SettingsPage } from "./settings-page";
import { Sidebar } from "./sidebar";
import { TabStrip } from "./tab-strip";
import { titlebar } from "./titlebar";
import { VaultPage } from "./vault-page";
import { openFile, type FileToShow } from "./viewer";
import { WelcomePage } from "./welcome";
import { movesWindow, watchWindowDrag } from "./window-drag";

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

/** On a phone a long press on text is Android's own: it selects, and has its own menu for copy and paste. */
function keepOwnMenu(event: Event): void {
  if (!(event.target as Element).closest("input, textarea, .cm-editor")) event.preventDefault();
}

/** Whether a key goes into a field or a text. */
const isWriting = (target: EventTarget | null): boolean => target instanceof Element && target.closest("input, textarea, .cm-editor") !== null;

/** The window: the open vault with its folders, the notes of the open folder and the open note beside each other, or one page over all of it. On a phone one of them at a time. */
export class App {
  readonly menu = new ContextMenu();
  private readonly bar = new FormatBar();
  private readonly sidebar: Sidebar;
  private readonly list: NoteList;
  /** On a phone: what is in the open vault or folder. */
  private readonly place: PlaceView;
  private readonly home: HomePage;
  private readonly vaultPage: VaultPage;
  /** On a computer: the home page, beside the sidebar. */
  private readonly desk: DeskPage;
  private readonly welcome: WelcomePage;
  private readonly ask: AskWindow;
  private readonly phoneBar: PhoneBar | null;
  private readonly settings: SettingsPage;
  private readonly versions: VersionsPage;
  private readonly lock: LockPage;
  private readonly tabs: TabStrip;
  /** How far each note in a tab was scrolled when it was left. */
  private readonly scrolled = new Map<string, number>();
  private pull: Pull | null = null;
  private readonly offline = el("p", "offline");
  private readonly crumbs = el("header", "crumbs");
  private readonly back = iconButton(isPhone ? TEXT.backTo : `${TEXT.back} (Alt+←)`, ICONS.back, () => this.goBack());
  /** On a phone: the name of the open vault or folder. */
  private readonly here = button("crumb crumb-here", [], () => this.menu.toggleUnder(this.here, this.ways));
  /** The places above the open one, the topmost first. */
  private ways: MenuItem[] = [];
  private readonly content = el("div", "content");
  private readonly nothing = emptyPlace(ICONS.noteText, TEXT.chooseNote);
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
      for (const part of [this.sidebar, this.list, this.place]) part.seen.forget();
      if (state) this.render(state);
    };
    this.sidebar = new Sidebar(
      actions,
      this.menu,
      redraw,
      () => this.search("all"),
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
    this.list = new NoteList(actions, this.menu, redraw, this.sidebar);
    this.place = new PlaceView(actions, this.menu, redraw);
    this.home = new HomePage(actions, this.menu, redraw, () => this.search("all"), () => this.state && openAccount(this.menu, actions, this.state));
    this.vaultPage = new VaultPage(actions, this.menu, redraw);
    this.desk = new DeskPage(actions, this.menu, redraw);
    for (const part of [this.nothing, this.crumbs]) movesWindow(part);
    watchWindowDrag();
    this.workspace = el("div", "workspace", [!isPhone && this.sidebar.node, !isPhone && this.desk.node, !isPhone && this.list.node, el("main", "panel", [this.crumbs, this.content])]);
    this.welcome = new WelcomePage(actions);
    this.settings = new SettingsPage(actions, this.menu, redraw);
    this.versions = new VersionsPage(actions, this.menu, redraw);
    if (!isPhone) this.workspace.append(this.versions.node);
    this.lock = new LockPage(actions);
    this.tabs = new TabStrip(actions, this.menu);
    if (isPhone) for (const node of [this.back, this.here]) node.setAttribute("aria-haspopup", "menu");
    this.toast.setAttribute("role", "status");
    this.toast.popover = "manual";
    this.phoneBar = isPhone ? new PhoneBar(actions, () => this.askAbout(), { add: (from) => this.note && this.menu.toggleUnder(from, this.note.view.addItems()), find: () => this.search("note") }) : null;
    this.offline.setAttribute("role", "status");
    for (const node of [this.workspace, this.offline, this.phoneBar?.node]) if (node) node.hidden = true;
    root.replaceChildren(el("div", "app-shell", this.phoneBar ? [this.workspace, this.full, this.settings.node, this.versions.node, this.offline, this.phoneBar.node] : [titlebar(this.tabs.node, this.offline), this.workspace, this.full, this.settings.node]), this.ask.node, this.toast);
    document.body.append(this.lock.node);
    if (isPhone) {
      const canPull = (): boolean => this.state?.phase === "ready" && !this.state.noteId && !this.state.selected.size && !this.state.refreshing && !this.isCovered && !this.menu.isOpen && !isNaming();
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
      else if (this.state?.vaultId && !isDialogOpen() && !this.isCovered && !this.versions.isOpen) this.showPaneMenu(event);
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
    // (a vault can become one to look at only while a note of it is written)
    const isWritten = state.editing && canWrite(state, state.vaultId);
    this.draw(isWritten === state.editing ? state : { ...state, editing: false });
    this.menu.mark();
  }

  private draw(state: AppState): void {
    this.renderLock(state.locked);
    if ((this.pressed && !isDragging()) || isNaming()) {
      this.held = state;
      return;
    }
    const isOtherVault = state.vaultId !== realId(this.state?.vaultId ?? null); // (one made here gets another id from Proton)
    const isOtherFolder = state.folderId !== realId(this.state?.folderId ?? null);
    const moved = !this.state || isOtherVault || isOtherFolder || state.noteId !== this.state.noteId;
    const isArriving = state.vaultId === null && this.state?.vaultId !== null;
    const isOtherPlace = isOtherVault || isOtherFolder;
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
    if (moved || !inVault) this.versions.close();
    this.versions.render(state);
    const { isCovered } = this;
    if (this.finding && (!inVault || moved)) this.stopFinding();
    this.workspace.hidden = !(inVault || (!isPhone && state.phase === "ready")) || isCovered;
    this.workspace.classList.toggle("is-home", !inVault);
    this.workspace.classList.toggle("has-versions", this.versions.isOpen);
    if (this.phoneBar) {
      this.phoneBar.node.hidden = state.phase !== "ready" || (state.noteId !== null && state.editing) || state.selected.size > 0 || isCovered;
      this.phoneBar.render(state);
      this.pull?.sync(state.refreshing);
    }
    this.full.hidden = !this.workspace.hidden || isCovered;
    this.tabs.render(state, inVault && !isCovered);
    if (!inVault) {
      this.note?.view.leave();
      this.note = null;
      if (state.phase !== "ready") {
        this.ask.close();
        document.querySelectorAll<HTMLDialogElement>(":is(.palette, .dialog-share, .dialog-qr)[open]").forEach((dialog) => dialog.close());
        this.welcome.render(state);
        if (this.welcome.node.parentNode !== this.full) this.full.replaceChildren(this.welcome.node);
        return;
      }
      if (!isPhone) {
        if (isArriving) this.desk.reset();
        this.sidebar.render(state);
        this.desk.render(state);
        if (isArriving) play(this.desk.node);
        return;
      }
      const page = state.showsVaults ? this.vaultPage : this.home;
      page.render(state);
      const isShown = page.node.parentNode === this.full;
      if (!isShown) this.full.replaceChildren(page.node);
      if (!isShown || isArriving) play(page.node);
      return;
    }
    this.workspace.classList.toggle("has-note", state.noteId !== null);
    if (!isPhone) {
      this.sidebar.render(state);
      this.list.render(state);
    }
    this.renderCrumbs(state);
    this.renderContent(state);
    if (!isPhone && isOtherPlace) this.list.arrive();
    if (!moved || (!isPhone && !hasOtherNote && !isOtherVault)) return;
    this.content.scrollTop = (state.noteId && state.tabs.includes(state.noteId) && this.scrolled.get(state.noteId)) || 0;
    if (this.content.firstElementChild) play(this.content.firstElementChild as HTMLElement);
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
    else if (dialog) cancelDialog(dialog);
    else if (isNaming()) (document.activeElement as HTMLElement | null)?.blur();
    else if (this.settings.isOpen) this.settings.back();
    else if (this.versions.isOpen) this.versions.close();
    else if (!this.ask.node.hidden) this.ask.close();
    else if (this.finding) this.stopFinding();
    else if (this.note?.view.stepBack()) return true;
    else if (this.state?.selected.size) this.actions.select([]);
    else if (this.state?.phase === "ready" && this.state.vaultId) this.actions.back();
    else if (this.state?.phase === "ready" && this.state.showsVaults) this.actions.showHome(false);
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
    this.versions.close();
    this.stopFinding();
  }

  /** Whether a page of its own is over the window. */
  private get isCovered(): boolean {
    return this.settings.isOpen || (isPhone && this.versions.isOpen);
  }

  openVersions(note: Note): void {
    this.bar.hide();
    this.ask.close();
    this.versions.open(note);
  }

  openSettings(onClose?: () => void): void {
    this.commit();
    this.bar.hide();
    this.settings.open(onClose);
  }

  openAssistantRights(): void {
    this.commit();
    this.bar.hide();
    this.settings.openRights();
  }

  openSync(): void {
    this.commit();
    this.bar.hide();
    this.settings.openSync();
  }

  /** Asks which vault: on a phone in a sheet, on a computer under the button of the vault. */
  choose(question: string, choices: MenuItem[]): void {
    if (isPhone) this.menu.ask(question, choices);
    else this.sidebar.askVault(question, choices);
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

  /** Lets the user look for a note, to do something else with it than open it. */
  pickNote(question: string, run: (note: Note) => void): void {
    if (this.state?.phase !== "ready") return;
    openPalette(this.state, this.actions, this.menu, "all", () => undefined, { question, run });
  }

  private onKey(event: KeyboardEvent): void {
    if (isDialogOpen() || isNaming() || event.defaultPrevented) return;
    if (this.settings.isOpen) return this.settings.onKey(event);
    if (this.versions.isOpen) return this.versions.onKey(event);
    const run = (action: () => void): void => {
      event.preventDefault();
      if (this.state?.phase === "ready") action();
    };
    if (event.key === "F5") return run(() => this.actions.reload());
    if (event.altKey && !event.ctrlKey && event.key === "ArrowLeft") return run(() => this.actions.back());
    if (event.ctrlKey && !event.altKey && event.key === "Tab") return run(() => this.actions.stepTab(event.shiftKey ? -1 : 1));
    if (!event.ctrlKey || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === "a" && !isWriting(event.target)) run(() => this.note?.view.selectAll());
    if (key === "n") run(() => this.actions.newNote());
    if (key === "d") run(() => this.actions.dailyNote());
    if (key === "e") run(() => this.state?.noteId && this.actions.setEditing(!this.state.editing));
    if (key === "j") run(() => this.askAbout());
    if (key === "o") run(() => this.actions.openOther());
    if (key === "k") run(() => this.search("all"));
    if (key === "f") run(() => (this.state?.noteId ? this.search("note") : isPhone ? this.search("all") : this.state?.vaultId ? this.list.focusSearch() : this.desk.focusSearch() || this.search("all")));
    if (key === "r") run(() => this.actions.reload());
    if (key === "t") run(() => this.state?.noteId && this.actions.newTab());
    if (key === "w") run(() => this.actions.closeTab(this.state?.noteId ?? null));
  }

  /** The arrow of the path: a phone has its own way for one step back, so there it asks where to, when there is more than one place. */
  private goBack(): void {
    if (isPhone && this.ways.length > 1) return this.menu.toggleUnder(this.back, this.ways);
    this.menu.hide();
    this.actions.back();
  }

  /** Over the note the folders it is in and what is done with it; on a phone a vault or a folder has its name there, and the arrow and the name list all that is above. */
  private renderCrumbs(state: AppState): void {
    if (isPhone && state.selected.size) return this.renderSelection(state);
    const note = openNote(state);
    this.crumbs.classList.toggle("is-head", !note);
    if (isPhone) this.renderPhoneHead(state, note);
    else this.renderPath(state, note);
  }

  private renderPath(state: AppState, note: Note | undefined): void {
    const { folders } = openContent(state);
    const step = (name: string, go: () => void, items: () => MenuItem[]): HTMLElement => withMenu(button("crumb", [el("span", "crumb-name", [name])], go), this.menu, items);
    const vault = openVault(state);
    const top = step(vault?.name ?? "", () => this.actions.openFolder(null), () => this.sidebar.vaultMenu(vault?.shareId ?? ""));
    const inside = folderPath(folders, note?.folderId ?? null).map((folder) => step(folder.name, () => this.actions.openFolder(folder.id), () => folderItems(this.actions, folder, openContent(this.state!), this.menu, this.sidebar)));
    const steps = note ? [top, ...inside] : [];
    const trail = el("nav", "trail", steps.flatMap((crumb, at) => (at ? [icon(ICONS.chevronRight), crumb] : [crumb])));
    this.crumbs.replaceChildren(...(note ? [this.back, trail, this.noteTools(state, note)] : []));
    fitTrail(trail);
  }

  private renderPhoneHead(state: AppState, note: Note | undefined): void {
    const steps: { name: string; lead: HTMLElement; go: () => void }[] = [
      { name: TEXT.notes, lead: icon(ICONS.noteText), go: () => this.actions.showHome(false) },
      { name: openVault(state)?.name ?? "", lead: vaultTile(openVault(state) ?? { name: "" }), go: () => this.actions.openFolder(null) },
      ...openPath(state).map((folder) => ({ name: folder.name, lead: icon(ICONS.folder), go: () => this.actions.openFolder(folder.id) })),
    ];
    const here = note ? null : steps.pop()!;
    this.ways = steps.map(({ name, lead, go }, depth) => ({ label: name, lead, depth, run: go }));
    if (here) {
      this.here.replaceChildren(el("span", "crumb-name", [here.name]));
      this.here.setAttribute("aria-label", `${here.name}, ${inSentence(TEXT.backTo)}`);
    }
    this.crumbs.replaceChildren(this.back, el("nav", "trail", [here && this.here]), ...(note ? [this.noteTools(state, note)] : isRead(state) ? [this.placeTools()] : []));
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
    this.crumbs.replaceChildren(iconButton(TEXT.clearSelection, ICONS.close, () => this.actions.select([])), count, el("div", "note-tools", canWrite(state, state.vaultId) ? [content.folders.length > 0 && move, trash] : []));
  }

  /** On a phone the bar is the head of the open vault or folder too. */
  private placeTools(): HTMLElement {
    const more = iconButton(TEXT.more, ICONS.more, () => this.menu.toggleUnder(more, this.place.menuItems()));
    return el("div", "note-tools", [iconButton(TEXT.search, ICONS.search, () => this.search("all")), more]);
  }

  /** At the right of the path: one button that shows the mode and changes it, on a phone the end of the writing; then the versions, sharing and the menu of the note. */
  /** What is done with the open note. */
  private itemsOf(note: Note): MenuItem[] {
    // (a new note gets its Proton id while it is open)
    return noteItems(this.actions, findNote(this.state!, note.id) ?? note, openContent(this.state!), this.menu, () => this.note?.view.renameTitle());
  }

  private noteTools(state: AppState, note: Note): HTMLElement {
    const { actions } = this;
    const mode = state.editing
      ? iconButton(`${TEXT.editing} (Ctrl+E: ${inSentence(TEXT.reading)})`, ICONS.rename, () => actions.setEditing(false))
      : canWrite(state, note.shareId) && iconButton(`${TEXT.reading} (Ctrl+E: ${inSentence(TEXT.editing)})`, ICONS.read, () => actions.setEditing(true));
    const finish = isPhone && state.editing && iconButton(TEXT.finish, ICONS.check, () => actions.setEditing(false));
    const versions = !isPhone && note.itemId !== null && iconButton(TEXT.versions, ICONS.versions, () => actions.openVersions(note.id));
    const share = canShare(state, note.shareId) && iconButton(TEXT.share, ICONS.share, () => actions.openShare(note.id));
    const more: HTMLButtonElement = iconButton(TEXT.more, ICONS.more, () => this.menu.toggleUnder(more, this.itemsOf(note)));
    const dot = isPhone ? savingDot(markOf(note)) : null;
    if (dot) more.append(dot);
    return el("div", "note-tools", [!isPhone && mode, versions, share, more, finish]);
  }

  private renderContent(state: AppState): void {
    const note = openNote(state);
    const left = this.note && this.note.id !== note?.id ? this.note.view : null;
    if (left && state.tabs.includes(this.note!.id)) this.scrolled.set(this.note!.id, this.content.scrollTop);
    left?.leave();
    if (!note) {
      this.note = null;
      const page = isPhone ? this.place.node : this.nothing;
      if (isPhone) this.place.render(state);
      if (page.parentNode !== this.content) this.content.replaceChildren(page);
      left?.destroy();
      return;
    }
    if (this.note?.id === note.id) {
      this.note.view.update(note, state.files[note.id], state.editing, openContent(state));
      return;
    }
    const view = new NoteView(note, state.files[note.id], state.editing, openContent(state), this.actions, this.menu, this.bar, () => this.askAbout());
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
    if (!field.readOnly) items.push({ label: TEXT.paste, icon: ICONS.paste, keys: "Ctrl+V", run: () => pasteWith(type) });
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

  /** The menu of a place without one of its own: around the open note that note's, elsewhere what is made new. */
  private showPaneMenu({ clientX, clientY, target }: MouseEvent): void {
    const note = openNote(this.state!);
    if (note && (target as Element).closest(".panel")) return this.menu.show(clientX, clientY, this.itemsOf(note));
    const isWritable = canWrite(this.state!, this.state!.vaultId);
    const makeNew: MenuItem[] = [
      { label: TEXT.newNote, icon: ICONS.noteAdd, keys: "Ctrl+N", run: () => this.actions.newNote() },
      ...newItemRow(this.actions, this.menu),
      { label: TEXT.dailyNote, icon: ICONS.today, keys: "Ctrl+D", run: () => this.actions.dailyNote() },
      { label: TEXT.newFolder, icon: ICONS.folderAdd, run: () => this.sidebar.newFolder(this.state?.folderId ?? null) },
    ];
    this.menu.show(clientX, clientY, [
      ...(isWritable ? makeNew : []),
      { label: TEXT.refresh, icon: ICONS.refresh, keys: "F5", run: () => this.actions.reload(), divider: isWritable },
    ]);
  }
}
