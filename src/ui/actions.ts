import type { Hands } from "../assistant/worker";
import type { PickedFile } from "../pass/api";
import type { Person, Role, SecureLink, Shared } from "../pass/sharing";
import type { Template } from "./kinds";
import type { FieldStep } from "../pass/history";
import type { Attachment, ExtraField, History, Note, NoteVersion, VaultChange } from "../pass/model";
import type { Language } from "../settings";

/** What can be done to share an item, which is saved first when Proton does not have all of it. */
export interface Sharing {
  read(id: string): Promise<Shared>;
  createLink(id: string, expiresIn: number, maxReads: number | null): Promise<SecureLink>;
  deleteLink(id: string, linkId: string): Promise<void>;
  invite(id: string, email: string, role: Role): Promise<void>;
  removePerson(id: string, person: Person): Promise<void>;
  /** On a phone: offers a text to the other apps. */
  sendText(text: string): Promise<void>;
}

/** What the window can ask for; `src/main.ts` does it. The ones that give a promise fail with a message for the screen. */
export interface Actions {
  signIn(): void;
  giveUpSignIn(): void;
  giveExtraPassword(password: string): Promise<void>;
  /** Refuses while something is not in Proton. A note whose vault is gone can never get there: with `mayLose` it is given up. */
  signOut(mayLose: boolean): Promise<void>;
  reload(): void;
  chooseVault(): void;
  /** On a phone: opens the first page, or the one with all vaults. */
  showHome(showsVaults: boolean): void;
  openVault(shareId: string): void;
  /** Makes a vault, shown and opened at once. */
  createVault(name: string): void;
  /** Opens a vault and starts a new note at its top. */
  newNoteIn(shareId: string): void;
  /** Gives a vault another name, icon or colour, shown at once. One Proton refused is tried again. */
  changeVault(shareId: string, change: VaultChange): void;
  /** Takes a vault Proton refused off this computer, with everything in it. */
  dropVault(shareId: string): void;
  openFolder(folderId: string | null): void;
  toggleFolder(folderId: string): void;
  createFolder(parentId: string | null, name: string): void;
  renameFolder(folderId: string, name: string): void;
  /** Puts a folder with everything in it into another one, or at the top of the vault. */
  moveFolder(folderId: string, parentId: string | null): void;
  deleteFolder(folderId: string): void;
  /** Sends what waits to Proton now. */
  saveNow(): void;
  /** Tries what was refused of a note again. */
  retryNote(id: string): void;
  /** Puts a note whose vault is gone into another vault. */
  rehome(id: string, shareId: string): void;
  /** Empties the list of what reached Proton from here. */
  clearUploads(): void;
  /** Tries a vault or folder Proton refused again. */
  retryPlace(id: string): void;
  /** Selects these notes in the sidebar, and only these. */
  select(ids: readonly string[]): void;
  /** Opens a note in the open tab, or in one of its own; one that has a tab already opens there. */
  openNote(id: string, isOwnTab?: boolean): void;
  /** Opens an empty tab, which the next note takes. */
  newTab(): void;
  /** Closes the tab of a note, or the empty one. */
  closeTab(id: string | null): void;
  closeOtherTabs(id: string): void;
  /** Goes to the tab after or before the open one. */
  stepTab(by: 1 | -1): void;
  /** One step up: from the note to its folder, from the folder to the one above, from the vault to the vaults. */
  back(): void;
  newNote(folderId?: string | null): void;
  /** A new item of another kind than a note. */
  newItem(template: Template, folderId?: string | null): void;
  /** Makes a new note with this text in the open folder. */
  noteFrom(text: string): void;
  dailyNote(): void;
  setEditing(on: boolean): void;
  /** `before` is the text the change was made on, when a newer one may have arrived while it was typed. */
  changeNote(id: string, change: { title?: string; text?: string }, before?: { title: string; text: string }): void;
  /** Gives a note another title, and the links to it too. */
  renameNote(id: string, title: string): void;
  /** Changes the links to a note that had another title. */
  relink(id: string, old: string): void;
  /** Opens the note a link of the open note means; one that is not there yet is started. */
  openLink(target: string): void;
  moveNotes(ids: readonly string[], folderId: string | null): void;
  /** Moves notes to the trash; `lossy` when changes that cannot be saved may be lost. */
  trash(ids: readonly string[], lossy?: boolean): void;
  /** Adds a field without `from`, deletes one without `to`, or gives it another name or value. It shows at once. */
  changeField(id: string, from: ExtraField | null, to: ExtraField | null): void;
  /** Takes over what is typed in a field, a new one without `from`; Proton gets it once the typing rests or the note is left. */
  writeField(id: string, from: ExtraField | null, to: ExtraField): void;
  /** Asks for a file to attach; null when nothing was chosen. */
  pickFiles(): Promise<PickedFile[]>;
  /** A chosen file is not needed any more: the copy a phone made of it goes. */
  letGo(file: PickedFile): void;
  /** Attaches a chosen file under this name; done when it is kept on this device. */
  attach(id: string, file: PickedFile, name: string): Promise<void>;
  /** Attaches pictures from the clipboard in the background; the names they get come at once. */
  addPictures(id: string, pictures: readonly File[]): Promise<string[]>;
  /** Deletes an attached file, for good. */
  detach(id: string, file: Attachment): void;
  openShare(id: string): void;
  /** Puts a note or a vault on the home screen of the phone. */
  pinNote(id: string): void;
  pinVault(shareId: string): void;
  openWifiCode(id: string): void;
  sharing: Sharing;
  /** The older versions of a note. */
  versions(id: string): Promise<History>;
  openVersions(id: string): void;
  /** Puts an older version in the place of what the note is now, with the steps that bring its fields back; what was there stays among the versions. */
  restore(id: string, version: NoteVersion, steps: readonly FieldStep[]): void;
  /** Brings one field of an older version back. */
  restoreField(id: string, step: FieldStep): void;
  /** Shows the notes of the open vault and the links between them. */
  openGraph(): void;
  /** Takes the notes of a folder on this computer over into a vault. */
  importNotes(): void;
  /** Writes the notes of the open vault to a folder on this computer. */
  exportNotes(): void;
  readFile(note: Note, file: Attachment): Promise<Uint8Array<ArrayBuffer>>;
  saveFile(note: Note, file: Attachment): void;
  /** Asks for a file from outside and shows it; nothing of it goes anywhere. */
  openOther(): void;
  copy(text: string): void;
  /** Copies a hidden value or a code, which does not stay on the clipboard. */
  copySecret(text: string): void;
  /** Draws the window again after a setting changed. */
  redraw(): void;
  /** Shows the settings over the window; `onClose` runs when they are left. */
  openSettings(onClose?: () => void): void;
  /** Opens the page about what the assistant may do. */
  openAssistantRights(): void;
  /** Works in the notes for the assistant. */
  hands: Hands;
  /** Shows what waits to be saved and what reached Proton. */
  openSync(): void;
  /** Loads the window again in another language, unless something unsaved could be lost by it. */
  changeLanguage(language: Language): void;
}
