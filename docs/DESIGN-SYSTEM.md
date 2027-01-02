# Design system

A quiet notes window: folders, notes and the open note side by side, no colour except the highlighter and the tiles of the vaults. Every value is a token in `src/styles/tokens.css`; `src/styles/app.css` uses only those (except lines and offsets of 1 to 3 px, the 12 px of the scrollbar, the 10 px of the signs on the window's buttons and the 6 px inside a menu, a `kbd` and a segment).

## Principles

1. **Three columns.** Folders at the left, the notes of the open one with their first lines in the middle, the note at the right. Each column is a little lighter than the one before it. The home page, with the last notes and the vaults, takes the place of the last two.
2. **No decoration.** Greys are neutral, without a tint. Colour means something: a vault has the colour it has in Proton Pass, only on its tile; yellow is what the user highlighted or searched for, red is an error or something Proton refused.
3. **Flat.** A thin line separates the columns and the notes of a list. Only a field or a file has an outline of its own, because it is something to press; a phone has cards for the last notes and the vaults, and puts rows that belong together on one surface. Actions are plain icons or an icon with a word; only the one main button of a dialog is filled.
4. **Reading and writing look the same.** One view shows the text in both; while writing, only the mark or line at the cursor shows its signs, and a web link its address. Nothing moves while something is clicked or selected. One button shows the mode that is on: the book or the pencil.
5. **Soft but readable.** No pure black or white. Text is at least 4.5:1 on its background, in dark and light.
6. **Small, thin icons.** Lucide outlines (ISC), 18 px with a 1.75 line: columns are centred with `round()`, popups are placed on screen pixels. The window's own buttons are one pixel lines, 10 px, the maximize one a square with sharp corners, as in Windows.
7. **Values can be clicked.** A hidden value and a one-time code copy themselves; the value stays hidden, only the eye beside it shows it.
8. **In place, not in a popup.** A name is typed where it will stand: a new vault, a new folder, a rename, a new field, and the yes to trashing several notes. A dialog is only for signing out, a file and the yes to deleting something. Everything that deletes asks first, except for an empty new note. A sign-out can take a minute: its text then says so and its button pulses.
9. **At once.** What is made, renamed, moved or deleted shows right away, and Proton gets it in the background. A small dot is all that tells it is on its way; a red one that it was refused. That goes for fields, pictures and files too. Of a deleted one nothing is left to carry a dot, so a toast tells when Proton deleted it.
10. **Long lists stay short.** Twelve vaults in the menu of the vault button, 60 notes of a folder, 20 results of a kind, then "more". Above twelve vaults the home page has a search for them.
11. **One family with Photos for Proton.** Tools, menus, fields and dialogs have the shapes of its desktop app, in this app's neutral greys: a page starts with its name and what is in it, its tools at the right; filter and sort are each an icon with a small arrow and a menu, with a dot before the chosen one.

## Colour (roles)

| Token | Dark | Light | Used for |
|---|---|---|---|
| `--bg` | `#171717` | `#ececec` | sidebar, code blocks, a phone's page |
| `--between` | `#1b1b1b` | `#f3f3f3` | the list of notes |
| `--surface` | `#1f1f1f` | `#fafafa` | the note, a phone's cards |
| `--menu`, `--menu-line` | `#2a2a2a`, white 10 % | `#ffffff`, black 10 % | popups, dialogs, the open bottom bar |
| `--fg` | `#d6d6d6` | `#2c2c2c` | text |
| `--fg-dim` | `#a6a6a6` | `#565656` | secondary text, icons |
| `--fg-mute` | `#939393` | `#696969` | placeholders, previews, times |
| `--fg-faint` | `#6f6f6f` | `#949494` | the shortcuts in the sidebar until the pointer is over them, and the number of notes beside a folder |
| `--line`, `--line-soft` | white 24 %, 10 % | black 26 %, 9 % | scrollbar; dividers, keys, the current row |
| `--hover` | white 6 % | black 5 % | under the pointer |
| `--strong`, `--on-strong` | `#d6d6d6`, `#171717` | `#2c2c2c`, `#fafafa` | the main button of a dialog, the round button of a phone |
| `--mark`, `--mark-ink` | `#ecd07f`, `#262008` | same | highlighted text |
| `--error` | `#f2998a` | `#b93822` | errors, the dot of what was refused |
| `--selection` | white 20 % | black 16 % | selected text. Only what is somebody's own can be selected: a note, a shown value, a file, an answer, an error. Labels, buttons, settings and dialogs cannot |

The theme follows Windows, or the choice in the settings (`data-theme` on the root).

## Type

Segoe UI Variable Text, then the system font; code and codes in Cascadia Mono.

| Token | px | Used for |
|---|---|---|
| `--text-key` | 12 | keyboard shortcuts |
| `--text-xs` | 13 | dates, counts, field names |
| `--text-sm` | 15 | sidebar, path, lists, menus, buttons |
| `--text-base` | 16 | the open vault, fields to type in |
| `--text-body` | 17 | the note's text |
| `--text-head` | 20 | one-time codes, dialog titles, second headings of a note |
| `--text-part` | 22 | first headings of a note |
| `--text-title` | 30 | titles; 28 on a phone |
| `--text-first` | 34 | the name of a phone's first page |

Weights: 450 text, 550 buttons and names, 650 titles and bold. Lighter than 450 looks thin on the dark grey.

## Space and sizes

Space `--space-1` to `-7`: 4, 8, 12, 16, 24, 32, 48 px. Radius: 4 px marks in a text, 6 px keys, tiles and quick icons, 10 px rows, tools and fields (8 px inside a menu), 12 px menus and toasts, 16 px the panel and dialogs, round for the choices of the settings and the buttons of a dialog. `--icon` 18 px, `--icon-small` 14 px, `--dot` 6 px, `--button` 34 px, `--tool` 36 px, `--row` 38 px, `--row-gap` 2 px (between rows on a computer, so the chosen one and the one under the mouse never touch; none on a phone), `--control` 44 px, `--row-tall` 48 px, `--row-two` 52 px, `--account` 44 px, `--sidebar` 232 px, `--list` 320 px (the notes), `--measure` 1088 px (the widest a note gets; in the settings also 704 px, `--measure-window`, or the whole page with `--beside`, 6%, free at each side), `--ask` 400 px wide and up to `--ask-height` 512 px (the window of the assistant), `--ask-deed` 192 px (the tallest text in what it asks for), enlarged `--ask-large` 672 × `--ask-large-height` 608 px, `--ask-input` 160 px (the tallest its question gets), `--measure-home` 928 px (the home page takes the whole window with `--beside` free at each side, less when it would get narrower than this), `--vault-card` 176 px (the narrowest tile of a vault there), `--card` 136 px (the card of a note; `--card-wide` 160 px on a wide home page), `--dialog-export` 544 px, `--dialog-import` 768 × `--dialog-import-height` 592 px, `--transfer-bar` 6 px, `--dialog-file` 960 px (the widest a shown file gets), `--welcome` 320 px, `--welcome-mark` 80 px and `--welcome-words` 176 px (the page before the vaults, its mark, and the room its words keep so the mark stands still), `--progress` 2 px, `--pdf-enlarged` 250 % of the width (a tapped PDF), `--pdf-lock` 288 px and `--pdf-lock-icon` 36 px (the question for its password). `--box` 16 px (the square of a task), `--cell` 48 px (the narrowest a cell gets), `--picture` 512 px (the tallest a picture in a text gets) and `--picture-wait` 192 px (its place until it is there). The window opens at 1280 × 760; the smallest is 720 × 480. Below 960 px the list and the note share one place: the list goes away while a note is open, and an arrow before the path brings it back.

## Layout

```
┌──────────────────┬──────────────────────┬──────────────────── ─ □ ✕ ┐
│ ▣ Home         ⌄ │ Network        ⇅ + … │                           │
│ Home             │ ┌ Search in Network ┐ │ Home › Network    mode … │
│ Search     Ctrl+K│                      │                           │
│ Today's note  …+D│                      │                           │
│ Folders        + │ Wi-Fi and router     │   Title                   │
│ All notes       5│ Router is in the …   │   Edited 21 Dec 18:05     │
│ Flat ⌄          2│ ──────────────────── │                           │
│   Renovation    1│ Printer         2 Dec│   Text of the note        │
│ Network         3│ Paper size A4. The … │                           │
│                  │                      │   ┌field┐ ┌file┐ ┌+ Add┐  │
│                  │                      │                           │
│ All changes … ⚙  │                      │                           │
└──────────────────┴──────────────────────┴───────────────────────────┘
```

The window's own buttons stand over the note, with the tabs at their left; an empty place at the top of every column moves the window. Without an open vault the home page stands beside the sidebar: the last notes, then the vaults. Before the vaults are known it is the welcome page.

## Components

| Component | Class | Notes |
|---|---|---|
| Welcome page | `.welcome`, `.welcome-mark` | sign-in, waiting and errors in the middle of the window: a note in a thin ring, a title, one line, one button. While something is waited for a part of the ring turns, and the title says for what: the browser, Proton, the vaults. For an account with an extra password for Proton Pass the field of the lock with its arrow stands under the line, and "Wrong password." under the field |
| Head of a page | `.page-head`, `.page-count`, `.tool` | name, number of folders, notes or vaults, the tools; a filter that hides something shows its name on the button |
| Home page | `.desk`, `.vault-tile`, `.card` | up to six of the notes opened or changed last as cards, two or three beside each other, and eight in rows of four, as wide as the page, when the page is 1088 px or wider, then the vaults as tiles: icon and colour from Proton Pass, without an icon the first letter, the name and the number of notes, "…" under the pointer, the last tile for a new vault. The window moves by every empty part of this page, of the list of the notes, of the path over a note and of the sidebar, there and in the row of the tabs by the buttons too, once the mouse went 4 px with the button down. Sort, filter and import at the right of "Vaults". While the notes are read the first time a thin line grows, and no tile moves or leaves until all are read. On a phone the vaults are rows on a page of their own (`.picker`) |
| Vault button | `.vault-button` | at the top of the sidebar: tile, name and an arrow. It opens a menu as wide as itself with the vaults, "All vaults" when there are more than it has room for, and "new vault". There is no other list of vaults in the sidebar. A new name is typed in the place of the button |
| Shortcut | `kbd` | a small key in code type, at the right of its action; in the sidebar only faint letters until the pointer is over the row, in the sheet of the bottom bar always only letters, like the time beside them |
| Folders | `.tree`, `.tree-row`, `.current` | "All notes", then the folders as a tree, each with its icon, name and number of notes, the ones in its subfolders too. A folder with subfolders has a small arrow after its name. Under the pointer the quick icons take the place of the number; notes and folders can be dragged onto a folder; the indent stops growing after five levels |
| List of notes | `.notes`, `.note-row`, `.current` | head: the folder's name, sort, new note, "…"; a field that looks through these notes; then a row for each: title with the date at its right, and two lines of its text. A note from a subfolder has the name of that folder under it. An item that is not a note has its icon before the title. Without previews (a setting) a row has only its title and date, and the name of a subfolder |
| Tabs | `.tabs`, `.tab`, `--tab`, `--tab-least` | on a computer, in the title bar over the note: 192 px each, narrower when there are many (from 112 px on they scroll), on `--bg`; the open one on `--surface` with round upper corners, so it is one with the note. Its close button is always there, on the others under the pointer. A click on a note in the list opens it in the open tab, the middle button or "Open in new tab" in one of its own, and so does a new note. Without an open note an empty tab stands last, which the next note takes |
| Path | `.crumbs`, `.trail`, `.crumb` | the vault and the folders of the open note in small dim letters, each a button. When there is no room the topmost go away. On a phone only in a vault or a folder, see there |
| Name typed in place | `.name-input` | Enter or leaving it takes it over, Escape does not |
| Not in Proton yet | `.dot`, `.is-failed` | grey: on its way or waiting; red: refused, "try again" in the menu |
| Selection | `.selected`, `.selection` | Ctrl or Shift with a click; the bar at the bottom of the list moves, trashes or clears it |
| Read / write | `.note-tools` | at the right of the path: one button with the icon of the mode that is on, then versions, share and "…" |
| View only | `.note-moment`, `.row-place` | in a vault shared only to be looked at the words "View only" stand before the date of a note and after the number of notes of the vault. What would change something is not there, instead of being grey |
| Nothing open | `.empty` | in the place of the note: an icon in the thin ring and one line |
| Note | `.note-title`, `.note-body` | a double click starts writing, Escape stops it; a long title takes as many lines as it needs |
| Cut names | `whole-names.ts` | a title in the list has two lines; every name that is cut off shows whole when the pointer rests on it |
| Headings and lines in a note | `.md-heading`, `.md-rule` | `#` is 22 px, `##` 20 px, the rest the size of the text; all strong, with room above. `---` is a thin line |
| Task | `.md-box`, `.md-done` | a thin square before the words; a click ticks it in reading too. Done: filled with a check, the words faint and struck through |
| Table | `.md-row`, `.md-cell` | rows with a faint line under them, a stronger one under the head, no lines between columns. Tab and Enter go from cell to cell, after the last one comes a new row; rows and columns are added and deleted in the right-click menu |
| Link in a note | `.md-link`, `.typing-menu` | the colour of the text with a faint underline; faint letters when the note is not there yet, a click then writes it. While writing Ctrl with the click. After `[[` or `@` a menu offers the notes |
| Link to a web page | `.md-link` | the same look, for `[words](https://example.com)` and for an address by itself. While the note is written it stands there whole, with the address in `--fg-mute`, so that it does not jump under the pointer. Every link gets `--line-soft` behind it under the pointer. A click opens the browser, while writing with Ctrl; the address shows when the pointer rests on it, and the right-click menu opens or copies it. An address pasted over selected words makes them a link. The tool with the globe starts one: Enter goes from the words to the address, and then out of it |
| Reminder in a note | `.md-reminder`, `.remind-menu`, `.remind-offer` | a small bell and the time as people write it, on `--hover` with `--radius-mark`, in the line as a word; the cursor goes over it as over a letter. Faint when it is over or its task is done. A click opens the menu that asks for the time: a field, under it what was understood written out with the name of the day, or four moments to choose from, then the calendar, and "Remove reminder" under a line for one that is there. Enter takes the first. Under a selected date the same row stands alone, 4 px below it; on a phone it is the first tool of the format bar |
| Icon and colour of a vault | `.vault-look`, `--look-choice`, `--look-dot` | at the right of the vault's row, or under it, and joined to it by an arm (`.menu-arm`), row and popup in one colour, so it is plain which vault changes; on a phone a sheet with the vault at its top. Proton's 10 colours and 30 icons, the chosen one with a thin frame. A click changes the vault at once, and the menu stays open for another try |
| Typing menu | `.typing-menu` | the right-click menu's look, under what is typed: `/` lists what can be put into the note, `@` the notes and the assistant, `[[` the notes. Eight and a half rows high (`--typing-rows`), on a phone four and a half over the keyboard, so the line that is typed stays in sight. Typing on narrows it, Enter takes the first, Escape leaves the text as it is |
| Picture in a note | `.md-picture` | on a line of its own, at most as wide as the text and 512 px high, small corners, no frame; a click opens it large |
| Linked from | `.note-links`, `.link-row` | at the end of the note a small name and the notes with a link here; nothing when there is none |
| Section of a note | `.note-part`, `.part-name` | a text field is a section of the note, not a chip: a thin line over it, its name as a title, its text in the letters of the note with the same marks. In another item only a text with lines or more than 80 characters is one. One click on the title or the text writes it there. "Section of text" in the menu of "Add" puts an empty one under the others with the cursor in its title, and Enter goes to its text; there is no form. One without a title gets "Section", an empty one goes away. It is saved like the text. Copy and "…" with delete stand at the right of the title, under the pointer and while it is written. The versions show it in the same way. The assistant cannot be called in it |
| Extra field, files | `.chip`, `.chip-lead` | an outlined chip for each, beside each other under the text: icon, small name over the value (of a file its size), and what is used most at the right: show and copy, or "save as". The icon is the button for the rest: under the pointer and while the note is written it turns into a pencil, or "…" for a file. A right click has all of it. A click on a short text or a date opens its form. While it is not in Proton the dot stands beside the name. A refused one has the reason in red under it, and "try again" among its tools |
| Sharing | `.dialog-share`, `.share-part`, `.share-line` | one dialog in parts with a line between them: the secure link, the people, and on a phone "send as text". What is chosen stands in small tools, the links and people there are in lines of two rows with their icons at the right |
| QR code | `.dialog-qr`, `.qr` | 16 rem, black on white in both themes (`--qr-dark`, `--qr-light`) with an edge of four squares, because cameras do not read the opposite; the name of the network over it |
| Other items | `.field-empty`, `.field-section` | custom items, SSH keys and Wi-Fi networks look like a note with their own icon in the lists and their fields over the text. A field without a value has "Add value" in faint letters in the place of it; a section has its name in small letters over its fields. On a phone their fields stand under each other, not in a row. "New item" is in the menu of the list only while such items are shown, and opens a menu of what can be made |
| Add | `.add-button`, `.field-form` | the last of the chips; its menu opens at its right, upwards when there is no room. The form has the shape of a field: the icon, what it is, then its fields under each other, full width, cancel and an outlined save at the right. A field is changed in the same form, in its place over the whole width, with a red "Delete" at the left of the buttons; a hidden value stays covered until its eye is pressed |
| Characters | `.count` | there only when nine tenths of the room are used: `24 310 / 25 000`, small and grey, red when full. For a name and a value at the right end of its label or its row, for the open note at the bottom right of the window. Nothing longer can be typed; what is pasted and does not fit stays out as a whole, and a toast says how much would |
| No connection | `.offline` | an empty dot and the words, with how many wait to be saved: in the title bar, on a phone a line at the bottom of every page. It is there only while Proton cannot be reached |
| Bottom bar | `.account`, `.account-sheet` | one word on saving; under the pointer it opens upwards into one surface with the account, refresh and its time, sync, opening a file, settings and sign-out |
| Search window | `.palette` | without a word the new notes, the notes opened last and the vaults; with one the titles, the vaults, then the texts with the line that has it; the filter at the right of the field chooses where to look: all, title, content, the open note; on a phone it is a page, see there |
| Search in a note, on a phone | `.find-bar`, `.is-found` | takes the place of the path, so the note stays in view: close, the word, which of the places is shown (`2/4`), the one before, the next. Every place is on `--mark`, the current one has an outline too |
| Dialog | `dialog` | one question, its fields, cancel and one filled button; what deletes is red |
| Shown file | `.dialog-file`, `.viewer-bar`, `.viewer` | one bar at the top: name and size, "…" with what can be done with it (save, attach, copy a text) and close; the picture, PDF, text, sound or video fills the rest up to the edges, without a frame; a kind it cannot show has an icon, the words and "save as" in the middle; on a phone it fills the screen and closes with an arrow at the left |
| Earlier versions | `.versions`, `.version-row`, `.segments` | the list takes the place of the notes, under the names of the days: time, what changed, and how many lines were added and removed. The version stands at the right with its time, "Changes" or "Full text", copy and, for an earlier one, "Restore". An added line has a faint background, a removed one is struck through, and in a changed line only the words that differ are marked. Up and Down go through them. A field that is different now, or gone, has its own restore tool. On a phone the time is a menu in the bar, and the switch stands in a row under it |
| Graph | `.graph` | the shape of a shown file: a dot for each note, larger with more links, the open one in `--mark`; the pointer over a dot leaves only its neighbours, a click opens the note, the wheel or two fingers zoom |
| Storage, log | `.storage-place`, `.storage-path`, `.log-text` | pages under the settings. First the folder in the mono type with a button that opens it, then what is in it: name, a line about it, its name on the disk, its size on the right. The log is a box in the mono type, at most 30 rem high (`--log`), open at its end, with Save and Copy over it |
| Import, export | `.dialog-transfer`, `.transfer-steps`, `.check-tree`, `.transfer-map`, `.transfer-rest` | one dialog that keeps its size from the question to the result: name, "Beta" and close at the top, what is said beside the buttons at the bottom. An import has three steps. What: the folders as a tree with a box each (a folder takes the ones in it along, a dash when only some are on), beside them the sorts of files with their number and size, and what becomes of long notes. Where: a new vault or one that is there, a table of what becomes of each thing with its number, what is left out in grey under it, and a picture of the vault as it will be. The last step shows a line that grows, the file it is at, about how many minutes are left, and how much of the folders, notes and files is done. When Proton asks for a pause the line gets paler and a box counts down to when it goes on. Closed, it goes on, and a row over the bar of the sidebar shows the percent and opens it again. At the end the numbers, and what failed with the reason. Below 60 rem the two columns stand under each other. An export has no steps |
| PDF on a phone, a protected one anywhere | `.pdf`, `.pdf-page`, `.pdf-lock` | pages under each other on `--paper`, white in both themes; a tap enlarges at that point; the password is asked in the middle: a lock, one line, and the field with an arrow in it |
| Right-click menu | `.context-menu` | icon, words, key. The arrow keys choose a row and Enter does it, while the selected text stays selected |
| Format bar | `.format-bar` | over text selected with the mouse, wherever the button is let go; beside the sidebar and the list while there is room, always whole in the window |
| Assistant's window | `.ask-window` | bottom right over the panel, not a dialog, so the note stays usable; name, what it may do, larger, close; its top left corner pulls it larger. The answers have plain icons: replace the selection, insert, new note, copy; after it did something itself only copy. Notes, their words and folders in an answer are links like in a note; under it "Sources" has the notes it is from as chips with their folder (`.ask-source`), at most eight. A click opens the note with the words selected, and an enlarged window goes back to its size. A long question shows six lines and "More" |
| Assistant's steps | `.ask-step`, `.ask-deed` | what it did stands as a small grey line with a plain icon, the note as a link and an undo at the right. What it asks for is a box on `--line-soft` in the talk: the question, title, place, the text or the changed lines up to `--ask-deed` high, then "Don't allow" and the filled "Allow" |
| Assistant's rights | `.check-tree` in the settings, a menu in its window | the three rights as Off/On rows, when it asks as one choice of three, the vaults as boxes with "All vaults" on top. The menu has the rights with a check and leads to the vaults |
| Question box | `.ask-box`, `.ask-chip` | one line that grows, attach and send at its right; what goes with the question stands above it as chips that can be taken off. A pasted text of over 1000 characters or 12 lines becomes a chip with its size and "show as text" |
| Assistant in a note | `.ask-pill`, `.ask-name` | where `@lumo` was typed: the name as a filled pill, the question box beside it, the answer growing under it until it takes the pill's place |
| Files held over the window | `.is-files` | a dashed line inside what takes them |
| Settings | `.settings`, `.settings-group`, `.setting` | a page over the whole window, as wide as the list of vaults: arrow and name, then groups of rows with a line between them and a small name over them. At the left of a row what it sets, at its right the choices. Escape, Alt+Left and the arrow go one page up |
| About, licences | `.setting-way`, `.licence-text` | pages under the settings: a row with an arrow at its right opens one. About has the version with the check for a new one, whose answer stands small under the version (`.setting-status`), the maker, the website and the source code as links in `--fg-dim`, and one paragraph that the project is independent of Proton and collects nothing. "What the app can access" has a small name and a sentence in `--fg-dim` for each thing (`.setting-words`). The licences have the app first, then a search and every program in it; each opens its text, set to the width of the page |
| Sync | `.sync-row`, `.sync-lines` | a page of the settings that also opens by itself: where saving stands, then what waits with its place and the reason in red under it, then what reached Proton, under the names of the days. A row has the icon of a note, folder or vault, two lines, and the time or what can be done at its right |
| Lock | `.lock-page` | the welcome page with a lock in the ring, over the whole window, with the title bar's buttons: one button, or on Linux the field for the password with an arrow in it and "Forgot password? Sign out" under it. In the settings turning on, off and the password are asked in their rows |
| Toast | `.toast`, `.toast-error`, `.toast-busy` | 3.5 s, an error 8 s, bottom centre; a file on its way stays until it is done |
| Loading | `.skeleton` | rows in the shape of what comes, and one line at the head of the page that says what is read |

## On a phone

`html.is-phone`: Android, or a window under 40 rem wide. The same greys, type and icons; sizes, places and the way rows are held together change.

- What is tapped is 48 px (`--row`, `--tool`, `--button`), a row of a list 56 px (`--row-tall`), one with two lines 64 px (`--row-note`), icons 20 px, the letter of a vault on a 36 px tile. Titles of the first page and of a note are 28 px. Small choices such as Off/On, the words on a chip and "More" are at least 40 px (`--small-target`). The values are in `tokens.css` under `:root.is-phone`.
- No key is named, and nothing speaks of a mouse or of dropping files. Enter starts a new line in the question box, the arrow beside it sends and puts the keyboard away.
- Back closes what is open over the note first: a menu, a window that is not busy, the list of what can be typed, a field that is being filled in, the question box in the text.
- One column on `--bg`, without title bar, sidebar, panel corners, scrollbars or `kbd`.
- **The first page** (`.home`): the name in large letters with the account at its right, a round field that opens the search, then "Recent" with the four notes opened or changed last as cards in two columns (`.card`: title, up to three lines of the text with its tasks and highlights, the place and the date), then "Vaults" as tiles in a row that scrolls sideways (`.vault-card`), the last of them "All". While the notes are read the first time, empty cards keep their place.
- **All vaults** is a page of its own with rows, for sorting, a new vault and the empty ones.
- **Rows that belong together stand on one surface** (`.group`, `--surface`, `--radius-panel`), 12 px from the edges of the screen, with a thin line between them that starts under the name; the settings go without lines. A small name over it says what they are.
- **A folder is in order of time**: its folders first, then the notes under "Today", "Yesterday", "Last 7 days", "Last 30 days", then the months of this year and the older years. Sorted by title they are one group without a name. Small icons before the date tell which fields a note has (a text, a hidden value, a code, a date), and a paper clip that it has files.
- **The bar floats** (`.dock`, `--dock` 60 px, round, `--menu`) 18 px from the edges, icons only: the first page, all vaults, today's note, the assistant when it is on. Beside it the one filled button (`.dock-main`, `--strong`): a new note. On the first page it asks which vault, the ones used last first. Today's note opens from the first page too: the one there is, wherever it is, or it asks which vault gets it.
- **In a note** that is read the same bar has add, search in the note, versions and the assistant, and the filled button is the pencil. While it is written the bar is gone, a check at the top ends the writing and "Add" stands after the fields.
- The fields of a note stand under its title in a row that scrolls sideways, on `--surface`. A tap copies the value, a long one opens; a long press has the rest. The account has the dot of what is not saved, on other pages the icon of the first page has it.
- Pulling a list down reads it again. A round sign comes with the finger and turns while Proton is read.
- Menus are sheets from the bottom with `--radius-panel` on top, a short handle and `--backdrop` behind. The sheet of the account starts with the name and how saving stands.
- **Every name once.** In a vault or a folder the bar at the top is the head of the page: arrow, name (`--text-head`), search, "…". In a note, whose title is in the page, it has only the arrow, share and "…". The arrow lists every place above when there is more than one.
- **What is rare is behind "…".** All vaults: new vault, sort, show or hide the empty ones. In a vault: new folder, other new items when they are on, sort, show or hide the start of the notes, the graph, and what changes the vault or the folder. Sort is a sheet of its own.
- **One search**, from the field of the first page and the bar of a vault. It fills the screen: arrow, field and, with a word in it, a cross in one bar, no filter. Without a word it has the last eight notes. With one it has a single list: vaults, then titles with their place under them, then texts with the line that has the word.
- A long press on a folder or a note in a list opens its menu; only a row that Proton refused shows "…". "Select" in the menu of a note makes a tap choose more: a circle with a check takes the place of the icon, and the bar at the top counts them, moves or trashes them. Android's back or the cross ends it.
- A date is the time for today, and has no year in this year. In a list sorted by the date of creation it is that date.
- **In a note** the date of its last change stands small under the title.
- **While a note is written its tools stand on the keyboard** (`.format-bar`), as wide as the screen: undo, the marks, list and quote, and the assistant when it is on. Without a selection a mark goes on the word at the cursor, or opens there for what is typed next; a list or a quote takes the line.
- An empty vault or folder, and a search that finds nothing, has the ring of the welcome page with an icon in it and one line, in the middle.
- The assistant fills the screen.
- The settings and the pages under them have the arrow and the name in the size of the bar of a vault, without the floating bar.
- A sheet can ask a question: it stands over the choices in the style of a group name.

### Widget

The search and today's note: two parts, the search and today's note, each with an icon and words; under "today's note" stands the place it goes to. Four cells wide and one high: beside each other. From 120 dp of height: under each other. Its colours are `--bg` for the frame, `--surface` (light) or `--menu` (dark) for the parts, `--fg` and `--fg-dim` for the words, after the system's theme; the corners are the system's, 24 and 16 dp before Android 12. The values are in `res/values/widget.xml` and `values-night`.

A note and a vault each have a widget that is one surface, `--surface` (light) or `--bg` (dark), with 8 dp around. The head is 40 dp high: the name in 17 sp medium, at its right one 40 dp button with 12 dp corners (a pencil, or a plus for a new note), for a vault its 32 dp tile before the name. Under it the lines of the note: a task has a 22 dp box and is at least 40 dp high, a ticked one is dimmed and struck through, a heading is medium, other text dimmed. The notes of a vault are rows with 12 dp corners and 6 dp between them, the title and one line of the text. Under 110 dp of height only the head is left, under 180 dp of width a note has no pencil. What there is to say (nothing chosen, the app lock, a tick that was not saved) is one dimmed line under the name.

## Website

`site/` imports `tokens.css`, so it has the same greys, type and corners, light and dark after the system. In the dark the page is darker than the app's window (`#0d0d0d`), and in both a picture has a grey frame, so it stands out. Its own sizes stand at the top of `site/src/style.css`.

The home page: a header that stays; the name of the app as one large sentence with "Proton Pass" highlighted, one line and the three downloads at its right. Then three parts with a title, two lines and a few things with their icons beside a picture, the picture at the right, at the left, at the right. Under them an outlined button leads to all features. Then the downloads in three columns with a line between them: the system, what it needs, the button, and small the size and "Copy SHA-256". The footer is one line. The page on `pass-cli` (`site/pass-cli/`) has the shape of the privacy page: how it works as steps, which items it can read, then what is removed, what is added and where what goes, as tables, and at the end the name and the source. The highlighter is only on "Proton Pass", in the pictures and in the icon. Every picture has a dark and a light version, made from the sample data: 728 × 432 cut out of a window of 1280 × 760 on the home page, 940 × 620 on the features page (the import 1060 × 700) and 360 × 764 for a phone, with an empty strip where its status bar is. The widget is 1080 × 500, from an emulator.

The features page (`site/features/`, words in `site/src/features.ts`) has one part for each group: a name, one line, a phone and a desktop picture as high as each other over the whole width (the import has only a desktop one, Android the home page and the widget), then a table with what it does and a tick for desktop and for Android. Pictures cannot be dragged. How it works and the import stand as numbered steps; the limits, and what the app says when something goes wrong, as tables of three columns. The names of the parts stay at the left, the open one marked as in the header; below 56.25 rem they stand over the page as links. On a phone a part with both pictures shows only the phone's, and what a feature does stands under its name.

## App icon

A note that comes up from the lower edge, with three lines, the middle one highlighted. Tile `#363636`, paper `#f4f2ec`, lines `#8d8a82`, the highlighter `--mark` with `--mark-ink` on it. No gradient, no letter, no lock. `src-tauri/icons/icon.svg` is the source: the PNG and ICO files are made from it with `npx tauri icon`, the Android one (`ic_launcher_foreground.xml`) is the same drawing on a 108 dp grid, with a one-colour version for themed icons.

## Marks in the text

Kept as plain characters: `==highlight==`, `**bold**`, `*italic*`, `<u>underline</u>`, `~~strike~~`, `` `code` ``, a fenced code block, `> quote`, `- list`, `1. list`, two spaces of indent. Applied from the format bar, the right-click menu or Ctrl+H, B, I, U; applied again they come off. Enter goes on with a list or a quote.

## Motion

Short, and only where something changes. `--ease` for all; `--dur-fast` 140 ms for colours, presses and what goes away, `--dur-move` 220 ms for what comes, `--dur-roll` 320 ms for the name of the vault and the folders, `--ease-fade` and `--ease-leave` for what fades in and out, `--grow` 0.98 the size a dialog starts from, `--press` 0.96 the size of a pressed button.

- Nothing comes in from the side. A page, a note and a step of the import fade in where they stand (`play`).
- When the vault changes, the tile and the name in the vault button roll like a drum: the new one pushes the old one out, so the place is never empty (`rollTo`). The folders fold up and the new ones unfold (`foldAway`, `unfold`), and the number of notes counts to the new one (`countTo`).
- Menus fade in and grow a little, dialogs fade in and grow from `--grow`; on a phone a menu slides up from the bottom. All of them go away with a fade.
- What opens in the tree comes down from its folder, and the arrow of the folder turns.
- A pressed button gets a little smaller; hover colours fade.
- On a phone nothing keeps the look of a press: `--hover` is there only while the finger is on it, there is no hover (`:hover:where(:not(.is-phone *))`) and no `:active`: `is-pressed` is set and taken off by `followPress`, and the ring of the focus shows only while a keyboard is used.
- On a phone nothing has a shadow: sheets, the bar at the bottom and the round sign of the refresh have the thin `--menu-line` around them, and only the icon in the sign turns.
- A shown file, the password question and the message at the bottom fade in.
- The ring of the welcome page and the refresh icon turn while something is waited for, skeletons shimmer, the line of the reading grows.
- Rows never move by themselves, and nothing moves while someone types. Nothing moves at all under `prefers-reduced-motion`.

## Rules

- A new value is a new token here first.
- The assistant has no sign or colour of its own: a speech bubble from the same icon set and its name. Its row stands alone at the bottom of the sidebar, away from what works on the notes, and is only there when it is set up. A model of the user's own is called "the assistant" everywhere but in its window.
- No emoji, no second icon set in the page, no second accent colour.
