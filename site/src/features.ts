import type { Picture } from "./picture";

type System = "both" | "desktop" | "android";

export interface Feature {
  name: string;
  detail: string;
  on: System;
}

export interface Group {
  id: string;
  title: string;
  lead: string;
  pictures: Picture[];
  steps?: string[];
  features: Feature[];
}

const both = (name: string, detail: string): Feature => ({ name, detail, on: "both" });
const desktop = (name: string, detail: string): Feature => ({ name, detail, on: "desktop" });
const android = (name: string, detail: string): Feature => ({ name, detail, on: "android" });

const phone = (name: string, alt: string): Picture => ({ name: `phone-${name}`, width: 720, height: 1528, alt: `${alt} on Android` });
const screen = (name: string, alt: string): Picture => ({ name, width: 1880, height: 1240, alt: `${alt} on desktop` });
const pair = (onPhone: string, onDesktop: string, alt: string): Picture[] => [phone(onPhone, alt), screen(onDesktop, alt)];

/** From the sign-in to the second device. */
export const way: string[] = [
  "Sign in with your Proton account in the browser. Notes never sees your Proton password.",
  "Pick a vault. Notes shows the notes in it, not your logins or cards.",
  "Write. Every change is encrypted and saved on your device immediately.",
  "Changes sync to Proton 30 seconds after you stop typing, or when you leave the note or close the app.",
  "Open the same notes on your other devices, in Notes or in Proton Pass.",
];

export const groups: Group[] = [
  {
    id: "writing",
    title: "Writing",
    lead: "A Markdown editor that shows the formatting while you type.",
    pictures: pair("writing", "writing", "A formatted note"),
    features: [
      both("Formatting", "Headings, bold, italic, underline, strikethrough, lists, quotes, code and highlighting"),
      both("Formatting bar", "Above selected text on desktop, and above the keyboard on Android"),
      both("Quick menu", "Type / to add a heading, list, table, date, reminder, field or file"),
      both("Checklists", "Tick items off without switching to edit mode"),
      both("Tables", "Add and delete rows and columns from the menu. On desktop, Tab and Enter move between cells"),
      both("Images", "Paste an image or show an attached one in the text"),
      both("Daily note", "Creates or opens a note with today's date as its title"),
      both("Reading mode", "Prevents accidental edits. On desktop, switch with Ctrl+E or a double click"),
      desktop("Tabs", "Keep several notes open and switch between them"),
      desktop("Text width", "Narrow, medium or full, chosen in the settings"),
      both("Look and language", "Light or dark. In English, German, Spanish, French, Hungarian, Dutch and Polish"),
      both("Character count", "Appears when you get close to Proton's limit of 25,000 characters"),
    ],
  },
  {
    id: "links",
    title: "Links and version history",
    lead: "Connect notes with [[links]] and go back to earlier versions.",
    pictures: pair("graph", "graph", "The graph of a vault"),
    features: [
      both("Note links", "Type @ or [[ and pick a note. Links to missing notes create them when opened"),
      both("Web links", "Type or paste an address, or paste it over selected text. Links open in your browser"),
      both("Backlinks", "Every note lists the notes that link to it"),
      both("Automatic updates", "Links stay correct when you rename or move a note or folder"),
      both("Graph", "All notes in a vault and the links between them"),
      both("Version history", "See what changed and when. Restore a whole version, or a single deleted field"),
    ],
  },
  {
    id: "folders",
    title: "Vaults and folders",
    lead: "The same vaults and folders as in Proton Pass, with their icons and colours.",
    pictures: pair("folder", "folder", "Vaults and folders"),
    features: [
      both("Vaults", "Create and rename vaults, and change their icon and colour. Sort the list or hide empty vaults"),
      both("Shared vaults", "Vaults you can only view are marked, and you cannot change anything in them"),
      both("Folders", "Create, rename and move folders and subfolders, or delete empty ones, from the menu of a folder"),
      desktop("Drag and drop", "Drag notes and folders into another folder"),
      both("Multi-select", "Move or delete several notes at once"),
      both("Home page", "Your recent notes and all vaults"),
      both("Previews", "The list shows how each note starts. You can turn this off in the settings"),
      both("Sorting", "By last change, creation date or title"),
      android("Date groups", "Notes grouped by today, yesterday, last 7 days, last 30 days and month"),
      both("Trash", "Deleted notes go to the trash in Proton Pass and can be restored there"),
    ],
  },
  {
    id: "search",
    title: "Search",
    lead: "Search every vault at once, also offline.",
    pictures: pair("search", "find", "Search results"),
    features: [
      both("All notes", "Matches in titles come first, then matches in the text with a preview"),
      both("In a note", "Find a word in the open note. On Android, every match is highlighted"),
      desktop("Filters", "Search everything, titles, content or the open note"),
    ],
  },
  {
    id: "fields",
    title: "Fields and attachments",
    lead: "Keep passwords, codes and files next to the note they belong to.",
    pictures: pair("fields", "fields", "A note with a hidden password and a two-factor code"),
    features: [
      both("Hidden fields", "Passwords and PINs stay masked until you reveal them"),
      both("Two-factor codes", "Add a TOTP key and the current code shows in the note"),
      both("Sections", "Add more texts under a note, each with its own title, and edit them in place"),
      both("Dates", "For expiry dates, appointments and similar details"),
      both("Other items", "Turn on API credentials, databases, servers, SSH keys and Wi-Fi networks in the settings to see and edit them with your notes"),
      both("Safe copying", "The clipboard is cleared about a minute after you copy a secret"),
      both("Wi-Fi QR code", "Show a saved network as a QR code and join it with a phone camera"),
      both("Attachments", "Add several files at once, up to 100 MB each. Requires a paid Proton plan"),
      both("File preview", "Images, PDF, text, audio and video open in the app. An encrypted copy makes them open faster next time"),
      both("Other files", "Open a file from your device without uploading it. On Android, also from another app with Open with"),
    ],
  },
  {
    id: "sharing",
    title: "Sharing",
    lead: "Share a note or another item through Proton, from its menu.",
    pictures: pair("share", "share", "Sharing a note"),
    features: [
      both("Secure link", "Opens in any browser, without a Proton account. Expires after 1 hour to 30 days"),
      both("View limit", "Set how many times a link can be opened"),
      both("People", "Invite someone by email to view or edit the item in Proton Pass"),
      both("Manage access", "See all links and people, and remove them at any time"),
      android("Send as text", "Send the title and text to another app"),
    ],
  },
  {
    id: "saving",
    title: "Sync and offline",
    lead: "Changes are stored on your device first and synced to Proton in the background.",
    pictures: pair("sync", "sync", "The Sync page"),
    features: [
      both("Automatic saving", "Unsaved changes survive a restart and are uploaded the next time you are online"),
      both("Offline mode", "Read, edit and create notes and folders without a connection"),
      both("Sync page", "Shows pending and failed changes, and the last 200 changes saved to Proton"),
      both("Conflicts", "If a note or a section was edited on two devices, both versions are kept"),
      both("Refresh", "Opening a vault checks for changes. Refresh reads the open vault again, or all of them on the home page"),
    ],
  },
  {
    id: "widgets",
    title: "Reminders and widgets",
    lead: "Get a notification at a set time, and keep notes on your home screen.",
    pictures: [{ name: "widget", width: 720, height: 1153, alt: "Widgets with a note, the search and a vault on an Android home screen" }],
    features: [
      both("Reminders", "Type /reminder and a time such as \"tomorrow 9\", or select a date in the text. On Linux, Notes has to be running"),
      both("Reminder notifications", "Open the note or remind you again in 10 minutes. They show only the time. You can allow the text in the settings, but not with app lock on"),
      android("Note widget", "A note on your home screen. Tick its to-dos without opening the app"),
      android("Vault widget", "The latest notes of a vault, and a button for a new one"),
      android("Search widget", "Search and daily note. Each widget can use its own vault and folder"),
      android("Widgets with app lock", "Note and vault widgets only show names while app lock is on, unless you allow more"),
      android("Saving notification", "Shows when changes are still being saved after you leave the app"),
      desktop("System tray", "On Windows, the close button can keep Notes beside the clock, where it finishes saving and then sleeps"),
    ],
  },
  {
    id: "import",
    title: "Import and export",
    lead: "Import an Obsidian vault or any folder of Markdown files, and export back to Markdown. Import is in beta.",
    pictures: [{ name: "import", width: 2120, height: 1400, alt: "The import dialog on desktop" }],
    steps: [
      "Click Import notes and choose a folder. The original files are not changed.",
      "Select the folders and file types to import, and how to handle notes over 25,000 characters.",
      "Choose a vault or create a new one, check the preview, then start the import. It can continue in the background.",
      "Check the result. Failed items are listed with the reason. If the import was interrupted, run it again: notes that were already imported are skipped.",
    ],
    features: [
      desktop("Notes and folders", "Text, folder structure, links and dates are kept"),
      desktop("Choose what to import", "Pick folders and file types: images, videos and audio, PDF, other files"),
      desktop("Images and files", "Imported if a note links to them, up to 100 MB each. Other files can be added to one note per folder"),
      desktop("Long notes", "Notes over 25,000 characters can be split at their headings, into as few notes as possible or one per heading"),
      desktop("Obsidian features", "Plugins, canvas and embedded notes are not supported. Properties are kept as a code block"),
      desktop("Export", "Saves a vault as Markdown files with folders, images and attachments. Hidden fields and TOTP keys are not exported"),
    ],
  },
  {
    id: "assistant",
    title: "Assistant",
    lead: "Optional. Off until you turn it on.",
    pictures: pair("assistant", "assistant", "An answer with links to its sources"),
    features: [
      both("Lumo", "Proton's AI assistant, with your own API key. Usage is billed by Proton"),
      both("Your own model", "Ollama, LM Studio or any OpenAI-compatible server, on your computer, in your network or over Tailscale"),
      both("Ask about a note", "Send a note, a selection or a file. Hidden fields and codes are never sent"),
      both("Works in your notes", "Let it search, create, edit or move notes. Each permission is off until you turn it on, and you choose the vaults. Without them it can only suggest a new note, which you confirm"),
      both("Links to your notes", "Answers list their sources. Click one to open the note at that part"),
      both("Asks first", "Always, only for existing notes, or never. You can undo its changes to notes, and it cannot delete or share any"),
      both("Use the answer", "Insert it, replace the selection, or save it as a new note"),
      both("@lumo", "Type it in a note to write there with the assistant"),
    ],
  },
  {
    id: "security",
    title: "Privacy and security",
    lead: "No ads, no tracking, and no server between you and Proton.",
    pictures: pair("access", "access", "The page with permissions and data"),
    features: [
      both("End-to-end encryption", "Notes are encrypted on your device by pass-cli, Proton's own command line tool"),
      both("Encrypted local copy", "Notes, titles, vault names and waiting attachments are all encrypted. Hidden fields are only stored until they are synced"),
      both("App lock", "Windows Hello, your phone's screen lock, or a password on Linux"),
      both("Sign out", "Deletes all notes and keys from the device. Your notes stay in Proton"),
      both("Permissions and data", "A page in the settings shows what the app reads, writes and connects to"),
      both("Storage", "All files are in one folder. A page in the settings shows what is in it and how big it is"),
      both("Log", "Save or copy a log when something goes wrong. It contains no names, note text or email addresses"),
      both("Updates", "Notes checks for a new version only when you ask, and never installs one by itself"),
      both("Open source", "All code is on GitHub under the GPL-3.0"),
    ],
  },
];

/** The limits: what, how much, and what happens there. */
export const limits: [what: string, limit: string, then: string][] = [
  ["Note length", "25,000 characters", "Same as in Proton Pass. Longer notes can be split during import"],
  ["Note with its fields", "About 40 KB", "Proton's limit for one item: the title, text and fields together. Accented letters count as two"],
  ["Titles and names", "200 characters", "Applies to notes, vaults, folders and fields"],
  ["Field value", "25,000 characters", "For each text or hidden field, within the 40 KB of the note"],
  ["Attachments", "100 MB per file", "Requires a paid Proton plan and counts towards your storage"],
  ["Folders", "1,000 per vault, 50 per folder", "Requires a paid Proton plan"],
  ["Import", "20,000 files at once", "Import larger folders in parts"],
];

/** What Notes does not do, so that nobody looks for it. */
export const missing: string[] = [
  "There is no iOS or macOS app.",
  "Logins, cards, aliases and identities are not shown.",
  "A single note that someone shares with you opens in Proton Pass, not in Notes. Notes in a shared vault do appear.",
  "Vaults can only be shared or deleted in Proton Pass. Deleting one would also delete its logins.",
  "Changing the name or icon of a vault, renaming, moving and deleting folders, deleting notes, and opening earlier versions or attachments you have not viewed yet require a connection.",
  "Earlier versions do not include attachments.",
  "Import and export are only available on desktop.",
];

/** What the app says when something goes wrong, in its own words (`src/languages/en.ts`). */
export const messages: [says: string, why: string, then: string][] = [
  ["No connection", "Proton cannot be reached", "You can keep working offline. Notes reconnects and syncs automatically"],
  ["Too many requests to Proton. Try again in a few minutes.", "Proton limits how many requests an account can send", "Syncing pauses for five minutes, then continues. An import pauses for five minutes or longer, then continues more slowly"],
  ["You have been signed out. Refresh to sign in again.", "Your session expired or was ended in your Proton account", "Unsaved changes stay on your device and sync after you sign in again"],
  ["Your Proton plan does not include pass-cli, which Notes needs.", "Proton only offers pass-cli on some plans", "You cannot use Notes with this account"],
  ["You have read-only access to this vault.", "The vault was shared with you without permission to edit", "Move your changes to another vault on the Sync page"],
  ["You have reached the limit of your Proton plan.", "Your storage or another plan limit is full", "Unsaved items stay on your device. Free up space and try again"],
  ["Attachments are not included in your Proton plan.", "Proton only allows attachments on paid plans", "The file stays on your device until you remove it"],
  ["Your Proton plan does not allow more vaults.", "You reached the vault limit of your plan", "The new vault stays on your device. You can move its notes to another vault"],
  ["Folders are not included in your Proton plan.", "Proton only allows folders on paid plans", "You can still use notes and vaults"],
  ["Upload failed. The connection was interrupted or too slow.", "The file could not be uploaded in time", "Notes tries again later. An import skips the file and lists it at the end"],
  ["Could not load these vaults:", "Proton returned an error for them", "You still see the last synced version. Open the vault to try again"],
  ["Not enough space on this device.", "The disk is full", "Changes are still saved to Proton, but not on your device"],
  ["This note was deleted on another device. Your changes were saved as a new note:", "The note was in the trash when your changes were synced", "The new note has your text and fields. Attachments stay with the original in the trash"],
  ["This note is too long for Proton. Split it into two.", "The note and its fields are over 40 KB", "Your text stays on your device"],
  ["This note was also edited on another device. The other version was saved as a separate note:", "The note was edited on two devices before they synced", "Both versions are kept"],
  ["This section was also changed on another device. Your version was saved as:", "A section of a note was edited on two devices before they synced", "Both are in the note, yours with a number after its title"],
  ["The local copy could not be read. It was set aside and a new one was created.", "The encrypted file is damaged or its key is missing", "Your notes are downloaded from Proton again. Changes that were not synced remain in the old file"],
  ["No keyring found. Install or unlock GNOME Keyring or KWallet, then try again.", "On Linux, the encryption key is stored in the keyring", "Notes does not store anything without encryption"],
];
