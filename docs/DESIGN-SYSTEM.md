# Design system

A quiet notes window: grey frame, one panel, no colour except the highlighter. Every value is a token in `src/styles/tokens.css`; `src/styles/app.css` uses only those (except 1 to 3 px lines and offsets).

## Principles

1. **One thing at a time.** The panel shows the vaults, a folder or a note. The way there is always written above it.
2. **No decoration.** Greys are neutral, without a tint. Colour means something: yellow is what the user highlighted or searched for, red is an error or something Proton refused.
3. **Flat.** Lines separate, not boxes: under the vault, the actions and the path, above the bottom bar, between fields. Nothing is a card; only a phone puts rows that belong together on one surface. Actions are plain icons or an icon with a word; only the one main button of a dialog is filled.
4. **Reading and writing look the same.** One view shows the text in both; while writing, only the mark or line at the cursor shows its signs. One button shows the mode that is on: the book or the pencil.
5. **Soft but readable.** No pure black or white. Text is at least 4.5:1 on its background, in dark and light.
6. **Small, thin icons.** Lucide outlines (ISC), 18 px with a 1.75 line: columns are centred with `round()`, popups are placed on screen pixels. The window's own buttons are one pixel lines, 10 px, the maximize one a square with sharp corners, as in Windows.
7. **Values can be clicked.** A hidden value shows itself, a one-time code copies itself. The icons beside them do the same.
8. **In place, not in a popup.** A name is typed where it will stand: a new vault, a new folder, a rename, a new field, and the yes to trashing several notes. A dialog is only for signing out, a file and the yes to deleting something. Everything that deletes asks first, except for an empty new note.
9. **At once.** What is made, renamed, moved or deleted shows right away, and Proton gets it in the background. A small dot is all that tells it is on its way; a red one that it was refused.
10. **Long lists stay short.** Five vaults in the sidebar's list, 60 notes of a folder, 20 results of a kind, then "more". The vault page has a search.
11. **One family with Photos for Proton.** Tools, menus, fields and dialogs have the shapes of its desktop app, in this app's neutral greys: a page starts with its name and what is in it, its tools at the right; filter and sort are each an icon with a small arrow and a menu, with a dot before the chosen one.

## Colour (roles)

| Token | Dark | Light | Used for |
|---|---|---|---|
| `--bg` | `#171717` | `#ececec` | frame, sidebar, code blocks |
| `--surface` | `#1f1f1f` | `#fafafa` | the panel |
| `--menu`, `--menu-line` | `#2a2a2a`, white 10 % | `#ffffff`, black 10 % | popups, dialogs, the open bottom bar |
| `--fg` | `#d6d6d6` | `#2c2c2c` | text |
| `--fg-dim` | `#a6a6a6` | `#565656` | secondary text, icons |
| `--fg-mute` | `#939393` | `#696969` | placeholders, previews, times |
| `--fg-faint` | `#6f6f6f` | `#949494` | the shortcuts in the sidebar until the pointer is over them |
| `--line`, `--line-soft` | white 24 %, 10 % | black 26 %, 9 % | scrollbar; dividers, keys, the current row |
| `--hover` | white 6 % | black 5 % | under the pointer |
| `--strong`, `--on-strong` | `#d6d6d6`, `#171717` | `#2c2c2c`, `#fafafa` | the main button of a dialog |
| `--mark`, `--mark-ink` | `#ecd07f`, `#262008` | same | highlighted text |
| `--error` | `#f2998a` | `#b93822` | errors, the dot of what was refused |
| `--selection` | white 20 % | black 16 % | selected text |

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
| `--text-title` | 26 | titles |

Weights: 450 text, 550 buttons and names, 650 titles and bold. Lighter than 450 looks thin on the dark grey.

## Space and sizes

Space `--space-1` to `-7`: 4, 8, 12, 16, 24, 32, 48 px. Radius: 4 px marks in a text, 6 px keys, tiles and quick icons, 10 px rows, tools and fields (8 px inside a menu), 12 px menus and toasts, 16 px the panel and dialogs, round for the choices of the settings and the buttons of a dialog. `--icon` 18 px, `--icon-small` 14 px, `--dot` 6 px, `--button` 34 px, `--tool` 36 px, `--row` 38 px, `--control` 44 px, `--row-tall` 48 px, `--row-two` 52 px, `--account` 44 px, `--sidebar` 304 px, `--measure` 736 px (the widest a note gets), `--ask` 400 px wide and up to `--ask-height` 512 px (the window of the assistant), enlarged `--ask-large` 672 × `--ask-large-height` 608 px, `--ask-input` 160 px (the tallest its question gets), `--dialog-file` 960 px (the widest a shown file gets), `--welcome` 320 px, `--welcome-mark` 80 px and `--welcome-words` 176 px (the page before the vaults, its mark, and the room its words keep so the mark stands still), `--progress` 2 px, `--pdf-enlarged` 250 % of the width (a tapped PDF), `--pdf-lock` 288 px and `--pdf-lock-icon` 36 px (the question for its password). `--box` 16 px (the square of a task), `--cell` 48 px (the narrowest a cell gets), `--picture` 512 px (the tallest a picture in a text gets) and `--picture-wait` 192 px (its place until it is there). The smallest window is 720 × 480.

## Layout

```
┌───────────────────────────────────────────────── ─ □ ✕ ┐
│ Notes                                                  │
├──────────────────┬─────────────────────────────────────┤
│ Work ⌄           │ ← Work › Linux › Title ⌄       mode … │
│──────────────────│─────────────────────────────────────│
│ Search     Ctrl+K│   Title                             │
│ New note   Ctrl+N│   Text of the note                  │
│ Today's note  …+D│   ───────────────────────────────   │
│──────────────────│                                     │
│ Notes          + │   extra fields, attached files      │
│ ⌄ Linux          │   + Add                             │
│    Title       · │                                     │
│ Assistant    …+J │                                     │
│──────────────────│                                     │
│ Everything saved⚙│                                     │
└──────────────────┴─────────────────────────────────────┘
```

Without an open vault the whole window is the vault page: title and number with "new vault" at the right, the search with sort and filter beside it, then the vaults. Before the vaults are known it is the welcome page.

## Components

| Component | Class | Notes |
|---|---|---|
| Welcome page | `.welcome`, `.welcome-mark` | sign-in, waiting and errors in the middle of the window: a note in a thin ring, a title, one line, one button. While something is waited for a part of the ring turns, and the title says for what: the browser, Proton, the vaults |
| Head of a page | `.page-head`, `.page-count`, `.tool` | name, number of folders, notes or vaults, the tools; a filter that hides something shows its name on the button |
| Vault page | `.picker`, `.picker-head`, `.place-row`, `.tile` | the head stays while the list scrolls; first letter on a tile and the number of notes; while the notes are read the first time the number says how many vaults are done, a thin line under the head grows, and no row moves or leaves until all are read; the CLI does not give the vault's own icon and colour |
| Vault button | `.vault-button` | the five vaults used last, "all vaults" and "new vault" right under it, as wide as the button |
| Shortcut | `kbd` | a small key in code type, at the right of its action; in the sidebar only faint letters until the pointer is over the row |
| Tree | `.tree-row`, `.current`, `.tree-mark` | folders first; under the pointer the quick icons show; notes and folders can be dragged onto a folder; the indent stops growing after eight levels, so the names stay readable |
| Path | `.crumbs`, `.trail`, `.crumb`, `.crumb-here` | the arrow goes one step back; under the pointer it lists every place above, and so does the name at the end of the path. When there is no room the topmost steps go away. On a phone the arrow and the name open the list, see there |
| Name typed in place | `.name-input` | Enter or leaving it takes it over, Escape does not |
| Not in Proton yet | `.dot`, `.is-failed` | grey: on its way or waiting; red: refused, "try again" in the menu |
| Selection | `.selected`, `.selection` | Ctrl or Shift with a click; the bar above the bottom bar moves, trashes or clears it |
| Read / write | `.note-tools` | one button with the icon of the mode that is on |
| Folder content | `.place-row` | folder with its number of notes; note with its date, and with its start when the setting is on |
| Note | `.note-title`, `.note-body` | a double click starts writing, Escape stops it |
| Headings and lines in a note | `.md-heading`, `.md-rule` | `#` is 22 px, `##` 20 px, the rest the size of the text; all strong, with room above. `---` is a thin line |
| Task | `.md-box`, `.md-done` | a thin square before the words; a click ticks it in reading too. Done: filled with a check, the words faint and struck through |
| Table | `.md-row`, `.md-cell` | rows with a faint line under them, a stronger one under the head, no lines between columns. Tab and Enter go from cell to cell, after the last one comes a new row; rows and columns are added and deleted in the right-click menu |
| Link in a note | `.md-link`, `.link-picker` | the colour of the text with a faint underline; faint letters when the note is not there yet, a click then writes it. While writing Ctrl with the click. After `[[` a menu offers the notes |
| Picture in a note | `.md-picture` | on a line of its own, at most as wide as the text and 512 px high, small corners, no frame; a click opens it large |
| Linked from | `.note-links`, `.link-row` | at the end of the note a small name and the notes with a link here; nothing when there is none |
| Extra field, files | `.field-card`, `.file-row` | a line above, then one row: the icon, a small name over the value, and the tools at the right, from show to change to copy |
| Add | `.add-button`, `.field-form` | right under the text or the fields; its menu opens at its right, upwards when there is no room. The form has the shape of a field: the icon, what it is, then its fields under each other, full width, cancel and an outlined save at the right. A field is changed in the same form, in the place of its row, with a red "Delete" at the left of the buttons; a hidden value stays covered until its eye is pressed |
| No connection | `.offline` | an empty dot and the words, with how many wait to be saved: beside the name in the title bar, on a phone a line at the bottom of every page. It is there only while Proton cannot be reached |
| Bottom bar | `.account`, `.account-sheet` | one word on saving; under the pointer it opens upwards into one surface with the account, refresh and its time, sync, opening a file, settings and sign-out |
| Search window | `.palette` | without a word the new notes, the notes opened last and the vaults; with one the titles, the vaults, then the texts with the line that has it; the filter at the right of the field chooses where to look: all, title, content, the open note; on a phone it is a page, see there |
| Search in a note, on a phone | `.find-bar`, `.is-found` | takes the place of the path, so the note stays in view: close, the word, which of the places is shown (`2/4`), the one before, the next. Every place is on `--mark`, the current one has an outline too |
| Dialog | `dialog` | one question, its fields, cancel and one filled button; what deletes is red |
| Shown file | `.dialog-file`, `.viewer-bar`, `.viewer` | one bar at the top: name and size, "…" with what can be done with it (save, attach, copy a text) and close; the picture, PDF, text, sound or video fills the rest up to the edges, without a frame; a kind it cannot show has an icon, the words and "save as" in the middle; on a phone it fills the screen and closes with an arrow at the left |
| Earlier versions | `.dialog-versions`, `.version-choice` | the shape of a shown file: under the bar the time as a menu of all versions, one newer, one older, copy, and "Restore" at the right; below it the note as it was |
| Graph | `.graph` | the shape of a shown file: a dot for each note, larger with more links, the open one in `--mark`; the pointer over a dot leaves only its neighbours, a click opens the note, the wheel or two fingers zoom |
| Import, export | `.dialog-transfer` | one small dialog from the question to the result: what was found and where it goes, then a line that grows with "Stop", then the counts and what did not come over with its reason |
| PDF on a phone, a protected one anywhere | `.pdf`, `.pdf-page`, `.pdf-lock` | pages under each other on `--paper`, white in both themes; a tap enlarges at that point; the password is asked in the middle: a lock, one line, and the field with an arrow in it |
| Right-click menu | `.context-menu` | icon, words, key |
| Format bar | `.format-bar` | over text selected with the mouse, wherever the button is let go; never over the sidebar |
| Assistant's window | `.ask-window` | bottom right over the panel, not a dialog, so the note stays usable; name, where the question goes, larger, close; its top left corner pulls it larger. The answers have plain icons: replace the selection, insert, new note, copy |
| Question box | `.ask-box`, `.ask-chip` | one line that grows, attach and send at its right; what goes with the question stands above it as chips that can be taken off |
| Assistant in a note | `.ask-pill`, `.ask-name` | where `@lumo` was typed: the name as a filled pill, the question box beside it, the answer growing under it until it takes the pill's place |
| Files held over the window | `.is-files` | a dashed line inside what takes them |
| Settings | `.settings`, `.settings-group`, `.setting` | a page over the whole window, as wide as the list of vaults: arrow and name, then groups of rows with a line between them and a small name over them. At the left of a row what it sets, at its right the choices. Escape, Alt+Left and the arrow go one page up |
| About, licences | `.setting-way`, `.licence-text` | pages under the settings: a row with an arrow at its right opens one. About has the version with the check for a new one, whose answer stands small under the version (`.setting-status`), the maker, the website and the source code as links in `--fg-dim`, and one paragraph that the project is independent of Proton and collects nothing. "What the app can access" has a small name and a sentence in `--fg-dim` for each thing (`.setting-words`). The licences have the app first, then a search and every program in it; each opens its text, set to the width of the page |
| Sync | `.sync-row`, `.sync-lines` | a page of the settings that also opens by itself: where saving stands, then what waits with its place and the reason in red under it, then what reached Proton, under the names of the days. A row has the icon of a note, folder or vault, two lines, and the time or what can be done at its right |
| Lock | `.lock-page` | the welcome page with a lock in the ring, over the whole window, with the title bar's buttons: one button, or on Linux the field for the password with an arrow in it. In the settings turning on, off and the password are asked in their rows |
| Toast | `.toast`, `.toast-error`, `.toast-busy` | 3.5 s, bottom centre; a file on its way stays until it is done |
| Loading | `.skeleton` | rows in the shape of what comes, and one line at the head of the page that says what is read |

## On a phone

`html.is-phone`: Android, or a window under 40 rem wide. The same greys, type and icons; sizes, places and the way rows are held together change.

- What is tapped is 48 px (`--row`, `--tool`, `--button`), a row of a list 56 px (`--row-tall`), one with two lines 64 px (`--row-note`), icons 20 px, the letter of a vault on a 36 px tile. Titles of the first page and of a note are 28 px. The values are in `tokens.css` under `:root.is-phone`.
- One column on `--bg`, without title bar, sidebar, panel corners, scrollbars or `kbd`.
- **Rows that belong together stand on one surface** (`.group`, `--surface`, `--radius-panel`), 12 px from the edges of the screen, with a thin line between them that starts under the name; the settings go without lines. A small name over it says what they are. This is only here: on a computer the panel is the surface, and lines are enough.
- **The first page is where one goes on**: the four notes opened or changed last, each with its place, then the vaults. While the notes are read the first time, empty rows keep the place of the first four.
- **A folder is in order of time**: its folders first, then the notes under "Today", "Yesterday", "Last 7 days", "Last 30 days", then the months of this year and the older years. Sorted by title they are one group without a name. A small key or a paper clip before the date tells that a note has fields or files.
- **New note is one button that floats** (`.phone-new`, `--fab` 56 px, filled with `--strong`) over the bar at the right, on every page with a list. It is the only filled thing on these pages. On the first page it asks which vault, the ones used last first.
- The bar at the bottom (`--phone-bar`, 64 px) has the vaults, the search, today's note, the assistant when it is on, and the account: an icon over a small label, the one of the first page on a soft pill while it is open. It is the same on every page and hidden in a note. Today's note opens from the first page too: the one there is, wherever it is, or it asks which vault gets it.
- Pulling a list down reads it again. A round sign comes with the finger and turns while Proton is read.
- Menus are sheets from the bottom with `--radius-panel` on top, a short handle and `--backdrop` behind. The sheet of the account starts with the name and how saving stands.
- **Every name once.** In a vault or a folder the bar at the top is the head of the page: arrow, name (`--text-head`), "…". In a note, whose title is in the page, the bar has the way to it instead, small: "Home › Flat". When there is no room the topmost names are cut, never the last.
- **What is rare is behind "…".** The first page: new vault, sort, show or hide the empty vaults. In a vault: new folder, sort, show or hide the start of the notes. Sort is a sheet of its own.
- **One search**, the one of the bottom bar. It fills the screen: arrow, field and, with a word in it, a cross in one bar, no filter. Without a word it has the last eight notes. With one it has a single list: vaults, then titles with their place under them, then texts with the line that has the word.
- A long press on a folder or a note in a list opens its menu; only a row that Proton refused shows "…". "Select" in the menu of a note makes a tap choose more: a circle with a check takes the place of the icon, and the bar at the top counts them, moves or trashes them. Android's back or the cross ends it.
- A date is the time for today, and has no year in this year. In a list sorted by the date of creation it is that date.
- **In a note** the date of its last change stands small under the title. The button in the bar shows what it does: a pencil while the note is read, a check while it is written.
- **While a note is written its tools stand on the keyboard** (`.format-bar`), as wide as the screen: undo, the marks, list and quote, and the assistant when it is on. Without a selection a mark goes on the word at the cursor, or opens there for what is typed next; a list or a quote takes the line.
- An empty vault or folder, and a search that finds nothing, has the ring of the welcome page with an icon in it and one line, in the middle.
- The assistant fills the screen.
- The settings and the pages under them have the arrow and the name in the size of the bar of a vault, without the bar at the bottom.
- A sheet can ask a question: it stands over the choices in the style of a group name.

### Widget

One widget with two parts, the search and today's note, each with an icon and words; under "today's note" stands the place it goes to. Four cells wide and one high: beside each other. From 120 dp of height: under each other. Its colours are `--bg` for the frame, `--surface` (light) or `--menu` (dark) for the parts, `--fg` and `--fg-dim` for the words, after the system's theme; the corners are the system's, 24 and 16 dp before Android 12. The values are in `res/values/widget.xml` and `values-night`.

## Website

`site/` imports `tokens.css`, so it has the same greys, type and corners, light and dark after the system. In the dark the page is darker than the app's window (`#0d0d0d`), and in both a picture has a grey frame, so it stands out. Its own sizes stand at the top of `site/src/style.css`. A header that stays, the pictures of the app one at a time with a title and one line beside them (under them below 56.25 rem), then the downloads, one row for each system with the file, its size, its SHA-256 and a button that gets the file itself, then features and the footer. The highlighter shows only in the pictures and the icon. Every picture has a dark and a light version, made from the sample data, 1180 × 760 for a window and 360 × 764 for a phone, with an empty strip where its status bar is.

## App icon

A note that comes up from the lower edge, with three lines, the middle one highlighted. Tile `#363636`, paper `#f4f2ec`, lines `#8d8a82`, the highlighter `--mark` with `--mark-ink` on it. No gradient, no letter, no lock. `src-tauri/icons/icon.svg` is the source: the PNG and ICO files are made from it with `npx tauri icon`, the Android one (`ic_launcher_foreground.xml`) is the same drawing on a 108 dp grid, with a one-colour version for themed icons.

## Marks in the text

Kept as plain characters: `==highlight==`, `**bold**`, `*italic*`, `<u>underline</u>`, `~~strike~~`, `` `code` ``, a fenced code block, `> quote`, `- list`, `1. list`, two spaces of indent. Applied from the format bar, the right-click menu or Ctrl+H, B, I, U; applied again they come off. Enter goes on with a list or a quote.

## Motion

Short, and only where something changes. `--ease` for all; `--dur-fast` 140 ms for colours, presses and what goes away, `--dur-move` 220 ms for what comes, `--travel` 12 px the way it comes from, `--press` 0.96 the size of a pressed button.

- A page comes from the right when going deeper and from the left when going back.
- Menus fade in and grow a little, dialogs fade in and come up by `--travel`; on a phone a menu slides up from the bottom. All of them go away with a fade.
- What opens in the tree comes down from its folder, and the arrow of the folder turns.
- A pressed button gets a little smaller; hover colours fade.
- A shown file, the password question and the message at the bottom fade in.
- The ring of the welcome page and the refresh icon turn while something is waited for, skeletons shimmer, the line of the reading grows.
- Rows never move by themselves, and nothing moves while someone types. Nothing moves at all under `prefers-reduced-motion`.

## Rules

- A new value is a new token here first.
- The assistant has no sign or colour of its own: a speech bubble from the same icon set and its name. Its row stands alone at the bottom of the sidebar, away from what works on the notes, and is only there when it is set up. A model of the user's own is called "the assistant" everywhere but in its window.
- No emoji, no second icon set in the page, no second accent colour.
