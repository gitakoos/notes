# The Linux app

The same page and Rust host as on Windows, as a Flatpak with the changed `pass-cli` of the app inside ([PASS-CLI.md](PASS-CLI.md)). It is made for Wayland and X11, and has been tried on both.

## Install

```sh
flatpak install --user Notes-*-x86_64.flatpak
```

The file is on the [releases](../../../releases) page. Flatpak gets the GNOME 50 runtime from Flathub if it is not there yet. A new version is installed the same way, over the old one, and the notes and the settings stay; it does not update by itself. `flatpak uninstall eu.akoos.notes` removes it, with `--delete-data` also the encrypted copy and the settings.

## What the package may do

- Reach the internet, open a window, use the graphics card and play sound. The permission for sound, `pulseaudio`, would allow recording too; the app has nothing that records.
- It has no access to your files. A file gets to the app when you choose it in the system's dialog, and is written where you choose. A file dropped on the window cannot be read, and the app says so.
- It cannot read the other secrets in your keyring.

## What is different

- **Keys.** The keyring of the desktop keeps one secret for the app, which it gets through the Secret portal. Three keys are made from it (HKDF-SHA256): for the copy of the notes, for the session of `pass-cli`, and for the name of the folder of that session. None of them is written to the disk. `pass-cli` gets its key and folder through `PROTON_PASS_ENCRYPTION_KEY` and `PROTON_PASS_SESSION_DIR`.
- **Without a keyring** the app does not start to work: it would have nothing to encrypt with. It says so, leaves the encrypted copy as it is, and tries again when asked. It was tried with GNOME Keyring 46; KWallet offers the same portal.
- **Clipboard.** A copied hidden value is marked for KDE's clipboard history, which then leaves it out, and is taken off after a minute. The histories of other desktops may keep it.
- **App lock.** There is no question for the owner that every desktop has, so the app has a password of its own for it.
- **Reminders** come as notifications of the desktop (through the portal, so the package needs no right for it) while the app runs. One that was due while it was closed comes at the next start.
- **PDF** is drawn with [pdf.js](https://mozilla.github.io/pdf.js/), as on a phone.
- Starting the app again brings the open window forward.

Everything is in `~/.var/app/eu.akoos.notes`: the encrypted copy in `data/eu.akoos.notes/kept`, the session in `data/eu.akoos.notes/session`, the Lumo key, encrypted, in `data/eu.akoos.notes/assistant`, the encrypted log in `data/eu.akoos.notes/log.bin`, the next reminders, encrypted, in `data/eu.akoos.notes/reminders.bin`, what the password of the lock was made into in `data/eu.akoos.notes/lock.bin`.

## Build

You need Flatpak, `flatpak-builder` and the Flathub repository. In the folder of the project:

```sh
flatpak-builder --user --install-deps-from=flathub --force-clean --repo=../notes-repo ../notes-build flatpak/eu.akoos.notes.yml
flatpak build-bundle ../notes-repo Notes-0.2.0-x86_64.flatpak eu.akoos.notes --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo
```

`flatpak/eu.akoos.notes.yml` gets the source of `pass-cli` by its commit, applies `pass-cli/notes.patch` and builds it with the OpenSSL of the GNOME runtime. Only the x86-64 package has been built and tried.
