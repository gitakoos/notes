# The `pass-cli` in the app

Notes talks to Proton only through [pass-cli](https://github.com/protonpass/pass-cli), Proton's own command line tool. The one in the packages is its version 2.8.2 (commit `45a4ae3b`) with the changes in [`pass-cli/notes.patch`](../pass-cli/notes.patch). The encryption is Proton's own code. The sign-in is too, except for the name it gives, one check and how it asks for the extra password, all below.

Proton did not make or check this version. It is under the GPL-3.0 like the original.

## Why it is changed

Proton's own can neither list the versions of a note nor delete a field or an attached file, and it cannot make a secure link. An attached file goes through a readable copy on the disk. It takes a changed text only on the command line, where other programs of the user can see it. It can also give out every password of the account. It cannot change the fixed fields of an SSH key or a Wi-Fi network without that either, and it renames a vault but does not change its icon or colour.

## What it cannot do

A sign-in to Proton Pass is for the whole account, and the type of an item is known only after it is decrypted. So `pass-cli` opens every item of a vault in memory to find the notes. This version gives out only notes, custom items, SSH keys and Wi-Fi networks. Of a login, card, alias or identity it tells the id, the type, the folder and the dates, never the title or the content.

- The commands `export`, `run`, `inject`, `ssh-agent`, `agent`, `personal-access-token`, `totp`, `password`, `share`, `invite`, `organization`, `user`, `session`, `settings`, `update`, `support` and `completions` are not in the program, and neither is a sign-in with a token.
- `item` has only `list`, `view`, `create note`, `move`, `trash` and `member remove`, `vault` only `list`, `create` and `update`. No vault can be shared or deleted.
- `item view`, `item trash` and the `note` commands that read, change, share or attach refuse any other item. So does `item move`, except to the top of its own vault, which takes trashed items out of a folder before it is deleted.
- `item list --filter-type` does not know the other types.
- The packages only these commands needed are not built in.

This keeps other programs from using the one in the app to read logins and cards. Notes, custom items, SSH keys and Wi-Fi networks it does give out, with their hidden fields; the app asks for the last three only when they are turned on. It does not limit the session: malware that runs as you and takes the session and its key could still use them with a program of its own.

## What is changed

- `note history`: the versions of a note Proton still has, with their fields, opened with the keys of the vault.
- `note edit`: a new title and text, or one field added, changed or deleted, in the note itself. It works on custom items, SSH keys and Wi-Fi networks too: `place` says whether the field is a fixed one or in a section. Dates can be set. It takes them as JSON through the standard input.
- `note import`: up to 100 notes with one request, with the dates of their files. An entry can also be a custom item, an SSH key or a Wi-Fi network (`kind`) and can have fields (`fields`), empty ones too.
- `item list --filter-type` takes several types, with commas between them, so a vault is read with one call.
- `note file` writes an attached file to the standard output, and `note attach` takes one from the standard input. Proton's own commands need a readable file on the disk for both.
- `note files`: gives several attached files of one note, by id or by name, with one sign-in and one reading of the note. The first line of the output lists all files of the note, then each file comes as a line of JSON and its bytes, up to six downloads at a time, in the order they are ready. A file that fails has its reason in its line.
- `note attach-files`: attaches up to 50 files to notes of one vault in one run. The first line of the standard input names the notes and the files with their sizes, the bytes of the files follow. The plan is asked once, each note is read once, and its files are linked with one request for every ten. It ends at the first failure and prints for each file `true`, the reason, or `null` when it was not reached.
- `note detach`: takes an attached file off a note.
- `note link`, `note unlink`: make and delete a secure link, made as Proton's web app makes it. The key of the link stands only behind the `#`.
- `note shared`: the links to a note, who can open it and who is invited, in one answer. `note invite` and `note uninvite` share it through Proton's own code and take an invitation back.
- It tells Proton its own name, `external-pass-notes`. `external-…` is the form Proton's SDK gives to programs that are not Proton's.
- After a sign-in Proton's own asks two things: whether Proton's switch `PassCanUseCli` is on, and whether your plan includes the CLI. The switch does not seem to be on for the name of Notes, so this version leaves that question out. It still signs out when the plan does not include the CLI. Proton can refuse the name at any time.
- The extra password of Proton Pass, if the account has one, is asked through pipes. It prints the line `Extra password needed` and takes the answer as one line of the standard input, up to three times. Proton's own asks on a terminal, which an app does not have, or takes it from the environment or a file.
- Its key in the system's store is named `eu.akoos.notes`, so it shares nothing with a `pass-cli` you have installed. The name does not depend on the folder of the session: Proton's own signs out when that folder moves.
- `info`: works for an account whose data comes from Proton without an `Email` field. Without this, 2.8.2 stops with "missing field `Email`".
- `vault list`: the JSON also has the numbers of the icon and the colour a vault has in Proton Pass. `vault update` changes them with `--icon` and `--color`, with or without a new name. A vault somebody else shares has `access`: `view`, or `edit` for one who may make, change and trash items but not share them. A vault without it can be shared too.
- A part of a file has ten minutes to go up or down instead of 30 seconds. Proton's parts are 10 MB, four at once, which a slow line cannot do in that time.
- A refusal has the HTTP status beside its reason, so the app can tell too many requests from the rest.
- What Proton says of a refusal goes to the log on stderr as a warning, `Proton says: ...`, so the app can show the reason.
- A sign-out asks Proton for nothing else first, so it takes one request instead of two or more.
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
