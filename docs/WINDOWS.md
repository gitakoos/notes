# The Windows app

`npm run tauri build -- --no-bundle` makes one file, `src-tauri\target\release\notes.exe`. It looks for `pass-cli\notes-pass.exe` beside it.

## The installer

`npm run installer` makes `src-tauri\target\release\bundle\nsis\Notes_<version>_x64-setup.exe`. It installs to `%LOCALAPPDATA%\Notes` without administrator rights, adds Notes to the Start menu and to the installed apps, and has the languages of the app, after the system. It downloads Microsoft's WebView2 when the computer does not have it. An update is the new installer run over the old version: it closes Notes, replaces it together with `pass-cli`, and leaves the notes and the settings. The uninstaller removes the program and the shortcuts, and also the encrypted copy and the settings when its box is ticked. An exe that was only copied somewhere is not touched by either.

Its window is `src-tauri\installer\pages.nsh`, with a file of texts for each language beside it. It is dark or light after Windows and has one page: the folder, a desktop shortcut and Install. When an update goes to another folder, the old one is removed; the notes and the settings stay.

It puts `pass-cli` beside the app. These files are not in the repository, so put them in `src-tauri\pass-cli` first:

1. `notes-pass.exe`, the `pass-cli.exe` built as [PASS-CLI.md](PASS-CLI.md) says, against the OpenSSL library in the next line.
2. `libcrypto-3-x64.dll` from [Proton's zip](https://proton.me/download/pass-cli/2.8.1/pass-cli-windows-x86_64.zip) of version 2.8.1, SHA-256 `69887d1338788cfa522381b31d0770e57d96dcbe541eaa61c3831914ed2fbd67`. It is signed by Proton AG.
3. `vcruntime140.dll` from `VC\Redist\MSVC\<version>\x64\Microsoft.VC143.CRT` of the Visual Studio Build Tools: `notes-pass.exe` needs it, and a new Windows does not have it.
4. `LICENSE.txt`, a copy of `LICENSE`: `pass-cli` is under the GPL-3.0 too.

`npm run installer` first checks the SHA-256 of the three programs (`scripts/check-cli.ts`) and stops at another one. After a new build of `notes-pass.exe` change its sum there.

For a release set `RUSTFLAGS` with `--remap-path-prefix` for `CARGO_HOME` and `RUSTUP_HOME`, so that no local path gets into the exe.

## Your own `pass-cli`

Notes does not use one that is installed on the computer, because that one does not know the `note` commands. The two are apart: the session of Notes is in `%LOCALAPPDATA%\eu.akoos.notes\session`, its key in the Windows credential store under `eu.akoos.notes`. Signing out in Notes leaves your `pass-cli` signed in.
