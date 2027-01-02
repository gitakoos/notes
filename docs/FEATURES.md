# Features

## Now

- Sign in to Proton Pass in the browser; the page says what it is waiting for: the browser, Proton or the vaults. An account with an extra password for Proton Pass is asked for it there, up to three times. Sign out after a confirmation, only when every note is in Proton. Notes whose vault is gone from Proton can never get there, so they are given up when asked once more, and so is everything unsaved from the page of the app lock.
- A home page with the notes opened or changed last and the vaults, on a computer beside the sidebar. The vaults have an order (name, last used, number of notes) and a filter (only the ones with notes, or all); with more than twelve there is a search. A vault Proton refused can be renamed, tried again or deleted there. The last vault opens next time. All vaults are read in the background; the first time the page shows how many are done, and the order stays until all are.
- The window has three columns: the open vault with its folders, the notes of the open folder with their first lines, and the note. A narrow window shows the list or the note.
- Several notes can be open in tabs over the note, also from different vaults. A click on a note opens it in the open tab, the middle mouse button or "Open in new tab" in one of its own; a new note gets its own. Ctrl+T opens an empty tab, Ctrl+W closes one, Ctrl+Tab goes to the next. Each tab keeps where it was scrolled and whether it was being written, and the tabs are there again at the next start. Opening another folder leaves the open note where it is. On a computer only.
- The button at the top of the sidebar changes the vault or makes a new one. Its menu has up to twelve, "All vaults" the rest.
- A vault's menu (right click or long press, wherever the vault is) starts a note in it, renames it, and changes its icon and colour, which Proton Pass shows too. A vault is deleted only in Proton Pass, because its logins would go with it.
- Folders and subfolders as a tree, with "All notes" on top; a folder lists the notes of its subfolders too. Names are typed in place. Make, rename, move or delete them from the right click or the menu of the open folder (only an empty one, because Proton has no trash for folders; notes from it that are in the trash stay there and can be restored to the top of the vault). Folders can be as deep as Proton allows.
- The path of the open note over it, each step a button; Alt+Left goes one step up. On a phone the arrow at the top does, and lists every place above when there is more than one.
- New note (Ctrl+N) in the open folder. An empty one is not saved; one without a title gets its first line.
- Daily note (Ctrl+D): opens the note titled with today's date (`2026-12-22`), or starts it in the open folder.
- Reading and writing (Ctrl+E, a double click, or the one button that shows the mode). While writing, only the part at the cursor shows its signs, and a web link its address.
- Highlight, bold, italic, underline, strike, code, code block, quote, list, headings, a line across.
- Tasks to tick, while reading too.
- Tables: Tab and Enter go from cell to cell, the right-click menu has the rows and columns.
- `/` in the text opens a menu: headings, checklist, lists, quote, table, code block, divider, link to a note or a web page, today's date, a reminder, a field or a file. In a table it adds and removes rows and columns. Typing narrows it, `/tab` is enough for a table.
- `@` offers the notes to link to and calls the assistant.
- `[[` offers the notes and links to one. A click opens it, or starts it when it is not there yet. When more notes have one title, the link names the folder too: `[[Day 1/Notes]]`. A new title or place of a note, and a new name of a folder, is written into the links. Under a note stand the notes that link to it.
- Web links: an address in a note is a link by itself, and `[words](https://example.com)` gives it words. An address pasted over selected words makes them a link. A click opens it in the browser, while writing Ctrl with the click.
- Reminders: `/reminder` asks for the time. It can be typed in many ways ("tomorrow 9", "5 Jan 14:30", "2027.01.05 14:30", "in 2 hours"), in the language of the app or in English, or chosen from a few and from a calendar. What was understood is written out, and nothing becomes a reminder until it is chosen. A date that is selected in the text is offered as one too. A day without a time means 9:00.
  - It stands in the text as a bell with the time, as `@2027-01-05 14:30` in Proton Pass, so it reaches the other devices with the note. A click changes it or takes it out.
  - The notification opens the note, or comes again in 10 minutes (on Windows also in an hour). There is none for a deleted reminder, a ticked task or a note in the trash. It shows only the time, unless the settings let it show the line and the title of the note, and never more than the time while the app lock is on.
  - On Windows and Android it comes while the app is closed too, on Linux only while the app runs, and a missed one at the next start. Windows drops one when the computer is off at that time and for 5 minutes after it. A device knows only the reminders it has read, so one written on the computer reaches the phone when Notes is opened there.
- A graph of the notes and their links, for a vault.
- Pictures in the text: paste one, or put in an attached one with `![[name]]`.
- The earlier versions of a note, as Proton keeps them, by day, with how many lines were added and removed. A version shows its changes or its full text. Copy from one, restore it with its fields, or bring back a single deleted field.
- Import (beta) of a folder of Markdown files, such as an Obsidian vault, with its folders, links, pictures and dates. First the folders and the sorts of files are chosen, then the vault, with a list of what becomes of what and a preview; files no note has can come too (in one note "Attachments" for each folder), and notes over the limit are split at their headings, into as few notes as it takes or one for each heading, or stay whole. It tells how much is done and about how long it still takes, and can go on in the background. When Proton gets too many requests it waits, five minutes the first time, then goes on more slowly by itself; a stopped import can go on later without making anything twice. Export of a vault to Markdown files. Both on a computer.
- The text stays plain Markdown, so Proton's own apps show it too, with the marks as characters.
- Rename, move to another folder, move to the Proton Pass trash: from the quick icons, the right click or the menu of the note.
- Select several notes in the list (Ctrl or Shift with a click), drag them to a folder, or move or trash them together. Delete works on the keyboard.
- A folder dragged onto another one goes into it with everything in it, and onto an empty part of the list to the top of the vault; it cannot go into itself. A closed folder opens when something is held over it. "Move" in its menu does the same.
- Deleting always asks first: a note, several notes, a folder, a refused vault.
- The notes stand by when they were changed or made or by their title, both ways. The list has a search of its own.
- New vaults and folders, renames and moves show at once and go to Proton in the background. A new vault or folder that is refused stays with a red dot and can be tried again; a refused rename or move goes back to what it was.
- Extra fields: text, hidden, a date, one-time code (TOTP) with its live code. New ones can be added, and each can be renamed, changed or deleted in its place, without a new note; a click copies a hidden value or a code, the eye shows a hidden value. A change is there at once and goes to Proton in the background.
- A text field is a section of the note: a line, its name as a title, and its text. "Add" puts a new one under the note, and it is written there like the note, with the same marks, menu and links; Ctrl+F finds words in it too. A click on a title or a text writes it. It is saved like the text: after a pause or when the note is left. The search over all notes finds its words and shows them there. In other items only a long text is shown so.
- How wide the text gets on a computer is chosen in the settings: narrow, medium or full.
- Other items of Proton Pass beside the notes, off until turned on in the settings, each kind by itself: custom items (API credentials, databases, servers, licenses and the like), SSH keys and Wi-Fi networks. They stand in the same folders with an icon of their own, are found by the search, and their fields are changed in place. New ones are made from "New item" with the fields Proton Pass gives them. What is turned off goes from the device, except what Proton does not have yet.
- Share a note or another item from its menu. A secure link opens for anyone who has it, for an hour to 30 days and, if chosen, only a number of times; the links there are can be copied again or deleted; a copied link is taken off the clipboard after a minute, like a hidden value. People are invited by email through Proton to view or edit it, and can be taken off again. On a phone the title and text can go to another app. What waits here is saved first, so what is shared is what the app shows. Who opens a link only reads: the text with its marks as they were typed, the fields, hidden ones too, and the files, always as they are now.
- A vault shared with this account to be looked at says "View only": its notes, fields and files open and can be copied, and nothing in it can be changed, moved or shared. Something new, also an answer of the assistant, asks for another vault. In a vault shared for editing only sharing is left out.
- A note somebody shares on its own, not with its vault, is only in Proton Pass; this app shows vaults.
- A Wi-Fi network shows as a QR code that a phone's camera joins with. It is made on the device.
- Attached files: attach one, with a name typed before, or choose several at once, on the phone too; take one off; open pictures, PDF, text, sound and video inside the app, under one bar with what can be done with the file; save where the user says. Other kinds, programs too, are only saved, never opened.
- Open a file from outside, only to look at it: Ctrl+O or the bottom bar, on a phone the account menu or "open with" in another app. Its menu can save a copy, attach it to the open note or start a new note with it; until then nothing of it goes to Proton. A PDF protected by a password asks for it.
- A picture or file is there as soon as it is attached, can be opened, and goes to Proton in the background, also after a restart. A dot shows that it is still waiting, a message when a deletion is done.
- Pictures and files that were opened once open at once the next time, also offline: encrypted copies stay on the device, up to 500 MB.
- A file dropped on an open note is attached to it under its own name; several go one after the other.
- The assistant, off until it is set up: Proton's Lumo with the user's own API key, or a model of the user's own by its address (Ollama, LM Studio or another OpenAI-compatible server), on the same device, in the own network or over Tailscale, also from the phone.
  - Ctrl+J, the row at the bottom of the sidebar, the bar over a selected text or the right click opens a small window about the selection or the open note; text files and pictures can be added, a long pasted text becomes a file by itself. The answer can replace the selection, go into the note, become a new note or be copied.
  - It can work in the notes when it is allowed to: search and read, create notes and folders, edit and move notes. Each is turned on by itself, all are off at first, and so is every vault until it is ticked. It asks first always, only for existing notes, or never. Each step shows in the talk, and what it did to a note can be undone. Its answers link to the notes, folders and words they are from, and list the notes as sources. It cannot delete or share.
  - `@lumo` typed in a note, or the right click, puts a pill there: what is asked in it is written in its place. Its files can be attached to the note too.
- A copied hidden value or code does not get into the clipboard history (on Linux only KDE's leaves it out) and is taken off after a minute.
- Search window (Ctrl+K) over all vaults: titles first, then the texts with the line that has the word. The filter beside the field, or Tab, chooses where to look. Ctrl+F looks in the open note and jumps to the match.
- Saving 30 s after the last change, and at once when the note is left or the window is closed. The bottom bar shows where saving stands. On closing, the window waits until the notes are in Proton, up to 4 seconds; what is left is in the encrypted copy and goes at the next start. For a note on its way to the trash, or a deletion or change of a folder, which would stay half done, it waits up to 20 seconds, then asks to be closed once more.
- Sync, from the bottom bar or the settings, on a phone from the account: what waits and why it was refused, with "try again", and "Move" for a note in a vault that can only be read or that Proton refused to make, then the last 200 changes that reached Proton from this device, with their time. A note whose vault was deleted elsewhere before it was saved can be put into another vault there.
- Without a connection the title bar says so, with the number of notes that wait. All notes can be read and written, and new notes, folders and vaults can be made, fields added and files attached; they are on this computer, encrypted, and go to Proton when it can be reached again. Changing the name or look of a vault, renaming, moving or deleting a folder and trashing a note need a connection. So do the files in Proton, and hidden values and one-time codes when the app was started without one.
- A note changed here and on another device keeps both texts: the other one becomes a note beside it, with "from another device" in its title. A section changed on both stays as the other device has it, and the text typed here becomes a section beside it with a number after its name.
- Settings, a page of their own: theme (system, dark, light), language (English, German, Spanish, French, Hungarian, Dutch, Polish; at first the one of the system), whether the vault page has only the vaults with notes, the assistant, whether the lists show the start of each note (on at first), whether a reminder shows the text of its note (off at first). Under them "Permissions and data" says what it reads, writes and keeps, and what it talks to. About has the version, the check for a new one, akoos.eu, the website, the source code, and the licence of the app and of every program in it, with a search.
- Storage, a page in the settings: the one folder with all files the app keeps on the device, what is in it and how big it is. Opened attachments count too.
- Log, a page in the settings: what the app did and which errors there were, to copy or to save. It has no names, texts, addresses or ids.
- Close to the system tray, on Windows, off at first: the close button hides the window beside the clock. What is not saved goes on to Proton there, and an import or an answer of the assistant is finished; then the app sleeps until it is opened from its icon, whose menu also starts a new note or quits. Alt+F4 always quits. While it sleeps nothing is read from Proton, so that is done when the window is back.
- App lock, off at first: Windows Hello, on a phone its screen lock, on Linux a password of the app. It asks at the start and after 1, 5, 15 or 60 minutes without use, on a phone after it was left for that long, or as soon as the app is minimized, put in the tray or left. Turning it off asks first. A forgotten password on Linux can only be got around by signing out. What waits is saved first; when that cannot be done, a second press deletes it.
- "Check for updates" asks GitHub for the newest version and opens its page. Nothing is downloaded or installed by itself.

## On a phone

- The first page has the search, the four notes opened or changed last as cards, and the vaults. The floating bar has this page, all vaults, today's note and the assistant when it is on. The account at the top has refresh, sync, opening a file, settings and sign-out.
- The button beside the bar starts a new note. On the first page it asks which vault gets it, and so does today's note when there is none yet.
- In a note the bar has add, search, earlier versions and the assistant, and the button starts writing. Fields and files stand under the title.
- The notes of a folder stand in groups by date: today, yesterday, the last 7 and 30 days, then months and years. Pulling the list down reads it again.
- In a vault or a folder the bar at the top has its name, and "…" beside it a new folder, the order of the list, and showing or hiding the start of the notes. The vault page has a new vault, the order, and showing or hiding the empty vaults there.
- The search fills the screen: the last eight notes without a word, and with one the vaults, titles and texts that have it in one list.
- A widget for the home screen with the search and today's note. The search opens with the keyboard up. Today's note is the one in the vault and folder chosen for that widget; it asks at the first tap, and from Android 12 the widget's settings (a long press) change it. On an older Android, remove the widget and add it again. Every widget has its own place.
- A widget with one note: its to-dos can be ticked on the home screen, also while the app is closed, and go to Proton as soon as there is a network. A widget with a vault: a button for a new note there and the 50 notes changed last, a tap opens one. Both can be made larger and smaller, down to one row for the vault, and follow the light or dark theme of the phone.
- "Add to home screen" in the menu of a note or a vault puts such a widget there. From the phone's own list of widgets it asks at the first tap what to show; from Android 12 its settings (a long press) change that.
- A widget shows the note as the app knew it last, so a change made on another device is on it after Notes was opened. A tick reads the note first and changes only that line. When the line is not there any more, nothing is changed and the widget says so.
- With the app lock on, these widgets have only the name of the note or the vault, and nothing can be ticked. The app says so when one is added. "Show notes on widgets" under the app lock changes it after asking for the screen lock; turning the lock off or on again resets it. Hidden fields are never on a widget, and signing out empties all of them.
- "Search in this note" takes the place of the path: it marks every match, counts them and steps between them.
- A long press on a row opens its menu from the bottom. Android's back closes what is open, then goes one step up; the arrow and the name at the top list where to go.
- When the app is left with changes on their way, a notification shows that they are being saved, and then that they are saved, or that some are not yet.
- While a note is written, undo and the marks stand above the keyboard. Without a selection a mark goes on the word at the cursor, a list or a quote on its line. Copy and paste are in Android's own menu.
- "Select" in the menu of a note chooses several, to move or trash them together.
- No dragging; "Move" does it.

## Limits of Proton

- An attached file cannot be renamed; its name can be chosen only when it is attached.
- A note has at most 25 000 characters and a title 200, because Proton Pass's own apps cannot save longer ones. Names and the values of fields have the same limits. Near the limit the characters are counted; nothing is cut off. A longer note that was imported or made elsewhere stays whole and can only get shorter.
- What the plan allows (vaults, storage for files) is decided by Proton; its answer is shown.
- One item of Proton takes about 40 000 bytes in all: the title, the text and every field together (measured 2026-12-26: 39 856 went, 39 861 were refused with `InvalidValue`). A letter with an accent is two bytes, one of Chinese three, so a text can be full before 25 000 characters. The counter then shows KB, and nothing over it is sent (`MAX_ITEM_BYTES` in `lengths.ts`).
- Proton also decides how many folders a vault can have. An import puts the notes of a refused folder into the one above it and lists the folder at the end.

## Limits of the app

- Obsidian's plugins, canvas and embedded notes are not shown as there; their text stays in the note.
- Notes are not `.md` files on the disk: they are in Proton Pass, and the export makes files of them.
- The assistant reads text files and pictures, not PDF. Proton's API is for some of its plans and is paid by use; a wrong key shows when it is saved. A model of the user's own that knows no function calls can only answer, not work in the notes.
- A file up to 100 MB is shown, a text up to its first 1 MB; larger ones can be saved.
- On Linux a file cannot be dropped on the window, only chosen: the package sees no files but the chosen ones.

## Never

- Storing a password or a hidden value, or a note, the Lumo key or the session unencrypted.
- Sending anything to a language model without a question from the user, or to any address but Proton's and the one the user gave. Giving it extra fields, codes, or a vault that was not ticked, or letting it delete.

## Pictures

![The search window over all vaults](images/search.png)
![The home page, a note, and a note with a hidden value and a one-time code on a phone](images/phones.png)
