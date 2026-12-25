# The Windows app

`npm run tauri build -- --no-bundle` makes one file, `src-tauri\target\release\notes.exe`. It runs from any folder and needs `pass-cli` on the computer.

## The installer

`npm run installer` makes `src-tauri\target\release\bundle\nsis\Notes_<version>_x64-setup.exe`. It installs to `%LOCALAPPDATA%\Notes` without administrator rights, adds Notes to the Start menu and to the installed apps, and has the languages of the app, after the system. It downloads Microsoft's WebView2 when the computer does not have it. An update is the new installer run over the old version: it closes Notes, replaces it together with `pass-cli`, and leaves the notes and the settings. The uninstaller removes the program and the shortcuts, and also the encrypted copy and the settings when its box is ticked. An exe that was only copied somewhere is not touched by either.

Its window is `src-tauri\installer\pages.nsh`, with a file of texts for each language beside it. It is dark or light after Windows and has one page: the folder, a desktop shortcut and Install. When an update goes to another folder, the old one is removed; the notes and the settings stay.

It puts `pass-cli` beside the app. These files are not in the repository, so put them in `src-tauri\pass-cli` first:

1. `pass-cli.exe` and `libcrypto-3-x64.dll` from [Proton's zip](https://proton.me/download/pass-cli/2.8.1/pass-cli-windows-x86_64.zip) of version 2.8.1, SHA-256 `69887d1338788cfa522381b31d0770e57d96dcbe541eaa61c3831914ed2fbd67`. The exe is signed by Proton AG.
2. `vcruntime140.dll` from `VC\Redist\MSVC\<version>\x64\Microsoft.VC143.CRT` of the Visual Studio Build Tools: `pass-cli.exe` needs it, and a new Windows does not have it.
3. `LICENSE.txt`, a copy of `LICENSE`: `pass-cli` is under the GPL-3.0 too, with its source at [protonpass/pass-cli](https://github.com/protonpass/pass-cli).

`npm run installer` first checks the SHA-256 of the three programs (`scripts/check-cli.ts`) and stops at another one. With a new `pass-cli` change them there.

For a release set `RUSTFLAGS` with `--remap-path-prefix` for `CARGO_HOME` and `RUSTUP_HOME`, so that no local path gets into the exe.

## Which `pass-cli` runs

`PASS_CLI_PATH`, then `%LOCALAPPDATA%\Programs\ProtonPass\pass-cli.exe`, then the one of the installer, then the PATH. All of them use the same session in `%APPDATA%\proton-pass-cli`, so signing out in Notes signs out the command line too.
