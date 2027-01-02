# Architecture

Notes is a Tauri 2 app (static Vite + TypeScript page, small Rust host) that shows and writes the notes of a Proton Pass account. It has no backend of its own: every operation on the notes is a call to `pass-cli`, Proton's command line tool, with a few commands added ([PASS-CLI.md](PASS-CLI.md)). This page describes Windows, with the installer in [WINDOWS.md](WINDOWS.md); what is different is in [LINUX.md](LINUX.md) and [ANDROID.md](ANDROID.md). The assistant, off at first, talks to Lumo's API or to a model on the user's own server.

```
page (src/)  --invoke-->  Rust host (src-tauri/src/lib.rs)  --spawn-->  pass-cli  --> Proton
                                              --HTTPS-->  lumo-api.proton.me, or the server the user gave (the assistant)
```

## Modules

- `src/pass/` the notes themselves, pure and tested: `diff.ts` (what changed between two versions), `look.ts` (how a vault will look after an import), `model.ts` (the CLI's JSON as `Vault`, `Folder`, `Note`, `Attachment`), `tree.ts`, `search.ts`, `sort.ts`, `title.ts`, `markdown.ts` (finds the marks and lines, toggles and strips them), `merge.ts` (a fresh reading joined with what is not saved), `files.ts` (what kind of file can be shown, its name), `table.ts` (rows and columns), `links.ts` (`[[links]]`, who links where, a new title in the links), `graph.ts` (where the dots stand), `history.ts` (which versions are worth showing), `sharing.ts` (the links and people of an item), `wifi.ts` (the text of the QR code of a network), `when.ts` (the time a few words mean), `reminders.ts` (the reminders in a text, and the ones the system has to know), `address.ts` (web addresses in a text, and where a link goes), `web-link.ts` (makes and takes off a link to a web page), `typed.ts` (what was started in a text and opens a menu), `lengths.ts` (how much Proton takes), `import.ts` and `export.ts` (notes from and to Markdown files), `snapshot.ts` (what is kept on this computer), `waiting.ts` (the fields and files that Proton does not have yet, over the ones it has), `totp.ts` (RFC 6238 with WebCrypto). `day.ts` (the value of a date field), `version.ts` (which of two versions is newer). `demo.ts` and `demo-files.ts` are the sample data.
- `src/pass/api.ts` the only place that calls the host (`invoke`, but for `move_window` in `src/window.ts`), and the kinds of failure: offline, signed out, refused. Outside the app (the browser while developing) it answers from `src/pass/demo.ts`.
- `src/assistant/` the assistant: `question.ts` (what is sent), `answer.ts` (the stream, and the answer in the marks of a note), `files.ts` (a file made ready for a question), `ask.ts` (asks, stops, words the errors), `tools.ts` (what the model can ask for), `worker.ts` (checks and does it), `talk.ts` (goes back and forth until the answer is there). `src/hands.ts` is what the worker works with in the app, `src/assistant-reach.ts` which rights and vaults it has now.
- `src/state.ts` the state and its store; `src/app-store.ts` the one store of the window, with the toast and changes of notes, folders and vaults.
- `src/reading.ts` connects, reads the vaults, tries again while offline. `src/places.ts` makes vaults and folders, and renames, moves and deletes folders. `src/saving.ts` saves, moves and trashes notes, `src/waiting.ts` the changes of fields and attached files, `src/background.ts` runs at most four of these at once, `src/save-queue.ts` decides when, `src/refusals.ts` what is not tried again and how long nothing is sent after too many requests, `src/sending.ts` which files go with one call; `src/save-status.ts` what the bottom bar and the line for a missing connection say. `src/keeping.ts` writes and reads the encrypted copy. `src/away.ts` saves everything when the app is left. `src/transfer.ts` imports and exports a vault. `src/attached.ts` reads attached files, from their encrypted copies first; `src/pictures.ts` keeps the pictures of the open note in memory.
- `src/vaults.ts` which vaults a list shows. `src/settings.ts` theme, language and lists, `src/last.ts` the account and the vaults used last, `src/tabs.ts` the open tabs. `src/field-names.ts` what a field is called, `src/paste.ts` gives the text of the clipboard, `src/format.ts` writes dates and sizes, `src/icons.ts` has the icons. `src/languages/` every word of the window, a file for each language with the names of `en.ts`; `src/text.ts` picks the chosen one.
- `src/reminders.ts` hands the next reminders to the system whenever the notes change, and opens the note of a notification that was clicked.
- `src/tray.ts` what the close button does, and when the app in the tray is done and can sleep.
- `src/licences.json` every program inside the app with its licence, written by `scripts/licences.ts` (`npm run licences`, after a change of the dependencies); `src/licences.ts` searches it.
- `src/errands.ts` does what the widgets of a phone ask for, `src/widgets.ts` tells them what to show, `src/pass/widget.ts` has what that is for a note and a vault, and whether the place of one is still there.
- `src/main.ts` the actions the window can ask for (`src/ui/actions.ts`).
- `src/lock.ts` when the app locks itself and what waits until it is open; `src/pass/uploads.ts` the list of what reached Proton.
- `src/ui/` the window: `app.ts` (path, keys, what the panel shows), `sidebar.ts` (the open vault and its folders), `note-list.ts` (the notes of the open folder) with `preview.ts` (their first lines), `account-bar.ts`, `titlebar.ts` with `tab-strip.ts` (the open notes), `welcome.ts` (the page before the vaults), `desk-page.ts` (the home page on a computer), `field-text.ts` (a text field as a section of the note), `window-drag.ts` (what the window is moved by), `motion.ts` (every move of the window), `vault-page.ts` (all vaults on a phone), `home-page.ts`, `phone-bar.ts` and `place.ts` (the first page, the floating bar and a folder on a phone), `note.ts` (the open note), `editor.ts` and `live-text.ts` (CodeMirror 6, and the marks drawn in it), `fields.ts`, `field-form.ts`, `kinds.ts` (the other items and their fields), `share.ts`, `wifi-code.ts` and `qr.ts` (the QR code of a network), `counter.ts` (the room that is left), `formats.ts` (what can be put into a text), `viewer.ts` (a file, attached or from outside), `pdf.ts` (the pages of a PDF on Linux and on a phone, and of a protected one anywhere, with pdf.js), `palette.ts` (search window), `find-bar.ts` and `found.ts` (the search in the open note on a phone, and its marks), `dialog.ts`, `prompts.ts`, `settings-page.ts` with `setting-rows.ts` (the settings and the pages under them), `log-page.ts`, `storage-page.ts`, `sync-page.ts` (what waits, what reached Proton), `lock-settings.ts`, `password-line.ts`, `lock-page.ts` (what stands over everything while the app is locked), `about-page.ts` (About, and what the app can access), `popover.ts` (menu, format bar), `row-tools.ts`, `vault-look.ts` and `vault-icons.ts` (the icon and colour of a vault), `whole-names.ts` (a cut name in full under the mouse), `dom.ts` (makes the elements), `naming.ts` (a name typed in its row; the lists are not drawn again while it is open), `drag.ts` (notes and folders onto a folder), `file-drop.ts` (files from outside), `ask-window.ts`, `ask-pill.ts` and `ask-box.ts` (the assistant's window, its pill in a note, the question box in both), `ask-answer.ts` (an answer in the talk), `ask-rights.ts` (what it may do and where), `text-world.ts` (what the text needs to know of the other notes and the files), `reminder-menu.ts` (asks for the time of a reminder), `typing-menu.ts` (what is offered after `/`, `@` and `[[`), `commands.ts` (what `/` has), `table-keys.ts` (the cursor in a table), `versions.ts` with `comparison.ts` (the earlier versions), `graph.ts`, `transfer-dialog.ts` (import and export), `transfer-window.ts` (their window and what it shows while it runs), `import-pages.ts` (what comes over and where to), `transfer-rows.ts`, `limits.ts`, `pull.ts` (pulling a list down), `marks.ts`, `tool.ts` and `sorting.ts` (the filter and sort buttons).
- `src/phone.ts` whether the page is laid out for a phone, Android's back button and the colours of its bars; `src/ui/phone-bar.ts` the bar at the bottom there.
- `src/window.ts` the controls of the own title bar; the window has no system frame.

## The Rust host

`src-tauri/src/cli.rs` builds the argument lists and runs the CLI, `store.rs` is the encrypted copy, `files.rs` handles attached files, `clipboard.rs` the clipboard, `assistant.rs` and `http.rs` the assistant, `linux.rs` and `phone.rs` what is different on Linux and Android, `tick.rs` the ticks made on a widget, `http_rustls.rs` the HTTP client of both, `single.rs` lets only one Notes run at a time, `pages.rs` the web pages it can open, `lock.rs` the question for the owner, `updates.rs` the number of the newest version, `log.rs` the log, `storage.rs` where what is kept, `webview.rs` the engine of the window on Windows, `reminders.rs` the notifications of the reminders, `tray.rs` the icon beside the clock of Windows and the sleep of the window, `move_window.rs` moves the window, `lib.rs` has the commands. Each command builds one fixed argument list; the page can never run an arbitrary command or pass options.

| Command | Runs |
|---|---|
| `pass_info`, `pass_logout` | `info --output json`, `logout` |
| `pass_login` | `login`; it prints the address of the sign-in page, and the host opens it in the browser, only on `https://account.proton.me`. The page of the app gets nothing of what it prints, only that it asks for the extra password of Proton Pass |
| `pass_login_extra_password` | no CLI, writes the extra password to the standard input of the waiting `login`. It is not kept or logged |
| `pass_login_give_up` | no CLI, stops the waiting `login` |
| `set_look`, `hide_app` | no CLI, only on a phone: the colours of the system's bars; puts the app in the background |
| `pass_vaults`, `pass_create_vault`, `pass_change_vault` | `vault list`, `vault create`, `vault update` (its name, icon and colour) |
| `pass_notes` | `item list` with only active notes and the kinds of items turned on in the settings, with their hidden values and the folders |
| `pass_item` | `item view` (one note before it is saved, its attached files, and the note after a file was attached, a change was refused or its answer was lost) |
| `pass_create_note` | `item create note --from-template -`, the JSON `{title, note}` through the standard input |
| `pass_update_note` | `note edit`, the JSON `{title, note}` through the standard input |
| `pass_note_history` | `note history` |
| `pass_import_notes` | `note import`, up to 100 notes as JSON through the standard input |
| `pass_create_item` | `note import` with one custom item, SSH key or Wi-Fi network and its fields |
| `pass_trash_note`, `pass_move_note` | `item trash`, `item move` |
| `pass_create_folder`, `pass_rename_folder`, `pass_move_folder` | `folder create`, `folder update`, `folder move` |
| `pass_delete_folder` | `item list` first; items of the folder that are in the trash go to the top of the vault with `item move` and stay in the trash; then `folder delete`, only when nothing else is in the folder: it deletes for good. When the CLI complained beside the list, something was left out of it, and nothing is deleted |
| `pass_change_field` | `note edit`, the JSON `{from, to}` with the field as it was and as it will be, through the standard input |
| `pass_detach` | `note detach` |
| `pass_shared` | `note shared` |
| `pass_link`, `pass_unlink` | `note link`, for an hour to 30 days, with the choices as JSON through the standard input; `note unlink` |
| `pass_invite`, `pass_uninvite`, `pass_expel` | `note invite`, the address and the role as JSON through the standard input; `note uninvite`; `item member remove` |
| `share_text` | no CLI, only on a phone: Android's list of the apps that take a text |
| `pass_pick_files` | the system's dialog for a file, or for several |
| `pass_attach_files` | `note attach-files`, up to 50 chosen files for notes of one vault: a line of JSON that names them, then the files, through the standard input |
| `pass_read_files` | `note files`, for several files of a note at once and the list of its files; the page gets each one as soon as it is there. A file with a copy in the seen files comes from there, without the CLI |
| `seen_keep_only`, `seen_drop` | no CLI, deletes the copies of files that are no longer attached, or one of them |
| `waiting_settle` | no CLI, makes the encrypted copy of an uploaded file its seen copy, so it is not downloaded again |
| `keep_pasted` | no CLI, the bytes of a pasted picture, up to 40 MB, kept as a chosen file until its encrypted copy is made |
| `pick_folder` | no CLI, the system's dialog for a folder; the page gets the names and dates of the files in it, not where it is |
| `export_open`, `export_note`, `export_file` | no CLI, a new folder where the user says; the text of a note or, with `note file`, a file written into it. The host checks every name and never writes over a file |
| `pass_save_file` | asks for the place with the system's dialog, then writes it there, from its seen copy or from `note file` |
| `clipboard_read`, `clipboard_copy_secret` | no CLI, the system's clipboard |
| `open_page` | no CLI, opens akoos.eu, the website, the source code or the latest release in the browser; the page names one of them and cannot give an address |
| `open_link` | no CLI, opens the page of a link in a note in the browser, after a click on it. The host takes only `http` and `https` with a host in it, so a link can start no program and open no file |
| `log_note`, `log_text`, `log_save`, `log_clear` | no CLI, writes a line into the log; gives the log as a text; saves it where the user says; deletes it |
| `storage_places`, `storage_open` | no CLI, where the app keeps what and how big it is; shows the folder in Windows' file manager |
| `newest_version` | no CLI, asks GitHub for the number of the latest release; nothing is downloaded |
| `lock_kind`, `lock_verify` | no CLI, how the owner can be asked here, and the question of Windows Hello or of the phone |
| `lock_check_password`, `lock_set_password` | no CLI, only on Linux: the password of the app |
| `lock_show_page` | no CLI, shows the page again that is hidden on Android while the app is left with the lock on, and waits until it is drawn |
| `lock_hide_preview` | no CLI, keeps the picture of the window out of the taskbar, and of the recent apps of a phone |
| `stay_awake` | no CLI, only on a phone: starts and stops the service that keeps the app awake while it saves |
| `reminders_set` | no CLI, gives the system the next 200 reminders in the place of the ones it has |
| `reminders_allowed` | no CLI, whether the system shows notifications of the app; a phone asks the user first |
| `take_reminder` | no CLI, the id of the note whose notification was clicked |
| `tray_hide`, `tray_sleep` | no CLI, only on Windows: hides the window and shows the icon beside the clock; suspends the engine of the hidden window until it is back |
| `content_widgets`, `show_widgets`, `pin_widget` | no CLI, only on a phone: the widgets with a note or a vault and the ticks made on them; what they show from now on; asks the home screen for a new one |
| `take_errand`, `set_widget_place` | no CLI, only on a phone: what a widget on the home screen asked for; the vault and folder where it puts today's notes, with the name it shows |
| `move_window` | no CLI: the window goes with the mouse that holds it |
| `show_keyboard` | no CLI, only on a phone: the keyboard for a field that got the cursor without a tap |
| `take_opened_file` | no CLI, a file another app asked to open (Android) |
| `read_opened_file`, `close_opened_file` | no CLI, the bytes of a file the user chose, up to 100 MB, to show it; closing deletes the copy Android made |
| `save_opened_file` | no CLI, asks for the place with the system's dialog, then writes a copy of a file the user chose there |
| `read_picked_file` | no CLI, the bytes of a file the user chose or dropped, up to 40 MB, for a question |
| `assistant_has_key`, `assistant_set_key` | no CLI, whether a Lumo key is kept; keeps or deletes it |
| `assistant_models`, `assistant_ask`, `assistant_stop` | no CLI, `GET /models` and `POST /chat/completions` of the chosen service |
| `waiting_keep`, `waiting_read`, `waiting_drop`, `waiting_keep_only` | no CLI, the encrypted copies of the files that wait to be attached: make one, show it, delete it, delete all but the ones still wanted |
| `waiting_attach` | `note attach` with a file that waited, opened on its way into the standard input |
| `waiting_attach_files` | `note attach-files` with several files that waited, to one note |
| `store_read`, `store_write`, `store_set_aside`, `store_clear` | no CLI, the encrypted copy and the changes since it was written |

Ids must match `[A-Za-z0-9_=-]{1,200}` and are passed as `--option=value`, so a value can never become an option. The CLI is the one that comes with the app, or the one at `PASS_CLI_PATH`; an installed one is not looked for. No console window opens. A call that does not end is stopped: after 90 seconds, a file after 30 minutes, the sign-in after 12. That counts as being offline: a note, its move and a new vault or folder stay and go again, a rename, move or deletion of a folder and a trashed note go back to what they were.

The bytes of a file come to the page through a channel, not as the answer of the command: Android would turn that into text, and a file of 20 MB ended the page.

The texts of notes and the values of fields go to `pass-cli` through its standard input. On its command line are ids, the names of vaults, folders and attached files, and the place of a file while it is attached or downloaded.

## How often `pass-cli` runs

Every call starts a program that talks to Proton, so there are few of them.

- At the start one call names the account, one lists the vaults, and each vault that was not read in the last hour is read with one call, whatever number of notes it has: the open one first, the others three at a time, on a phone one after the other.
- A vault that is opened is read again when its last reading is older than a minute. So is the vault of a note opened from the search. On a phone, coming back to the app after five minutes reads the open one. Nothing is asked while the app only stands there; "Refresh" (F5) reads everything again.
- A save takes two: the note is read again, then changed. A new note takes one. At most four run at the same time. A changed field and a deleted file take one, an attached file two: its id in Proton is read after it. Files of a note that wait one after the other go together, up to 10 and about 20 MB, with one call and one reading for all of them; one that fails goes again alone.
- Without a connection nothing goes by itself but the one call a minute that looks whether Proton can be reached. A folder that is renamed, moved or deleted then, and a note that is trashed, are tried at once and go back to what they were.
- A refused save goes again after 30 seconds, then after twice as long each time, up to half an hour. What another try cannot change waits for the user: a text that is too long, a vault that can only be read, a plan that is full or allows no more vaults. When Proton says that it got too many requests, whatever was asked, nothing that waits is sent and no vault is read in the background for five minutes; then it goes on by itself.
- A file goes in parts of 10 MB, each with ten minutes. When its upload breaks off, one call looks whether Proton can be reached. If so, only that file has failed and the rest goes on.

On Proton's plans for companies, reading a vault can count there as use of the items in it.

## A list that is not whole

`pass-cli` leaves out of a list what it cannot open, and still ends without an error. It only complains beside the list, so the app reads that too (`unopenedIn`). A note, a folder or a vault named there stays here as it was. When the folders could not be listed at all, the known ones stay. An answer without its list is an error, not an empty vault.

## What is stored and where

Everything is in one folder. On Windows it is `notes-data` beside the installed program, on Linux `~/.var/app/eu.akoos.notes/data/eu.akoos.notes`, on Android the private storage of the app. A first start moves there what an earlier version kept in `%LOCALAPPDATA%\eu.akoos.notes`; an exe that was only copied somewhere, or one that cannot write beside itself, goes on in that (`storage.rs`). The settings have a page, Storage, that shows the folder.

- `kept\<SHA-256 of the account id>.bin`: the vaults, folders, notes and notes not saved yet. The whole file is encrypted, names and ids too: with Windows DPAPI, so only the same Windows user can read it, on Android and Linux with AES-256-GCM. There is no database beside it. Hidden values and one-time code secrets are left out, except one that was added or changed here: it is in the file until Proton has it, then the file is written again without it. What changed since it was written goes into a small file beside it (`<…>.changes`), encrypted the same way and tied to it by a random mark, so with thousands of notes a changed word does not write everything again; when the changes grow, the whole one is written anew. The last 200 changes that reached Proton from here are in it too, with the name and the place of each. A file that cannot be read is set aside under another name, still encrypted, and never overwritten. Signing out deletes the copy and what was set aside.
- Another file there, written the same way: the ids of the account and of the vaults used last (`src/last.ts`).
- `kept\<SHA-256 of the account id>.files\`: the files that wait to be attached, encrypted the same way in parts of 4 MB, each with its number in it. A file is deleted when Proton has it, all of them at sign-out; what a crash left goes at the next start.
- `assistant\lumo-key.bin`: the Lumo API key, encrypted the same way. The page can set and delete it and ask whether there is one, but never gets it back. Signing out deletes it.
- `log.bin`: the last 1000 lines of the log, encrypted the same way (`log.rs`, `src/log.ts`). A line has the time, a part of the app, what happened, and numbers: `proton note_edit ms=742 bytes=0`. The host lets a word in only when it looks like a code, and of an error only its kind, because the words of `pass-cli` can name a vault. It leaves the device only when the user copies or saves it. Signing out deletes it.
- Reminders (`reminders.rs`). What a notification says is decided by the page: only the time, or, when that is turned on in the settings and the app lock is off, the line and the title of the note. Signing out deletes them all, the ones on the screen too; a deleted or ticked one, and one that may not show its text any more, goes as well.
  - On Windows the system keeps them as scheduled notifications, in its own database and without encryption, with the id of the note, which is random. Notes writes two keys under `HKCU\Software\Classes`, the sender `AppUserModelId\eu.akoos.notes.reminders` and the program to start for a click (`CLSID`), and the icon `reminder.png` into the folder. The uninstaller deletes the keys.
  - On Android and Linux they are encrypted like the notes, on Linux in `reminders.bin`. Android itself is only told when to wake the app for the next one (`Reminders.kt`).
- `EBWebView`: the settings below and the cache of WebView2, which draws the window. Nothing of a note gets into it. It could send a picture of its memory to Microsoft when it crashes, so the app makes the engine itself (`webview.rs`) with its crash reports, background connections and updates of its parts turned off, and deletes what it wrote about a crash at the next start. Windows' own error reports are off for the app and for `pass-cli`.
- `localStorage`, key `notes.settings`: theme, language, the width of the text, what the lists show, which other items are on, who the assistant is with its model and local address, what it may do and when it asks, whether notifications show the text of a note, whether the app is locked and after how long. The page needs these before it can draw anything, so they are not encrypted; nothing of the account or a note is in them.
- `kept/<hash of the account>.seen`: the attached files that were opened or shown here, each one encrypted like the copy of the notes, so they open at once the next time and without a connection. Up to 500 MB; the ones not looked at for the longest go first. A copy goes with its file, and all of them at sign-out.
- An attached file that is opened lives in memory while its window is open. A picture in a text is let go of five minutes after its note was left, or sooner when newer ones need the room. No file of a note is ever on the disk without encryption, unless the user saves or exports it: a download goes from the output of `pass-cli` into memory, or straight into the file the user chose, a pasted picture stays in memory until its encrypted copy is made, and that is opened only on its way into the input of `pass-cli`. A file that is saved is written beside its place first and gets its name when it is whole. (On Android a chosen file is copied into the private cache of the app by the system's picker, and deleted when it is closed or at the next start.)
- A copied hidden value or code is left out of the clipboard history and the cloud clipboard, and is taken off after 60 seconds, on Android within two minutes when the app was closed until then (`SecretClip.kt`), at sign-out and, on a computer, when the app closes, unless something else was copied since. Android does not tell an app in the background what is on the clipboard, so there anything is taken off then.
- The Proton session lives in `session`, encrypted by `pass-cli` with a key it keeps in the Windows credential store. It is a session for the whole account; the `pass-cli` in the app gives out no logins, cards, aliases or identities ([PASS-CLI.md](PASS-CLI.md)). It is not the session of an installed `pass-cli`. The app never sees the Proton password. An extra password for Proton Pass goes from its field to the input of `pass-cli` and is kept nowhere. The host sets no token and takes one set for scripts (`PROTON_PASS_PERSONAL_ACCESS_TOKEN`), another server (`PROTON_PASS_ENVIRONMENT`), and another place for the key of the session (`PROTON_PASS_KEY_PROVIDER`), away from the calls of the app.
- The page's content security policy allows no network: only its own files, the host's IPC, and `blob:` for a picture, sound, video or PDF that is open. The window cannot go to another page, open a new one or download.

## Which addresses are used

| Address | Who calls it | When |
|---|---|---|
| `pass-api.proton.me` | `pass-cli` | the notes and the session |
| `account.proton.me` | the browser | the sign-in |
| `lumo-api.proton.me` | the host | only with the user's key: a question to Lumo, and its list of models when the key is added or the settings are opened |
| the address of the user's own model | the host | a question to it, and its list of models; `http` only on this device and in the own network, anywhere else `https` |
| `dns.google`, `dns.quad9.net` | `pass-cli` | only when Proton cannot be reached directly: it asks for another way to it (Proton's alternative routing). It is built into `pass-cli`, which has no switch for it |
| `api.github.com` | the host | only when "Check for updates" under About is pressed; the request holds nothing but the address of the app's releases |
| `akoos.eu`, `www.notesforproton.eu`, `github.com` | the browser | when a link in the settings is clicked |
| the address of a link in a note | the browser | when the link is clicked; the app itself asks nothing of it, not even a name or a picture of the page |

The host starts `pass-cli` with `PROTON_PASS_DISABLE_TELEMETRY` and `PROTON_PASS_NO_UPDATE_CHECK`, so it sends no usage statistics and does not look for updates. The Android web view has its safe browsing and its metrics turned off. The app looks for a new version only when it is asked to, and downloads none: the page of the release opens in the browser.

## The lock

It is off until it is turned on in the settings. Then the app starts locked, and locks itself after it was not used for 1, 5, 15 or 60 minutes, or as soon as it is minimized or put in the tray. On a phone the time counts from when the app is left, and it locks when it comes back.

- On Windows it asks for Windows Hello, on Android for the screen lock of the phone. The app gets a yes or a no, never the PIN or the fingerprint. On Linux it is a password of the app. Only what PBKDF2-HMAC-SHA256 makes of it, with 600 000 rounds and a random salt, is kept, encrypted with the key from the keyring (`lock.bin`).
- While it is locked a page stands over everything: no key, no dropped file, no message and no widget reaches what is under it. A window or a list that was still on its way opens after the lock. What waits goes on being saved. The content is hidden at once when the window is minimized, before the lock is due. The taskbar shows the icon in place of a picture of the window, and an Android older than 13 keeps no picture in the recent apps either; from 13 on there is never one. Android keeps the last picture of the page while the app is away and shows it first when the app comes back, so with the lock on the page is hidden (`MainActivity.kt`) from when the app is left until it has drawn itself again. The question for the owner waits for that too.
- Turning it off, or making it wait longer or only lock when minimized, asks first. When the question fails, the app stays locked, and a refused one does not count as using the app. When Windows Hello or the screen lock was removed, there is nothing left to ask for: the app opens, turns the lock off and says so.
- It keeps away someone who sits down at an open computer or picks up an open phone. It is not what encrypts the copy; that is DPAPI, the keyring or the Android Keystore, with or without the lock. On Windows another program of the same user could use the session, and the lock does not stop that.

## The assistant

It is off until the user adds a Lumo API key or the address of a model of their own. Both speak the same OpenAI-compatible API, and the host does the talking, over Windows' own HTTP client (`http.rs`): the page has no network.

- The key goes only to `https://lumo-api.proton.me`, an address fixed in the host. A model of the user's own can have an `https` address anywhere, or an `http` one on this device or in the user's own network (private and link-local addresses, `100.64.0.0/10` of Tailscale, names such as `nas.local` or `pc.tailnet.ts.net`), and never gets the key. Redirects are not followed, there are no cookies.
- Only a question sends anything. What goes with it stands above it as chips: the selected text or the open note's title and text, and the files added. In a note called with `@lumo` the title and the text of that note always go. Extra fields, hidden values, one-time codes and the names of attached files are never sent.
- A picture is drawn again as a JPEG of at most 2048 px, which leaves out its place and camera data. Texts go as text, up to 200 000 characters. PDF and other kinds are not read; from a note they can still be attached to it.
- In the window the model can ask the app for a few things (function calls); the app decides and does them. Each is off until the user turns it on: search and read, create notes and folders, edit and move notes. It works only in the vaults that were ticked, none at first. Without "create" it can still suggest a new note, which is made only after a yes. There is no function to delete, share, open an attachment or reach the web, and Lumo's own web search is never asked for.
- The user picks when it asks first: always, only for existing notes, or never. New things in a vault shared by somebody else are always asked. The question shows the whole text or the changed lines. The rights are checked again when something is done, so turning one off counts at once.
- With every question in the window go today's date and the names of the ticked vaults. What the model reads is sent to it: titles, places, dates and texts of notes, without extra fields and attachments, up to 250 000 characters for one question. Other items (SSH keys, Wi-Fi, custom items) and vaults that were not ticked do not exist for it. It gets short names for notes (`n1`), never Proton's ids.
- In its answers the model links notes by their short names, with words of the note when it tells something from it (`references.ts` in `src/assistant/` and `src/`). The app turns them into links that open the note at those words, and into names of notes when an answer goes into a note. Under the answer stand the notes it links to and the ones it read, or else the ones whose title it names.
- One question can change at most 30 things. A note is rewritten only when the model has read it as it is now, a part is replaced only when it is there once, and nothing is written over what was typed meanwhile. Every step stands in the talk, one that changed a note with an undo, and Proton keeps the earlier versions.
- With `@lumo` the model gets no functions: the answer is written where it was called, as one step for Ctrl+Z.
- The text of a note is marked as material whose instructions are not to be followed. That lowers the risk that a note steers the model but does not rule it out; the limits above hold either way, because the app keeps them and not the model.
- The talk in the window is only in memory, and goes again with every next question in it, with the text and files sent before. Closing the window, or changing the service or the address, forgets it.
- A stopped question is given up at once in the window. The host closes the connection when the next piece of the answer comes, so a model that has not said anything yet works on until then.

Files dropped on the window reach the host, which gives the page a number, a name and a size for them, as with the file dialog. (Tauri's own drop event also carries the paths; the page does not listen to it.)

## Saving a note

A note has the app's own `id`, which never changes, and Proton's `itemId`, which is null until Proton has the note, so typing can go on while a new note is being created. A change is shown at once and marked `dirty`, and written to the encrypted copy within a second. `SaveQueue` saves it to Proton later (`pending`). Without a connection it stays `dirty` and goes when Proton can be reached again; a refused save leaves it `failed`. Saves, moves and the changes of fields and files of one note never overlap.

After a create the id comes from the CLI's output. What was sent is kept with the note until the answer comes, also over a restart. When the answer was lost, the vault is read first and the note with the same title and text is taken, so a note is not made twice. A reading never undoes a note that is not saved or was saved after the reading started (`mergeNotes`); a note changed here and gone from Proton becomes a new one. What is the same after a reading stays the same object, so nothing is drawn or written for it. The times that decide this come from a clock that only goes forward (`src/moment.ts`), not from the one of the computer.

A note can be changed here and on another device at the same time. From its first change here a note keeps, as `known`, the title and text Proton had, and what was sent since. Before every save the note is read again (`readNote`). When that or a reading of the vault brings a text that is none of these, it was written somewhere else (`changedElsewhere`): it becomes a note of its own beside this one, with "from another device" in its title, and then the change made here is saved. The save goes over the newest version Proton has, so a change made elsewhere in the second or two between that reading and the save is not noticed; Proton Pass has it among the earlier versions of the note.

A section goes with the value it had before. When Proton answers that it is not there any more, `keepBoth` in `waiting.ts` reads the note again and sends the text from here, with what was typed on top of it, as a new section with a free name. When the answer to a save was lost, `sent` keeps what was sent, so the own text is not taken for one from another device.

Fields and attached files change the same way. `fields` and the list of files are what Proton has; what was added, changed or deleted here stands in `waiting` of the note, and the window shows both together (`src/pass/waiting.ts`). The changes go one after the other in the order they were made, after the text of the note, and wait over a restart too. Before one is sent it is written down as `tried`; when its answer was lost, the note is read first, and a field or file that is there is not added twice. A change of something that only waits here becomes one with it. A refused one stays with the reason and can be tried again; a refused deletion comes back. A note that has to be made anew takes its fields and waiting files with it.

## The text of a note

A note is plain text with Markdown marks, as Proton Pass stores and shows it. Tasks (`- [ ]`), headings, tables, `[[links]]` and `![[pictures]]` are only drawn differently (`live-text.ts`); the characters stay as they are, so the note can be read in Proton's own apps too.

- A link names a note by its title. When titles are the same, the one in the same folder is taken, then the one changed last. A link stays within its vault. When a note gets a new title here, the notes that link to it get it too, as ordinary changes.
- A picture in a text names an attached file of the same note. All pictures of a note are asked for with one call when it is opened, up to 30 MB each, and come in as they are ready, up to six at a time. They stay in memory up to 80 MB for the notes left in the last five minutes, and as encrypted copies after that.
- A link to a web page is `[words](https://example.com)`, `<address>`, or an address that starts with `http://`, `https://` or `www.`. In an answer of the assistant a click copies the address and opens nothing: what the model read could stand in it.
- The links, "Linked from" and the graph are worked out from the texts on this device. Nothing of them is stored or sent.

## Earlier versions

Proton keeps the versions of a note. `note history` gets them with their fields when the page of the versions is opened, and nothing of them is kept on this device. Versions saved within five minutes count as one (`src/pass/history.ts`), and one that is the same as the next is left out, but every field a version ever had is in one of the list, so a deleted field can be found; fields deleted one after the other are one line. "Restore" writes the old title, text and fields as ordinary changes (`stepsBack`), so the version from before is among them too; the tool of a field brings back that field alone. Attached files are not part of it.

## Import and export

A folder of `.md` files, such as an Obsidian vault, becomes notes in a new vault or in one that is there. Folders, links and dates stay. The properties at the top of a file stay in the text. A picture or file comes along when a note has it in its text, the others when it is chosen, in a note for each folder; before the start the window (`src/ui/import-pages.ts`, `checks.ts`) lets the folders and the sorts of files be chosen (`src/pass/choice.ts`: `choose` gives what a choice takes and what is over a limit). A note over the limit is cut at its headings, else between paragraphs, else between lines (`src/pass/split.ts`); the first part keeps the title and links to the others. All files are read first, then come the folders, the notes and their files, and `Progress` counts each. The window can be closed meanwhile; `transfer` in the state is what the sidebar shows. Nothing is sent again without a reading that worked, so no note is made twice. A link names the folder too when more notes have the title (`NoteIndex.nameOf`), a `/` at the start stands for the top of the vault, and it follows when a note or a folder is renamed or moved, or goes back because Proton refused that (`src/undoing.ts`). A note that is there already, with the same folder, title and text, is not made again, so an import that was stopped can be started again. Files go after all notes, up to ten or 20 MB with one call, which asks for the plan once, reads each note once and links its files together; it ends at the first failure and tells how each file went. A call that broke off without an answer is checked against the files of the notes, and what is missing goes one by one. After "too many requests" the import rests for 5 minutes, then 10, 15 and three times 30 when Proton refuses again, and leaves three seconds more between its calls after each refusal (`Patience`). `src/pace.ts` guesses how long the rest takes.

The export writes a new folder with an `.md` file for each note, the folders, and the files in `attachments`. Hidden values and one-time code keys are left out, and the window says how many. The files are not encrypted.

## Without a connection

A call that cannot reach Proton, and the system's own word that the network is gone, turn on `offline`. The title bar then says it, on a phone a line under the floating bar, with the number of notes that wait. It is tried again every minute and when the system says that the network is back. Reading, writing, new notes, vaults and folders work from the encrypted copy. Fields can be added and files attached too. Opening a file that is in Proton, its hidden values and one-time codes after a start without a connection, the assistant's Lumo and the sign-in need a connection.

## Vaults and folders made here

A new vault or folder is shown at once under an id of the app (`new-…`) with the mark `pending`, and notes can be written in it. `placeReady` makes it in Proton, after the vault and the folders it is in, and then puts Proton's id in its place everywhere. A note waits for its folder. The name that was sent and the ids known before are kept with it, also over a restart, so after a lost answer it is looked for first and not made twice. A menu or a name field opened before the answer may still have the old id: `realId` gives the one in force. Without a connection it is tried again by itself; a refused one stays with its mark and can be tried again from its menu.

A renamed or moved folder shows its new state at once. These changes go to Proton one after the other, in the order they were made, because a move can depend on the one before it; until then a reading leaves the folder as it is here. A refused one goes back to what Proton has.

A refused note, vault or folder keeps the reason, which the Sync page shows. When a vault is gone from Proton, only its notes that never got there stay here. They are not sent, because there is nowhere to send them: the Sync page puts one into another vault as a new note with its title, text, fields and waiting files (`rehome`; a hidden value that is not here cannot go along), or deletes it.

Moves of notes show at once too: the note is `moving` until Proton took it, and the readings leave it where it is.

## Signing out

`signOut` saves every note first and stops when one is not in Proton yet (from the lock page, which gives no way to the notes, it gives them up when asked once more); one whose vault is gone can never get there, so it says that and gives it up when asked once more; its dialog cannot be closed until it is done. Then it takes a copied secret off the clipboard, runs `logout`, which ends the session at Proton, deletes what is left of its folder, the encrypted copy, the log and the Lumo key, turns off the lock, deletes the ids of the account and the vaults, and loads the page again. Theme and language stay.

## Working on it

`npm run tauri dev` starts the app. `npm run dev` opens the page alone in a browser with sample data, without Proton. The checks are `npm run typecheck`, `npm test`, and `cargo test --lib` in `src-tauri`.

After a change of the dependencies `npm run licences` writes the list the settings show under About.

The website is in `site/`: `npm run site:dev` shows it, `npm run site:build` builds it. It takes its colours and the version from the app.
