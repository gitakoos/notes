# The `pass-cli` in the app

Notes talks to Proton only through [pass-cli](https://github.com/protonpass/pass-cli), Proton's own command line tool. The one in the packages is its version 2.8.1 (commit `cf3395e8`) with the changes in [`pass-cli/notes.patch`](../pass-cli/notes.patch). The sign-in and the encryption are Proton's own code; in the sign-in only the name it gives is another one.

Proton did not make or check this version. It is under the GPL-3.0 like the original.

## Why it is changed

Proton's own can neither list the versions of a note nor delete a field or an attached file. It takes a changed text only on the command line, where other programs of the user can see it.

## What is changed

- `note history`: the versions of a note Proton still has, opened with the keys of the vault.
- `note edit`: a new title and text, or one field added, changed or deleted, in the note itself. It takes them as JSON through the standard input.
- `note import`: up to 100 notes with one request, with the dates of their files.
- `note detach`: takes an attached file off a note.
- It tells Proton its own name, `external-pass-notes`. `external-…` is the form Proton's SDK gives to programs that are not Proton's.
- Its key in the system's store is named `eu.akoos.notes`, so it shares nothing with a `pass-cli` you have installed.
- A sign-out on Windows no longer fails because the database is still open. The app deletes what is left of the folder.
- Without a folder given to it, it keeps its session in `notes-pass`, not in `proton-pass-cli`.
- The members of the workspace that are not in Proton's repository are taken out of `Cargo.toml` and `Cargo.lock`.

## Build

You need Rust and, for SQLCipher, OpenSSL 3. In a new folder:

```sh
git clone https://github.com/protonpass/pass-cli
cd pass-cli
git checkout cf3395e8b9acc7b865d1477d97dd752029a30f8a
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
