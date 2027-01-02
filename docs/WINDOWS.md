# The Windows app

`npm run tauri build -- --no-bundle` makes one file, `src-tauri\target\release\notes.exe`. It looks for `pass-cli\notes-pass.exe` beside it.

## The installer

`npm run installer` makes `src-tauri\target\release\bundle\nsis\Notes_<version>_x64-setup.exe`. It installs to `%LOCALAPPDATA%\Notes` without administrator rights, adds Notes to the Start menu and to the installed apps, and has the languages of the app, after the system. It downloads Microsoft's WebView2 when the computer does not have it. An update is the new installer run over the old version: it closes Notes, gives a `pass-cli` that still works ten seconds, replaces it together with `pass-cli`, and leaves the notes and the settings. All that Notes keeps is in `notes-data`, in the folder it is installed to. The uninstaller removes the program and the shortcuts, and with its box ticked `notes-data` too, after `notes-pass.exe logout` has ended the session at Proton (20 seconds at most; without a connection only the one here goes). An exe that was only copied somewhere is not touched by either.

Its window is `src-tauri\installer\pages.nsh`, with a file of texts for each language beside it. It is dark or light after Windows and has one page: the folder, a desktop shortcut and Install. A typed folder is the same one however it is written (`IS_OTHER_FOLDER`). When an update goes to another folder, `notes-data` moves along and the old folder is removed.

It puts `pass-cli` beside the app. These files are not in the repository, so put them in `src-tauri\pass-cli` first:

1. `notes-pass.exe`, the `pass-cli.exe` built as [PASS-CLI.md](PASS-CLI.md) says, against the OpenSSL library in the next line.
2. `libcrypto-3-x64.dll` from [Proton's zip](https://proton.me/download/pass-cli/2.8.2/pass-cli-windows-x86_64.zip) of version 2.8.2. The SHA-256 of the zip is `56601543582d0b8bc60f2296975b0b03b0f5a3df73eff6c4bbe84be3cfac7bc4`. The library is signed by Proton AG.
3. `vcruntime140.dll` from `VC\Redist\MSVC\<version>\x64\Microsoft.VC143.CRT` of the Visual Studio Build Tools: `notes-pass.exe` needs it, and a new Windows does not have it.
4. `LICENSE.txt`, a copy of `LICENSE`: `pass-cli` is under the GPL-3.0 too.

`npm run installer` first checks the SHA-256 of the three programs (`scripts/check-cli.ts`) and stops at another one. After a new build of `notes-pass.exe` change its sum there.

For a release set `RUSTFLAGS` with `--remap-path-prefix` for `CARGO_HOME` and `RUSTUP_HOME`, so that no local path gets into the exe.

## Reminders

Windows itself shows the notifications, so they come while Notes is closed too. A click starts Notes, or reaches the one that runs, through a COM class (`reminders.rs`). Notes writes what Windows needs for that into `HKCU\Software\Classes` when there is a reminder, and the uninstaller deletes it. Windows drops the first scheduled notification of a sender it does not know, so a silent one goes to it before and is taken away at once. It also drops one when the computer is off at its time and for 5 minutes after it.

## In the tray

With "Close to the system tray" on, the close button hides the window (`tray.rs`). When everything is saved, WebView2 is suspended: its page stands still and uses no processor time, and Windows can take much of its memory back. No `pass-cli` runs meanwhile. A click on the icon, a clicked reminder or starting Notes again brings the window back, covered by the app lock when that is due. An update closes it as it closes the open window.

## Your own `pass-cli`

Notes does not use one that is installed on the computer, because that one does not know the `note` commands. The two are apart: the session of Notes is in `notes-data\session` beside the program, its key in the Windows credential store under `eu.akoos.notes`. Signing out in Notes leaves your `pass-cli` signed in.
