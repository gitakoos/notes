# The `pass-cli` in the app

Notes talks to Proton only through [pass-cli](https://github.com/protonpass/pass-cli), Proton's own command line tool. The one in the packages is its version 2.8.2 (commit `45a4ae3b`) with the changes in [`pass-cli/notes.patch`](../pass-cli/notes.patch). The encryption is Proton's own code. The sign-in is too, except for the name it gives and one check, both below.

Proton did not make or check this version. It is under the GPL-3.0 like the original.

## Why it is changed

Proton's own can neither list the versions of a note nor delete a field or an attached file, and it cannot make a secure link. An attached file goes through a readable copy on the disk. It takes a changed text only on the command line, where other programs of the user can see it. It cannot change the fixed fields of an SSH key or a Wi-Fi network without that either, and it renames a vault but does not change its icon or colour.

## What is changed

- `note history`: the versions of a note Proton still has, with their fields, opened with the keys of the vault.
- `note edit`: a new title and text, or one field added, changed or deleted, in the note itself. It works on custom items, SSH keys and Wi-Fi networks too: `place` says whether the field is a fixed one or in a section. Dates can be set. It takes them as JSON through the standard input.
- `note import`: up to 100 notes with one request, with the dates of their files. An entry can also be a custom item, an SSH key or a Wi-Fi network (`kind`) and can have fields (`fields`), empty ones too.
- `item list --filter-type` takes several types, with commas between them, so a vault is read with one call.
- `note file` writes an attached file to the standard output, and `note attach` takes one from the standard input. Proton's own commands need a readable file on the disk for both.
- `note detach`: takes an attached file off a note.
- `note link`, `note unlink`: make and delete a secure link, made as Proton's web app makes it. The key of the link stands only behind the `#`.
- `note shared`: the links to a note, who can open it and who is invited, in one answer. `note invite` and `note uninvite` share it through Proton's own code and take an invitation back.
- It tells Proton its own name, `external-pass-notes`. `external-…` is the form Proton's SDK gives to programs that are not Proton's.
- After a sign-in Proton's own asks two things: whether Proton's switch `PassCanUseCli` is on, and whether your plan includes the CLI. The switch does not seem to be on for the name of Notes, so this version leaves that question out. It still signs out when the plan does not include the CLI. Proton can refuse the name at any time.
- Its key in the system's store is named `eu.akoos.notes`, so it shares nothing with a `pass-cli` you have installed. The name does not depend on the folder of the session: Proton's own signs out when that folder moves.
- `vault list`: the JSON also has the numbers of the icon and the colour a vault has in Proton Pass. `vault update` changes them with `--icon` and `--color`, with or without a new name.
- A part of a file has ten minutes to go up or down instead of 30 seconds. Proton's parts are 10 MB, four at once, which a slow line cannot do in that time.
- A refusal has the HTTP status beside its reason, so the app can tell too many requests from the rest.
- A sign-out on Windows no longer fails because the database is still open. The app deletes what is left of the folder.
- Without a folder given to it, it keeps its session in `notes-pass`, not in `proton-pass-cli`.
- The members of the workspace that are not in Proton's repository are taken out of `Cargo.toml` and `Cargo.lock`.

## Build

You need Rust and, for SQLCipher, OpenSSL 3. In a new folder:

```sh
git clone https://github.com/protonpass/pass-cli
cd pass-cli
git checkout 45a4ae3b74195a9a478b9124ec1a39214a5bd898
git apply <this repository>/pass-cli/notes.patch
cargo test --locked -p pass --lib
cargo build --release --locked -p pass-cli
```

The build makes its own OpenSSL where Perl and make work. To use one that is there, set `OPENSSL_NO_VENDOR=1` and `OPENSSL_DIR`. For a release set `RUSTFLAGS` with `--remap-path-prefix` for `CARGO_HOME`, `RUSTUP_HOME` and the folder of the source, so that no local path gets into the program.

| System | Its name and place | More |
|---|---|---|
| Windows | `src-tauri\pass-cli\notes-pass.exe` | [WINDOWS.md](WINDOWS.md) |
| Linux | `/app/bin/notes-pass`, built with the Flatpak | [LINUX.md](LINUX.md) |
| Android | `libpasscli.so` among the native libraries | [ANDROID.md](ANDROID.md) |

While developing, `PASS_CLI_PATH` names another one. Proton's own does not know the `note` commands, so it cannot be used there.
