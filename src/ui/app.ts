import { ICONS, WINDOW_ICONS } from "../icons";
import { hasAssistant } from "../assistant/ask";
import { readClipboard } from "../pass/api";
import type { Range } from "../pass/search";
import { isPhone } from "../phone";
import { findNote, openContent, openNote, openPath, openVault, type AppState } from "../state";
import { TEXT } from "../text";
import { inApp, windowControls } from "../window";
import type { Actions } from "./actions";
import { AskWindow } from "./ask-window";
import { isDialogOpen } from "./dialog";
import { button, el, icon, iconButton, nameTile } from "./dom";
import { isDragging } from "./drag";
import { watchFiles } from "./file-drop";
import { isNaming } from "./naming";
import { NoteView } from "./note";
import { openPalette, type Scope } from "./palette";
import { PhoneBar } from "./phone-bar";
import { PlaceView } from "./place";
import { savingDot } from "./marks";
import { ContextMenu, FormatBar, type MenuItem } from "./popover";
import { noteItems } from "./prompts";
import { Sidebar } from "./sidebar";
import { VaultPage } from "./vault-page";

/** The name of the open note or folder keeps at least this much of a narrow path. */
const LAST_CRUMB_PX = 112;

/** Hides steps from the middle of the path, the topmost first, until its last step has room for its name. */
function fitTrail(trail: Element): void {
  const crumbs = [...trail.querySelectorAll<HTMLElement>(".crumb")];
  const last = crumbs.at(-1);
  const name = last?.querySelector(".crumb-name");
  const middle = crumbs.slice(1, -1);
  const hide = (crumb: HTMLElement, hidden: boolean): void => {
    crumb.hidden = hidden;
    (crumb.nextElementSibling as HTMLElement).hidden = hidden;
  };
  for (const crumb of middle) hide(crumb, false);
  if (!last || !name) return;
  const isTight = (): boolean => trail.scrollWidth > trail.clientWidth || (name.scrollWidth > name.clientWidth && last.clientWidth < LAST_CRUMB_PX);
  for (const crumb of middle) if (isTight()) hide(crumb, true);
}

/** On a phone a long press on text is Android's own: it selects, and has its own menu for copy and paste. */
function keepOwnMenu(event: Event): void {
  if (!(event.target as Element).closest("input, textarea, .cm-editor")) event.preventDefault();
}

/** The window: its title bar, the open vault at the left, and the vaults, a folder or a note on the panel. */
export class App {
  private readonly menu = new ContextMenu();
  private readonly bar = new FormatBar();
  private readonly sidebar: Sidebar;
  private readonly place: PlaceView;
  private readonly vaultPage: VaultPage;
  private readonly ask: AskWindow;
  private readonly phoneBar: PhoneBar | null;
  private readonly crumbs = el("header", "crumbs");
  private readonly content = el("div", "content");
  private readonly workspace: HTMLElement;
  private readonly full = el("main", "full");
  private readonly toast = el("div", "toast");
  private toastId: number | undefined;
  private note: { id: string; view: NoteView } | null = null;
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
    this.toast.setAttribute("role", "status");
    this.toast.popover = "manual";
    this.phoneBar = isPhone ? new PhoneBar(actions, this.menu, () => this.search("all"), () => this.askAbout()) : null;
    root.replaceChildren(el("div", "app-shell", this.phoneBar ? [this.workspace, this.full, this.phoneBar.node] : [this.titlebar(), this.workspace, this.full]), this.ask.node, this.toast);
    watchFiles();
    document.addEventListener("contextmenu", (event) => {
      if (event.defaultPrevented) return;
      if (isPhone) return keepOwnMenu(event);
      event.preventDefault();
      const field = (event.target as HTMLElement).closest<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
      if (field) this.showFieldMenu(field, event.clientX, event.clientY);
      else if (this.state?.vaultId && !isDialogOpen()) this.showPaneMenu(event.clientX, event.clientY);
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
    if (toast?.id === this.toastId) return;
    this.toastId = toast?.id;
    this.toast.className = `toast toast-${toast?.kind ?? "ok"}`;
    this.toast.textContent = toast?.text ?? "";
    this.toast.hidePopover();
    if (toast) this.toast.showPopover();
  }

  private release(): void {
    this.pressed = false;
    const state = this.held;
    this.held = null;
    if (state) this.render(state);
  }

  /** Leaving a text field changes the state while the mouse is down: drawing then would replace the button being clicked. */
  render(state: AppState): void {
    if ((this.pressed && !isDragging()) || isNaming()) {
      this.held = state;
      return;
    }
    const moved = !this.state || state.vaultId !== this.state.vaultId || state.folderId !== this.state.folderId || state.noteId !== this.state.noteId;
    const isArriving = state.vaultId === null && this.state?.vaultId !== null;
    this.held = null;
    this.state = state;
    this.renderToast(state.toast);
    this.ask.sync();

    const inVault = state.phase === "ready" && state.vaultId !== null;
    this.workspace.hidden = !inVault;
    if (this.phoneBar) {
      this.phoneBar.node.hidden = state.phase !== "ready" || state.noteId !== null;
      this.phoneBar.render(state);
    }
    this.full.hidden = inVault;
    if (!inVault) {
      this.note?.view.leave();
      this.note = null;
      if (state.phase === "login" || state.phase === "error") {
        this.ask.close();
        this.full.replaceChildren(this.splash(state));
        return;
      }
      if (isArriving) this.vaultPage.reset();
      this.vaultPage.render(state);
      if (this.vaultPage.node.parentNode !== this.full) this.full.replaceChildren(this.vaultPage.node);
      return;
    }
    this.sidebar.render(state);
    this.renderCrumbs(state);
    this.renderContent(state);
    if (moved) this.content.scrollTop = 0;
  }

  /** Takes over what is being typed in the open note. */
  commit(): void {
    this.note?.view.takeOver();
  }

  /** Gives up every question to the assistant. */
  stopAsking(): void {
    this.note?.view.leave();
    this.ask.close();
  }

  /** One step back on a phone: closes what is open over the page, then goes one step up. False at the first page. */
  stepBack(): boolean {
    const dialog = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].at(-1);
    if (this.menu.isOpen) this.menu.hide();
    else if (dialog) dialog.close();
    else if (isNaming()) (document.activeElement as HTMLElement | null)?.blur();
    else if (!this.ask.node.hidden) this.ask.close();
    else if (this.state?.phase === "ready" && this.state.vaultId) this.actions.back();
    else return false;
    return true;
  }

  startWriting(): void {
    this.note?.view.startWriting();
  }

  /** Opens the window of the assistant about the selected text or the open note. */
  private askAbout(): void {
    if (this.state?.phase !== "ready" || isDialogOpen()) return;
    this.ask.open();
    if (isPhone) this.bar.hide();
  }

  private search(scope: Scope): void {
    if (this.state?.phase !== "ready" || isDialogOpen()) return;
    this.commit();
    openPalette(this.state, this.actions, this.menu, scope, ({ from, to }: Range) => this.note?.view.reveal(from, to));
  }

  private onKey(event: KeyboardEvent): void {
    if (isDialogOpen() || isNaming() || event.defaultPrevented) return;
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
    if (key === "f") run(() => (this.state?.noteId ? this.search("note") : this.state?.vaultId ? this.search("all") : this.vaultPage.focusSearch()));
    if (key === "r") run(() => this.actions.reload());
  }

  private titlebar(): HTMLElement {
    const bar = el("header", "titlebar", [el("span", "titlebar-name", [TEXT.app])]);
    bar.setAttribute("data-tauri-drag-region", "");
    if (!inApp()) return bar;
    const maximize = iconButton(TEXT.maximize, WINDOW_ICONS.maximize, () => windowControls.toggleMaximize(), "win-btn");
    const sync = (): void => void windowControls.isMaximized().then((on) => maximize.replaceChildren(icon(on ? WINDOW_ICONS.restore : WINDOW_ICONS.maximize)));
    windowControls.onResized(sync);
    sync();
    bar.append(
      el("div", "win-btns", [
        iconButton(TEXT.minimize, WINDOW_ICONS.minimize, () => windowControls.minimize(), "win-btn"),
        maximize,
        iconButton(TEXT.close, WINDOW_ICONS.close, () => windowControls.close(), "win-btn win-close"),
      ]),
    );
    return bar;
  }

  private splash(state: AppState): HTMLElement {
    if (state.phase === "error") return el("div", "picker", [el("p", "hint is-error", [TEXT.errorPrefix + state.error]), button("pill", TEXT.retry, () => this.actions.reload())]);
    const sign = state.signingIn ? button("pill", TEXT.cancel, () => this.actions.giveUpSignIn()) : button("pill pill-strong", TEXT.signIn, () => this.actions.signIn());
    return el("div", "picker", [el("h1", "place-title", [TEXT.signInTitle]), el("p", "hint", [state.signingIn ? (isPhone ? TEXT.signingInPhone : TEXT.signingIn) : TEXT.signInHint]), sign]);
  }

  /** Where the window is, as "Széfek › vault › folder › note"; every step but the last one goes there. */
  private renderCrumbs(state: AppState): void {
    const note = openNote(state);
    const vaultName = openVault(state)?.name ?? "";
    const steps: { name: string; lead: HTMLElement; go: () => void }[] = [
      { name: TEXT.vaults, lead: icon(ICONS.vaults), go: () => this.actions.chooseVault() },
      { name: vaultName, lead: nameTile(vaultName), go: () => this.actions.openFolder(null) },
      ...openPath(state).map((folder) => ({ name: folder.name, lead: icon(ICONS.folder), go: () => this.actions.openFolder(folder.id) })),
    ];
    if (note) steps.push({ name: note.title || TEXT.newNote, lead: icon(ICONS.note), go: () => undefined });
    const trail = el("nav", "trail");
    steps.forEach((step, index) => {
      if (index) trail.append(icon(ICONS.chevronRight));
      const parts = [step.lead, el("span", "crumb-name", [step.name])];
      const isLast = index === steps.length - 1;
      const crumb = isLast ? el("span", "crumb is-here", parts) : button("crumb", parts, step.go);
      crumb.title = isLast ? steps.map(({ name }) => name).join(" › ") : step.name;
      crumb.classList.toggle("is-root", index === 0);
      trail.append(crumb);
    });
    this.crumbs.replaceChildren(iconButton(`${TEXT.back} (Alt+←)`, ICONS.back, () => this.actions.back()), trail);
    if (note) this.crumbs.append(this.noteTools(state, note));
    fitTrail(trail);
  }

  /** What only the keyboard does elsewhere. */
  private phoneItems(): MenuItem[] {
    const view = this.note?.view;
    if (!isPhone || !view) return [];
    return [...(view.canUndo ? [{ label: TEXT.undo, icon: ICONS.undo, run: () => view.undo() }] : []), { label: TEXT.searchNote, icon: ICONS.search, run: () => this.search("note") }];
  }

  /** At the right of the path: one button that shows the mode and changes it, and the menu of the note. */
  private noteTools(state: AppState, note: NonNullable<ReturnType<typeof openNote>>): HTMLElement {
    const mode = state.editing
      ? iconButton(`${TEXT.editing} (Ctrl+E: ${TEXT.reading.toLocaleLowerCase()})`, ICONS.rename, () => this.actions.setEditing(false))
      : iconButton(`${TEXT.reading} (Ctrl+E: ${TEXT.editing.toLocaleLowerCase()})`, ICONS.read, () => this.actions.setEditing(true));
    const more = iconButton(TEXT.more, ICONS.more, () => this.menu.toggleUnder(more, [...this.phoneItems(), ...noteItems(this.actions, note, openContent(state), this.menu, () => this.note?.view.renameTitle())]));
    const dot = isPhone ? savingDot(note.local) : null;
    if (dot) more.append(dot);
    const ask = isPhone && hasAssistant() ? iconButton(TEXT.assistant, ICONS.ask, () => this.askAbout()) : null;
    return el("div", "note-tools", [ask, mode, more]);
  }

  private renderContent(state: AppState): void {
    const note = openNote(state);
    if (this.note && this.note.id !== note?.id) this.note.view.leave();
    if (!note) {
      this.note = null;
      this.place.render(state);
      if (this.place.node.parentNode !== this.content) this.content.replaceChildren(this.place.node);
      return;
    }
    if (this.note?.id === note.id) {
      this.note.view.update(note, state.files[note.id], state.editing);
      return;
    }
    const view = new NoteView(note, state.files[note.id], state.editing, this.actions, this.menu, this.bar, () => this.askAbout());
    this.note = { id: note.id, view };
    this.content.replaceChildren(view.node);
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
      if (!field.readOnly) items.push({ label: TEXT.cut, icon: ICONS.cut, keys: "Ctrl+X", run: () => void navigator.clipboard.writeText(picked).then(() => type("")) });
      items.push({ label: TEXT.copy, icon: ICONS.copy, keys: "Ctrl+C", run: () => this.actions.copy(picked) });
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
