import "./styles/tokens.css";
import "./styles/app.css";
import { saveAway } from "./away";
import { busy, dropNote, findFolder, LossError, message, notify, patchNote, setNotes, store } from "./app-store";
import { listAgain, loadFiles } from "./attached";
import { readKeyState, setKey } from "./assistant/ask";
import { backgroundDone, wouldBeCutOff } from "./background";
import { forgetKept, keepNow } from "./keeping";
import { closeOpened, copySecret, createLink, deleteLink, giveExtraPassword, giveUpSignIn, invite, keepPasted, logHost, mayNotify, noteHistory, pickFiles, readOpened, readShared, removePerson, saveFile, saveOpened, sendText, showKeyboard, signIn, signOut, takeOpened, type PickedFile } from "./pass/api";
import { Errands } from "./errands";
import { createHands } from "./hands";
import { ICONS } from "./icons";
import { changeLast, forgetLast, last, rememberVault } from "./last";
import { watchForLog } from "./log";
import { forgetLock, startLock, watchLock, whenUnlocked } from "./lock";
import { freeName, pastedName, stemLength } from "./pass/files";
import { fitsNote, MAX_ITEM_BYTES, MAX_TEXT } from "./pass/lengths";
import { NoteIndex, reroutedNotes, titleIn, withoutPicture } from "./pass/links";
import type { Attachment, Folder, Note, VaultContent } from "./pass/model";
import { dailyTitle } from "./pass/title";
import { folderPath } from "./pass/tree";
import { shownFiles } from "./pass/waiting";
import { addFolder, addVault, changeVault, dropFolder, dropVault, moveFolder, nameFolder, realId, retryPlace } from "./places";
import { catchUp, connect, connectSignedIn, isReading, readAll, readIfOld, readVault, start, watchConnection } from "./reading";
import { putInFolder, rehome, saveAll, saveNotes, saves, trashNotes } from "./saving";
import { followBack, followKeys, followLook, followPress, IS_WINDOWS, isPhone } from "./phone";
import { dropPicture, holdPicture, watchPictures } from "./pictures";
import { isResting } from "./refusals";
import { forgetReminders, watchReminders } from "./reminders";
import { applyLook, changeSettings, settings } from "./settings";
import { canShare, canWrite, countUnsaved, findNote, folderBeside, homelessNotes, isRead, lastNotes, openContent, openNote, openPath, openVault, type AppState } from "./state";
import { besideTab, tabAfter, tabNotes, withNote } from "./tabs";
import { TEXT } from "./text";
import { watchTray } from "./tray";
import { pinNote, pinVault, stopWidgets, watchWidgets } from "./widgets";
import { App } from "./ui/app";
import { showCutNames } from "./ui/whole-names";
import { openGraph } from "./ui/graph";
import { reopenSettings } from "./ui/settings-page";
import type { MenuItem } from "./ui/popover";
import { vaultTile } from "./ui/dom";
import { openExport, openImport } from "./ui/transfer-dialog";
import { isTransferring, stopTransfer } from "./ui/transfer-window";
import { openShare } from "./ui/share";
import { openWifiCode } from "./ui/wifi-code";
import { likelyVaults } from "./vaults";
import { onUndo } from "./undoing";
import { attach, changeField, detach, flushWaiting, readOne, restoreFields, waitingQueue, writeField } from "./waiting";
import { inApp, windowControls } from "./window";

/** Closing waits this long for the last saves when what is unsaved is kept on this computer, and when it is not, like a change of a folder. */
const CLOSE_WAIT_MS = { kept: 4_000, lost: 20_000 };
/** A start still without an answer after this, as when the keyring asks for its password, shows that it is loading. */
const SLOW_START_MS = 400;
/** How long after a refused closing the next one closes at once. */
const CLOSE_AGAIN_MS = 60_000;
const MAX_RECENT = 12;
const NOTHING_SELECTED: ReadonlySet<string> = new Set();
/** Under this width the list and the note share a place (`app.css`), so opening a folder has to leave the note. */
const besideList = window.matchMedia("(min-width: 60.01rem)");
/** The notes in tabs that were left while they were written. */
const leftWriting = new Set<string>();

let refusedAt = -Infinity;

const withoutTabs = (ids: readonly string[]): readonly string[] => store.current.tabs.filter((id) => !ids.includes(id));

/** Before the open note is left: takes over what is being typed, saves it, and drops a note nothing was written in. */
function leaveNote(): void {
  app.commit();
  const note = openNote(store.current);
  if (note?.local === "draft") {
    store.set({ noteId: null, tabs: withoutTabs([note.id]) });
    dropNote(note);
  } else if (note) {
    if (store.current.editing) leftWriting.add(note.id);
    else leftWriting.delete(note.id);
    void saves.flush(note.id);
    void waitingQueue.flush(note.id);
  }
}

async function showVault(shareId: string): Promise<void> {
  rememberVault(shareId);
  store.set({ vaultId: shareId, folderId: null, noteId: null, selected: NOTHING_SELECTED, error: "", refreshedAt: null, refreshing: isReading(shareId) });
  await readIfOld(shareId);
}

const expandedTo = (folders: readonly Folder[], folderId: string | null): ReadonlySet<string> => new Set([...store.current.expanded, ...folderPath(folders, folderId).map((folder) => folder.id)]);

const indexOf = ({ notes, folders }: VaultContent): NoteIndex => new NoteIndex(notes, folders);

/** Writes the links of a vault so that they still go where they went before. */
function reroute(shareId: string, before: VaultContent): void {
  const { notes } = store.current.contents[shareId]!;
  const changed = reroutedNotes(before, store.current.contents[shareId]!);
  for (const { id, text } of changed) actions.changeNote(id, { text });
  const over = notes.filter((note) => note.text.length <= MAX_TEXT && changed.some(({ id, text }) => id === note.id && text.length > MAX_TEXT));
  if (over.length) notify("error", `${TEXT.longNotes}: ${over.map(({ title }) => title).join(", ")}`);
}

/** Changes the place or the name of folders and notes, and the links with them. */
function keepLinks(shareId: string | undefined, change: () => void): void {
  app.commit();
  const before = store.current.contents[shareId ?? ""];
  change();
  if (shareId && before) reroute(shareId, before);
}

onUndo(keepLinks);

function showFolder(target: string | null): void {
  const folderId = realId(target);
  store.set({ folderId, noteId: null, selected: NOTHING_SELECTED, expanded: expandedTo(openContent(store.current).folders, folderId) });
}

/** Lists a folder. The open note stays beside it where there is room, unless nothing was written in it. */
function lookIn(target: string | null): void {
  const note = openNote(store.current);
  if (isPhone || !besideList.matches || !note || note.local === "draft") {
    leaveNote();
    return showFolder(target);
  }
  app.commit();
  const folderId = realId(target);
  store.set({ folderId, selected: NOTHING_SELECTED, expanded: expandedTo(openContent(store.current).folders, folderId) });
}

const folderWith = (shareId: string, noteFolder: string | null): string | null => (isPhone ? noteFolder : folderBeside(store.current, shareId, noteFolder));

function showNote(note: Note, editing: boolean, isOwnTab = false): void {
  const { contents, recent, tabs, noteId } = store.current;
  const isOtherVault = store.current.vaultId !== note.shareId;
  if (isOtherVault) rememberVault(note.shareId);
  store.set({
    vaultId: note.shareId,
    noteId: note.id,
    ...(!isPhone && { tabs: withNote(tabs, noteId, note.id, isOwnTab) }),
    folderId: folderWith(note.shareId, note.folderId),
    editing,
    selected: NOTHING_SELECTED,
    refreshing: isReading(note.shareId),
    ...(isOtherVault && { refreshedAt: null }),
    expanded: expandedTo(contents[note.shareId]?.folders ?? [], note.folderId),
    recent: [note.id, ...recent.filter((id) => id !== note.id)].slice(0, MAX_RECENT),
  });
  if (store.current.files[note.id] === "failed") listAgain(note.id);
  if (isOtherVault) void readIfOld(note.shareId);
}

/** Whether something new can be written where the window is. */
const isPlaceToWrite = ({ vaultId }: AppState): boolean => vaultId !== null && canWrite(store.current, vaultId);

/** False, and told, in a vault that is only looked at. */
function mayWrite(shareId: string | null | undefined): boolean {
  if (canWrite(store.current, shareId ?? null)) return true;
  notify("error", TEXT.noPermission);
  return false;
}

const mayChange = (id: string): boolean => mayWrite(findNote(store.current, id)?.shareId);

/** Opens an empty note. Proton gets it when something is written in it. */
function writeNote(title: string, target: string | null, item: Pick<Note, "kind" | "fields"> = { fields: [] }): void {
  const folderId = realId(target);
  const { vaultId } = store.current;
  if (!vaultId) return;
  const now = new Date().toISOString();
  const note: Note = { id: crypto.randomUUID(), itemId: null, shareId: vaultId, folderId, title, text: "", ...item, hasFiles: false, local: "draft", created: now, modified: now };
  setNotes(vaultId, (notes) => [note, ...notes]);
  showNote(note, true, true);
  app.startWriting();
}

/** The note as Proton has it, saved first when it is not there yet: only then has it earlier versions. */
async function savedNote(id: string): Promise<Note & { itemId: string }> {
  app.commit();
  const note = findNote(store.current, id);
  if (note?.local === "draft") {
    patchNote(id, { title: note.title || TEXT.untitled, local: "dirty" });
    saves.touch(id);
  }
  await saves.flush(id);
  const now = findNote(store.current, id);
  if (!now?.itemId) throw new Error(TEXT.saveFailed);
  return { ...now, itemId: now.itemId };
}

/** The note with all that belongs to it in Proton: a link or an invitation shows what is there. */
async function sharedNote(id: string): Promise<{ shareId: string; itemId: string }> {
  const { shareId, itemId } = await savedNote(id);
  if (findNote(store.current, id)?.waiting) await flushWaiting(id);
  const now = findNote(store.current, id);
  if (now?.local || now?.waiting) throw new Error(TEXT.saveFailed);
  return { shareId, itemId };
}

/** Takes the marks of a picture out of the text of its note. */
function takeOutPicture(id: string, name: string): void {
  app.commit();
  const text = findNote(store.current, id)?.text;
  const without = text && withoutPicture(text, name);
  if (without !== undefined && without !== text) actions.changeNote(id, { text: without });
}

/** Attaches a pasted picture that already shows in the text; when it cannot be kept on this device, its mark goes out of the text again. */
async function sendPicture(id: string, name: string, picture: File): Promise<void> {
  const bytes = new Uint8Array(await picture.arrayBuffer());
  holdPicture(id, name, bytes);
  let fileId: number | null = null;
  try {
    fileId = await keepPasted(bytes);
    await attach(id, fileId, name, bytes.length);
  } catch (error) {
    notify("error", `${TEXT.attachFailed} ${message(error)}`);
    dropPicture(id, name);
    takeOutPicture(id, name);
  } finally {
    if (fileId !== null) await closeOpened(fileId);
  }
}

/** Shows a file from outside. It stays open in the host until what was started with it is done. */
function showOther({ id, name, size }: PickedFile): void {
  let inUse: Promise<unknown> = Promise.resolve();
  const use = (work: Promise<unknown>): void => void (inUse = Promise.allSettled([inUse, work]));
  const attachTo = (noteId: string): void => use(actions.attach(noteId, { id, name, size }, name));
  const items = (close: () => void): MenuItem[] => {
    const note = openNote(store.current);
    return [
      { label: TEXT.saveAs, icon: ICONS.download, run: () => use(savePlace(() => saveOpened(id, name))) },
      ...(note && canWrite(store.current, note.shareId) ? [{ label: TEXT.attachHere, icon: ICONS.file, run: () => (attachTo(note.id), close()) }] : []),
      ...(isRead(store.current) && isPlaceToWrite(store.current)
        ? [
            {
              label: TEXT.noteWithFile,
              icon: ICONS.noteAdd,
              run: () => {
                leaveNote();
                writeNote(name.slice(0, stemLength(name)), store.current.folderId);
                attachTo(store.current.noteId!);
                close();
              },
            },
          ]
        : []),
    ];
  };
  app.showFile({ name, size, read: () => readOpened(id), items, closed: () => void inUse.finally(() => closeOpened(id)) });
}

/** Saves a file where the user says, and tells how it went. */
const savePlace = (save: () => Promise<boolean>): Promise<void> =>
  busy(TEXT.savingFile, save).then(
    (isSaved) => {
      if (isSaved) notify("ok", TEXT.fileSaved);
    },
    (error) => notify("error", message(error)),
  );

/** Asks for a file from outside, in the system's window or as another app gave it, and shows it. */
const openOther = (choose: () => Promise<PickedFile | null>): void =>
  void choose().then(
    (file) => file && showOther(file),
    (error) => notify("error", message(error)),
  );

/** Opens the note of today among these, or starts it in the open folder. */
function openDaily(isHere: (note: Note) => boolean): void {
  if (!isRead(store.current)) return;
  leaveNote();
  const title = dailyTitle(new Date());
  const today = openContent(store.current).notes.find((note) => note.title.trim() === title && isHere(note));
  if (!today) {
    writeNote(title, store.current.folderId);
    return;
  }
  showNote(today, true, true);
  app.startWriting();
}

/** Today's note where a widget puts it. The kept copy may not know the one another device made: when the reading brings it, one still empty here gives way to it. */
async function openDailyIn(shareId: string, folderId: string | null): Promise<void> {
  const isHere = (note: Note): boolean => note.folderId === folderId && note.local !== "draft";
  actions.openVault(shareId);
  actions.openFolder(folderId);
  openDaily(isHere);
  const { noteId } = store.current;
  await readVault(shareId);
  app.commit();
  const note = openNote(store.current);
  if (note && note.id === noteId && note.local === "draft" && openContent(store.current).notes.some((other) => isHere(other) && other.title.trim() === note.title)) openDaily(isHere);
}

/** On the first page, and in a vault that is only looked at, something new asks for its vault, the ones used last first; with one vault there is nothing to ask. */
function askVault(question: string, write: () => void): void {
  const run = (shareId: string): void => writeInto(shareId, write);
  const vaults = likelyVaults(store.current, last().recentVaults, Infinity).filter(({ access }) => access !== "view");
  if (!vaults.length) notify("error", TEXT.noVaults);
  else if (vaults.length === 1) run(vaults[0]!.shareId);
  else app.choose(question, vaults.map((vault) => ({ label: vault.name, lead: vaultTile(vault), run: () => run(vault.shareId) })));
}

const writeInto = (shareId: string, write: () => void): void => void writeIn(realId(shareId), write).catch((error) => notify("error", message(error)));

/** Opens a vault, reads it when it was not read yet, and starts to write there, unless something else was opened meanwhile. */
async function writeIn(shareId: string, write: () => void): Promise<void> {
  actions.openVault(shareId);
  if (!isRead(store.current)) await busy(TEXT.loadingNotes, () => readVault(shareId));
  if (store.current.vaultId !== shareId || store.current.noteId) return;
  if (!isRead(store.current)) throw new Error(store.current.offline ? TEXT.offline : TEXT.refreshFailed);
  write();
  await showKeyboard();
}

const actions: ConstructorParameters<typeof App>[1] = {
  signIn() {
    store.set({ phase: "login", signingIn: "browser", extraPassword: null, error: "" });
    void signIn(() => store.set({ extraPassword: store.current.extraPassword ? "wrong" : "wanted" })).then(
      (ok) => {
        if (ok) void connectSignedIn();
        else store.set({ signingIn: null });
      },
      (error) => store.set({ phase: "error", signingIn: null, error: message(error) }),
    );
  },
  giveUpSignIn: () => void giveUpSignIn(),
  async giveExtraPassword(password) {
    store.set({ extraPassword: "given" });
    await giveExtraPassword(password).catch(giveUpSignIn);
  },
  async signOut(mayLose) {
    app.stopAsking();
    app.commit();
    if (store.current.offline) await connect();
    stopTransfer();
    await saveAll();
    await backgroundDone();
    const homeless = homelessNotes(store.current).length;
    const isUnsaved = countUnsaved(store.current) > homeless;
    // (without the password of the lock there is no way to the notes, so what cannot be saved must not hold back the sign-out)
    if (isUnsaved && !store.current.locked) throw new Error(TEXT.signOutUnsaved);
    if ((isUnsaved || homeless) && !mayLose) throw new LossError(isUnsaved ? TEXT.signOutStuck : TEXT.signOutLost);
    await stopWidgets(true);
    try {
      await signOut();
    } catch (error) {
      await stopWidgets(false);
      throw error;
    }
    const left = await Promise.allSettled([forgetReminders(), forgetKept(), setKey(""), forgetLock(), forgetLast(), logHost.clear()]);
    const failed = left.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
    location.reload();
  },
  reload() {
    const { phase, vaultId, noteId, offline } = store.current;
    if (noteId) listAgain(noteId);
    if (phase === "error") store.set({ phase: "loading", error: "" });
    if (phase !== "ready" || offline) void start();
    else if (vaultId) void readVault(vaultId).then(saveAll);
    else void readAll();
  },
  chooseVault() {
    leaveNote();
    changeLast({ vault: null });
    store.set({ vaultId: null, folderId: null, noteId: null, selected: NOTHING_SELECTED, refreshing: false, error: "" });
  },
  showHome(showsVaults) {
    if (store.current.vaultId) actions.chooseVault();
    store.set({ showsVaults });
  },
  openVault(id) {
    const shareId = realId(id);
    if (store.current.vaultId === shareId) return lookIn(null);
    leaveNote();
    void showVault(shareId);
  },
  createVault: (name) => actions.openVault(addVault(name)),
  newNoteIn: (shareId) => writeInto(shareId, () => actions.newNote(null)),
  changeVault,
  dropVault(id) {
    for (const note of store.current.contents[id]?.notes ?? []) {
      saves.forget(note.id);
      waitingQueue.forget(note.id);
    }
    dropVault(id);
  },
  openFolder: lookIn,
  toggleFolder(id) {
    const folderId = realId(id);
    const expanded = new Set(store.current.expanded);
    if (!expanded.delete(folderId)) expanded.add(folderId);
    store.set({ expanded });
  },
  createFolder(parentId, name) {
    const { vaultId, expanded } = store.current;
    if (!vaultId || !mayWrite(vaultId)) return;
    addFolder(vaultId, parentId, name);
    if (parentId) store.set({ expanded: new Set([...expanded, realId(parentId)]) });
  },
  renameFolder(id, name) {
    keepLinks(findFolder(realId(id))?.shareId, () => nameFolder(id, name));
  },
  moveFolder(id, parentId) {
    keepLinks(findFolder(realId(id))?.shareId, () => moveFolder(id, parentId));
    store.set({ expanded: expandedTo(openContent(store.current).folders, realId(parentId)) });
  },
  deleteFolder(target) {
    const id = realId(target);
    const { notes, folders } = openContent(store.current);
    if (notes.some((note) => note.folderId === id) || folders.some((folder) => folder.parentId === id)) {
      notify("error", TEXT.folderHasNotes);
      return;
    }
    if (store.current.folderId === id) store.set({ folderId: findFolder(id)?.folder.parentId ?? null });
    dropFolder(id);
  },
  saveNow() {
    if (isResting()) return notify("error", TEXT.tooMany);
    void (store.current.offline ? connect() : saveAll());
  },
  retryNote(id) {
    if (isResting()) return notify("error", TEXT.tooMany);
    if (store.current.offline) return void connect();
    saves.touch(id);
    void saves.flush(id);
    void flushWaiting(id);
  },
  rehome(id, vault) {
    app.commit();
    rehome(id, vault);
  },
  clearUploads: () => store.set({ uploads: [] }),
  retryPlace: (id) => void retryPlace(realId(id)).then((isMade) => (isMade ? saveNotes() : undefined)),
  select: (ids) => store.set({ selected: new Set(ids) }),
  openNote(id, isOwnTab) {
    if (store.current.noteId === id) return;
    leaveNote();
    const note = findNote(store.current, id);
    if (note) showNote(note, store.current.tabs.includes(id) && leftWriting.has(id), isOwnTab);
  },
  newTab() {
    leaveNote();
    store.set({ noteId: null, selected: NOTHING_SELECTED });
  },
  closeTab(id) {
    store.batch(() => {
      const isOpen = id === store.current.noteId;
      const next = isOpen ? besideTab(tabNotes(store.current).map((note) => note.id), id) : null;
      if (isOpen) leaveNote();
      if (id) leftWriting.delete(id);
      store.set({ ...(id && { tabs: withoutTabs([id]) }), ...(isOpen && { noteId: null }) });
      if (next) actions.openNote(next);
    });
  },
  closeOtherTabs(id) {
    actions.openNote(id);
    store.set({ tabs: [id] });
  },
  stepTab(by) {
    const id = tabAfter(tabNotes(store.current).map((note) => note.id), store.current.noteId, by);
    if (id && store.current.vaultId) actions.openNote(id);
  },
  back() {
    const { vaultId, noteId } = store.current;
    if (!vaultId) return;
    if (noteId && !isPhone) {
      leaveNote();
      store.set({ noteId: null, tabs: withoutTabs([noteId]) });
    } else if (noteId) actions.openFolder(openNote(store.current)?.folderId ?? null);
    else if (openPath(store.current).length) actions.openFolder(openPath(store.current).at(-2)?.id ?? null);
    else actions.chooseVault();
  },
  newNote(folderId = store.current.folderId) {
    if (!isPlaceToWrite(store.current)) return askVault(TEXT.noteVault, () => actions.newNote(null));
    if (!isRead(store.current)) return;
    leaveNote();
    writeNote("", folderId);
  },
  newItem({ kind, fields }, folderId = store.current.folderId) {
    if (!mayWrite(store.current.vaultId)) return;
    if (!isRead(store.current)) return;
    leaveNote();
    writeNote("", folderId, { kind, fields });
  },
  noteFrom(text) {
    if (!fitsNote(text, "", MAX_ITEM_BYTES)) return notify("error", TEXT.doesNotFit);
    if (!isPlaceToWrite(store.current)) return askVault(TEXT.noteVault, () => actions.noteFrom(text));
    if (!isRead(store.current)) return;
    leaveNote();
    writeNote("", store.current.folderId);
    const { noteId } = store.current;
    if (noteId) actions.changeNote(noteId, { text });
  },
  dailyNote() {
    if (isPlaceToWrite(store.current)) return openDaily(() => true);
    const title = dailyTitle(new Date());
    const today = lastNotes(store.current, Infinity).find((note) => note.title.trim() === title && canWrite(store.current, note.shareId));
    if (!today) return askVault(TEXT.widgetVault, () => openDaily(() => true));
    showNote(today, true);
    app.startWriting();
  },
  setEditing(on) {
    if (!on) app.commit();
    else if (store.current.noteId && !mayChange(store.current.noteId)) return;
    if (store.current.noteId && store.current.editing !== on) store.set({ editing: on });
  },
  changeNote(id, change, before) {
    const note = findNote(store.current, id);
    if (!note || ((change.title ?? note.title) === note.title && (change.text ?? note.text) === note.text)) return;
    const known = note.known ?? (note.local ? undefined : [before ?? { title: note.title, text: note.text }]);
    patchNote(id, { ...change, known, local: note.local === "pending" ? "pending" : "dirty", modified: new Date().toISOString() });
    saves.touch(id);
  },
  renameNote(id, title) {
    const old = findNote(store.current, id)?.title;
    actions.changeNote(id, { title });
    if (old) actions.relink(id, old);
  },
  relink(id, old) {
    const note = findNote(store.current, id);
    const content = store.current.contents[note?.shareId ?? ""];
    if (!note || !content) return;
    app.commit();
    reroute(note.shareId, { ...content, notes: content.notes.map((one) => (one.id === id ? { ...one, title: old } : one)) });
  },
  openLink(target) {
    const from = openNote(store.current);
    if (!from) return;
    const linked = indexOf(openContent(store.current)).look(target, from.folderId);
    if (linked) {
      actions.openNote(linked.note.id);
      if (linked.heading) app.showHeading(linked.heading.slice(1));
    } else if (titleIn(target) && mayWrite(from.shareId)) {
      leaveNote();
      writeNote(titleIn(target), from.folderId);
    }
  },
  moveNotes(ids, target) {
    const folderId = realId(target);
    const moved = ids.filter((id) => (findNote(store.current, id) ?? { folderId }).folderId !== folderId);
    keepLinks(findNote(store.current, moved[0] ?? "")?.shareId, () => void putInFolder(moved, folderId));
    const { noteId, vaultId } = store.current;
    const { folders } = openContent(store.current);
    store.set({ selected: NOTHING_SELECTED, expanded: expandedTo(folders, folderId), ...(noteId && moved.includes(noteId) ? { folderId: folderWith(vaultId!, folderId) } : {}) });
  },
  trash(ids, lossy) {
    const { noteId } = store.current;
    if (noteId && ids.includes(noteId)) {
      app.commit();
      store.set({ noteId: null });
    }
    store.set({ selected: NOTHING_SELECTED, tabs: withoutTabs(ids) });
    void trashNotes(ids, lossy);
  },
  changeField(id, from, to) {
    app.commit();
    changeField(id, from, to);
  },
  writeField,
  pickFiles,
  letGo: ({ id }) => void closeOpened(id).catch(() => undefined),
  async attach(id, file, name) {
    app.commit();
    try {
      if (!canWrite(store.current, findNote(store.current, id)?.shareId ?? null)) throw new Error(TEXT.noPermission);
      await attach(id, file.id, name, file.size);
    } catch (error) {
      notify("error", `${TEXT.attachFailed} ${message(error)}`);
      throw error;
    }
  },
  async addPictures(id, pictures) {
    if (!mayChange(id)) return [];
    const note = findNote(store.current, id);
    const taken = note ? shownFiles(note, store.current.files[id]).list.map(({ name }) => name) : [];
    const named = pictures.flatMap((picture) => {
      const wanted = pastedName(picture.type, new Date());
      if (!wanted) return [];
      const name = freeName(wanted, taken);
      taken.push(name);
      return [{ name, picture }];
    });
    // (the mark is in the text before the note is sent, so the title and the text go once)
    queueMicrotask(() => void named.reduce((before, { name, picture }) => before.then(() => sendPicture(id, name, picture)), Promise.resolve()));
    return named.map(({ name }) => name);
  },
  detach(id, file) {
    detach(id, file);
    dropPicture(id, file.name);
    const note = findNote(store.current, id);
    const hasTwin = note && shownFiles(note, store.current.files[id]).list.some(({ id: other, name }) => other !== file.id && name.toLowerCase() === file.name.toLowerCase());
    if (!hasTwin) takeOutPicture(id, file.name);
  },
  pinNote(id) {
    app.commit();
    const note = findNote(store.current, id);
    if (note) pinNote(note);
  },
  pinVault(shareId) {
    const vault = store.current.vaults.find((one) => one.shareId === shareId);
    if (!vault) return;
    const isKnown = store.current.contents[shareId] ? Promise.resolve() : busy(TEXT.loadingNotes, () => readVault(shareId));
    void Promise.resolve(isKnown).then(
      () => pinVault(vault),
      (error) => notify("error", message(error)),
    );
  },
  openShare(id) {
    app.commit();
    const note = findNote(store.current, id);
    if (note && canShare(store.current, note.shareId)) openShare(app.menu, actions, note);
  },
  openWifiCode(id) {
    const note = findNote(store.current, id);
    if (note) openWifiCode(note);
  },
  sharing: {
    async read(id) {
      const { shareId, itemId } = findNote(store.current, id) ?? {};
      // (what Proton does not have yet is shared with nobody, and only looking does not save it)
      return shareId && itemId ? readShared(shareId, itemId) : { links: [], people: [] };
    },
    async createLink(id, expiresIn, maxReads) {
      const { shareId, itemId } = await sharedNote(id);
      return createLink(shareId, itemId, expiresIn, maxReads);
    },
    async deleteLink(id, linkId) {
      const { shareId, itemId } = await savedNote(id);
      await deleteLink(shareId, itemId, linkId);
    },
    async invite(id, email, role) {
      const { shareId, itemId } = await sharedNote(id);
      await invite(shareId, itemId, email, role);
    },
    async removePerson(id, person) {
      const { shareId, itemId } = await savedNote(id);
      await removePerson(shareId, itemId, person);
    },
    sendText,
  },
  async versions(id) {
    const { shareId, itemId, local, waiting } = await savedNote(id);
    // (a restored version takes the place of the text, which would then be nowhere)
    if (local) throw new Error(TEXT.saveFailed);
    if (waiting) await flushWaiting(id);
    return noteHistory(shareId, itemId);
  },
  openVersions(id) {
    app.commit();
    const note = findNote(store.current, id);
    if (note) app.openVersions(note);
  },
  restore(id, { title, text }, steps) {
    store.batch(() => {
      actions.changeNote(id, { ...(title.trim() && { title }), text });
      if (steps.length) restoreFields(id, steps);
    });
    notify("ok", TEXT.restored);
  },
  restoreField(id, step) {
    restoreFields(id, [step]);
    notify("ok", TEXT.fieldRestored);
  },
  openGraph() {
    app.commit();
    const { name = "" } = openVault(store.current) ?? {};
    openGraph(name, openContent(store.current), store.current.noteId, (id) => actions.openNote(id));
  },
  importNotes: () => void openImport(app.menu, store.current.vaults.filter(({ access }) => access !== "view"), (shareId) => actions.openVault(shareId), (error) => notify("error", message(error))),
  exportNotes() {
    app.commit();
    const vault = openVault(store.current);
    if (vault) openExport(app.menu, vault);
  },
  readFile: (note, file) => readOne(note, file.id),
  saveFile({ shareId, itemId }, file: Attachment) {
    if (itemId) void savePlace(() => saveFile(store.current.account?.id ?? "", shareId, itemId, file));
  },
  openOther: () => openOther(async () => (await pickFiles(false))[0] ?? null),
  changeLanguage(language) {
    if (isTransferring()) return notify("error", TEXT.transferRuns);
    app.commit();
    void keepNow().then((isKept) => {
      if (!isKept && countUnsaved(store.current)) {
        notify("error", `${TEXT.keepFailed} ${store.current.keepError}`);
        return;
      }
      changeSettings({ language });
      reopenSettings();
      location.reload();
    });
  },
  openSettings: (onClose) => app.openSettings(onClose),
  openAssistantRights: () => app.openAssistantRights(),
  hands: createHands({ commit: () => app.commit(), changeNote: (id, change) => actions.changeNote(id, change) }),
  openSync: () => app.openSync(),
  redraw: () => store.set({}),
  copy(text) {
    void navigator.clipboard.writeText(text).then(
      () => notify("ok", TEXT.copied),
      () => notify("error", TEXT.clipboardFailed),
    );
  },
  copySecret(text) {
    void copySecret(text).then(
      () => notify("ok", TEXT.secretCopied),
      (error) => notify("error", message(error)),
    );
  },
};

applyLook();
document.documentElement.classList.toggle("is-phone", isPhone);
document.documentElement.lang = settings().language;
const app = new App(document.querySelector<HTMLElement>("#app")!, actions);
showCutNames();
const errands = new Errands({
  clear: () => app.clear(),
  search: () => app.search("all"),
  ask: (question, choices) => app.choose(question, choices),
  writeDaily: (shareId, folderId) => void openDailyIn(shareId, folderId),
  pickNote: (question, run) => app.pickNote(question, run),
  openNote: (id) => actions.openNote(id),
  openVault: (shareId) => actions.openVault(shareId),
  newNote: (shareId) => actions.newNoteIn(shareId),
});
watchWidgets();

if (isPhone) {
  // (for the reminders, and for what is saved after the app was left; Android asks twice at most)
  let wasAsked = false;
  store.subscribe(({ phase }) => {
    if (phase !== "ready" || wasAsked) return;
    wasAsked = true;
    whenUnlocked(() => void mayNotify().catch(() => undefined));
  });
}

if (IS_WINDOWS) watchTray({ before: () => app.finishTitle(), newNote: () => actions.newNote(null) });
watchLock({ before: () => app.commit(), cover: (on) => app.cover(on), ask: () => app.askUnlock() });

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") {
    if (isPhone) {
      catchUp();
      whenUnlocked(() => openOther(takeOpened));
      void errands.take();
    }
    return;
  }
  app.finishTitle();
  void saveAway();
});

followLook();
followKeys();
followPress();
void followBack(() => app.stepBack());
if (inApp() && !isPhone) {
  windowControls.beforeClose(async () => {
    app.finishTitle();
    const isKept = await keepNow();
    if (performance.now() - refusedAt < CLOSE_AGAIN_MS) return true;
    const canStop = isKept && !wouldBeCutOff();
    const finish = async (): Promise<void> => void (await Promise.race([Promise.all([saves.flushAll(), waitingQueue.flushAll(), backgroundDone()]), new Promise((resolve) => setTimeout(resolve, canStop ? CLOSE_WAIT_MS.kept : CLOSE_WAIT_MS.lost))]));
    await (canStop ? finish() : busy(TEXT.closing, finish));
    const isCutOff = wouldBeCutOff();
    const isSafe = !isCutOff && ((await keepNow()) || !countUnsaved(store.current));
    if (isSafe) return true;
    refusedAt = performance.now();
    const why = isCutOff ? TEXT.closeCutOff : TEXT.closeUnsaved;
    if (store.current.locked) app.tellLocked(why);
    else notify("error", why);
    return false;
  });
}

watchReminders((noteId) => {
  app.clear();
  actions.openNote(noteId);
});
watchPictures(() => store.current.noteId);
watchForLog();
store.subscribe((state) => app.render(state));
store.subscribe((state) => {
  if (!isPhone && state.phase === "ready" && state.tabs !== last().tabs) changeLast({ tabs: state.tabs });
});
store.subscribe(() =>
  queueMicrotask(() => {
    const note = openNote(store.current);
    if (note) loadFiles(note);
  }),
);
startLock();
watchConnection();
void readKeyState();
void start();
setTimeout(() => app.render(store.current), SLOW_START_MS);
whenUnlocked(() => openOther(takeOpened));
void errands.take();
