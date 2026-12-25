<p align="center">
  <a href="https://notes.akoos.eu"><img src="docs/images/banner.png" alt="Notes on a computer and on a phone"></a>
</p>

<p align="center">
  <a href="../../releases/latest">Download</a> ·
  <a href="https://notes.akoos.eu">Website</a> ·
  <a href="docs/FEATURES.md">All features</a>
</p>

Notes is an app for the notes in your Proton Pass account. They stay in Proton Pass, so you also see them in Proton's own apps.

It is not made by Proton. It works through `pass-cli`, Proton's open source command line tool, with [a few commands added](docs/PASS-CLI.md).

## Install

You need a Proton account. Take the file for your system from the [latest release](../../releases/latest), start Notes and sign in to Proton in your browser.

- **Windows 10 and 11:** run `Notes_*_x64-setup.exe`. It needs no administrator rights. It is not signed, so Windows may warn about an unknown publisher.
- **Linux:** `flatpak install --user Notes-*-x86_64.flatpak`. You need a keyring, such as GNOME Keyring or KWallet.
- **Android 8 and newer:** open `Notes-*-arm64.apk`.

A new version is installed over the old one.

## What it does

- Vaults, folders inside folders, and one search over all of them.
- Today's note with one key, or from the widget on Android.
- Plain Markdown: headings, tasks, tables, code, pictures and `[[links]]`, with a graph and the notes that link back.
- The earlier versions of a note, to look at or restore.
- Import from an Obsidian vault or any folder of `.md` files, and export to one.
- Hidden values, one-time codes and attached files.
- A lock with Windows Hello, the screen lock of your phone, or a password on Linux.
- A page that shows what was saved to Proton and when, and what still waits.
- Works without a connection. What you write waits on your device, encrypted, until Proton can be reached.
- [Lumo](https://proton.me/lumo/api) with your own API key, or a model on your computer. Off until you set it up.
- English, German, Spanish, French, Hungarian, Dutch and Polish.

<p align="center">
  <img src="docs/images/phones.png" width="720" alt="The first page, a note, and a note with a hidden value and a one-time code on a phone">
</p>

## Your data

You sign in on Proton's page, so the app never sees your password. It has no server and no tracking. The copy on your device is encrypted, and signing out deletes it. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) says what is stored where, and which addresses are used.

## Build

With [Node.js](https://nodejs.org) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/): `npm install`, then `npm run tauri dev`. The packages: [Windows](docs/WINDOWS.md), [Linux](docs/LINUX.md), [Android](docs/ANDROID.md).

## Problems

Open an [issue](../../issues) with your system and version, without the text of your notes.

## License

[GPL-3.0](LICENSE). The licences of the programs in the app are in its settings, under About.
