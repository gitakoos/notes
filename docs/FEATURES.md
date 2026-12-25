# Features

## Now

- Sign in to Proton Pass in the browser; the page says what it is waiting for: the browser, Proton or the vaults. Sign out after a confirmation, only when every note is in Proton.
- Choose the vault to write in, or make a new one. The page has a search, a filter (only the vaults with notes, or all) and an order (name, last used, number of notes). A vault Proton refused can be renamed, tried again or deleted there. The last one opens next time. All vaults are read in the background; the first time the page shows how many are done, and the list keeps its order until all are.
- The vault button lists the five vaults used last.
- Folders and subfolders as a tree and on the panel, with the names typed in place: make, rename, move, delete (only an empty one, because Proton has no trash for folders). Folders can be as deep as Proton allows.
- The path above every folder and note; each step can be clicked, the arrow or Alt+Left goes one step up. Under the pointer the arrow and the last name list every place above, up to the vaults.
- New note (Ctrl+N) in the open folder. An empty one is not saved; one without a title gets its first line.
- Daily note (Ctrl+D): opens the note titled with today's date (`2026-12-22`), or starts it in the open folder.
- Reading and writing (Ctrl+E, a double click, or the one button that shows the mode). While writing, only the part at the cursor shows its signs.
- Highlight, bold, italic, underline, strike, code, code block, quote, list, headings, a line across.
- Tasks to tick, while reading too.
- Tables: Tab and Enter go from cell to cell, the right-click menu has the rows and columns.
- `[[` offers the notes and links to one. A click opens it, or starts it when it is not there yet. A new title of a note is written into the links to it. Under a note stand the notes that link to it.
- A graph of the notes and their links, for a vault.
- Pictures in the text: paste one, or put in an attached one with `![[name]]`.
- The earlier versions of a note, as Proton keeps them: look at one, copy it, or restore it.
- Import of a folder of Markdown files, such as an Obsidian vault, with its folders, links, pictures and dates. Export of a vault to Markdown files. Both on a computer.
- The text stays plain Markdown, so Proton's own apps show it too, with the marks as characters.
- Rename, move to another folder, move to the Proton Pass trash: from the quick icons, the right click or the menu of the note.
- Select several notes in the sidebar (Ctrl or Shift with a click), drag them to a folder, or move or trash them together. Delete works on the keyboard.
- A folder dragged onto another one goes into it with everything in it, and onto an empty part of the list to the top of the vault; it cannot go into itself. A closed folder opens when something is held over it. "Move" in its menu does the same.
- Deleting always asks first: a note, several notes, a folder, a refused vault.
- The notes stand by when they were changed or made or by their title, both ways, in the sidebar and in a folder's list.
- New vaults and folders, renames and moves show at once and go to Proton in the background. A new vault or folder that is refused stays with a red dot and can be tried again; a refused rename or move goes back to what it was.
- Extra fields: text, hidden, one-time code (TOTP) with its live code. New ones can be added, and each can be renamed, changed or deleted in its place, without a new note; a click shows a hidden value or copies a code.
- Attached files: attach, with a name typed before, or take one off; open pictures, PDF, text, sound and video inside the app, under one bar with what can be done with the file; save where the user says. Other kinds, programs too, are only saved, never opened.
- Open a file from outside, only to look at it: Ctrl+O or the bottom bar, on a phone the account menu or "open with" in another app. Its menu can save a copy, attach it to the open note or start a new note with it; until then nothing of it goes to Proton. A PDF protected by a password asks for it.
- A file dropped on an open note is attached to it under its own name; several go one after the other.
- The assistant, off until it is set up: Proton's Lumo with the user's own API key, or a model on this computer (Ollama, LM Studio or another OpenAI-compatible program).
  - Ctrl+J, the row at the bottom of the sidebar, the bar over a selected text or the right click opens a small window about the selection or the open note; text files and pictures can be added. The answer can replace the selection, go into the note, become a new note or be copied.
  - `@lumo` typed in a note, or the right click, puts a pill there: what is asked in it is written in its place. Its files can be attached to the note too.
- A copied hidden value or code does not get into the clipboard history and is taken off after a minute.
- Search window (Ctrl+K) over all vaults: titles first, then the texts with the line that has the word. The filter beside the field, or Tab, chooses where to look. Ctrl+F looks in the open note and jumps to the match.
- Saving 30 s after the last change, and at once when the note is left or the window is closed. The bottom bar shows where saving stands. On closing, the window waits until the notes are in Proton, up to 4 seconds; what is left is in the encrypted copy and goes at the next start. For a file, a field, a deletion or a change of a folder on its way, which would stay half done, it waits up to 20 seconds, then asks to be closed once more.
- Sync, from the bottom bar or the settings, on a phone from the account: what waits and why it was refused, with "try again", and "Move" for a note in a vault that can only be read, then the last 200 changes that reached Proton from this device, with their time. A note whose vault was deleted elsewhere before it was saved can be put into another vault there.
- Without a connection the title bar says so, with the number of notes that wait. All notes can be read and written, and new notes, folders and vaults can be made; they are on this computer, encrypted, and go to Proton when it can be reached again. Attached files, hidden values and one-time codes need a connection.
- A note changed here and on another device keeps both texts: the other one becomes a note beside it, with "from another device" in its title.
- Settings, a page of their own: theme (system, dark, light), language (English, German, Spanish, French, Hungarian, Dutch, Polish; at first the one of the system), whether the vault page has only the vaults with notes, the assistant, whether a folder's list shows the start of each note (off at first, since a note can hold something secret). Under them "What the app can access" says what it reads, writes and keeps, and what it talks to. About has the version, the check for a new one, akoos.eu, the website, the source code, and the licence of the app and of every program in it, with a search.

- App lock, off at first: Windows Hello, on a phone its screen lock, on Linux a password of the app. It asks at the start and after 1, 5, 15 or 60 minutes without use, on a phone after it was left for that long, or as soon as the app is minimized or left. Turning it off asks first. A forgotten password on Linux can only be got around by signing out, after what waits is saved.
- "Check for updates" asks GitHub for the newest version and opens its page. Nothing is downloaded or installed by itself.

## On a phone

- The first page has the four notes opened or changed last, then the vaults. The bar at the bottom has this page, the search, today's note, the assistant when it is on, and the account with refresh, sync, opening a file, settings and sign-out.
- A button over the bar starts a new note. On the first page it asks which vault gets it, and so does today's note when there is none yet.
- The notes of a folder stand in groups by date: today, yesterday, the last 7 and 30 days, then months and years. Pulling the list down reads it again.
- In a vault or a folder the bar at the top has its name, and "…" beside it a new folder, the order of the list, and showing or hiding the start of the notes. The vault page has a new vault, the order, and showing or hiding the empty vaults there.
- The search fills the screen: the last eight notes without a word, and with one the vaults, titles and texts that have it in one list.
- A widget for the home screen with the search and today's note. The search opens with the keyboard up. Today's note is the one in the vault and folder chosen for that widget; it asks at the first tap, and from Android 12 the widget's settings (a long press) change it. On an older Android, remove the widget and add it again. Every widget has its own place.
- "Search in this note" takes the place of the path: it marks every match, counts them and steps between them.
- A long press on a row opens its menu from the bottom. Android's back closes what is open, then goes one step up; the arrow and the name at the top list where to go.
- While a note is written, undo and the marks stand above the keyboard. Without a selection a mark goes on the word at the cursor, a list or a quote on its line. Copy and paste are in Android's own menu.
- "Select" in the menu of a note chooses several, to move or trash them together.
- No dragging; "Move" does it.

## Limits of Proton

- The colour and the icon of a vault are not shown, because `pass-cli` does not give them.
- An attached file cannot be renamed; its name can be chosen only when it is attached.
- A note can be 1 MB, a title or a name 500 characters.
- What the plan allows (vaults, storage for files) is decided by Proton; its answer is shown.

## Limits of the app

- Obsidian's plugins, canvas and embedded notes are not shown as there; their text stays in the note.
- Notes are not `.md` files on the disk: they are in Proton Pass, and the export makes files of them.
- The assistant reads text files and pictures, not PDF. Proton's API is for some of its plans and is paid by use; a wrong key shows when it is saved.
- A file up to 100 MB is shown, a text up to its first 1 MB; larger ones can be saved.
- On Linux a file cannot be dropped on the window, only chosen: the package sees no files but the chosen ones.

## Never

- Storing a password or a hidden value, or a note, the Lumo key or the session unencrypted.
- Sending anything to a language model without a question from the user, or to any address but Proton's and this computer's.

## Pictures

![The search window over all vaults](images/search.png)
![The first page, a note, and a note with a hidden value and a one-time code on a phone](images/phones.png)
