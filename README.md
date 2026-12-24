# Notes

An app for Windows, Linux and Android for the notes in your Proton Pass account. You write in your vaults and folders and search all of them. Your notes stay in Proton Pass, so you also see them in Proton's own apps.

Notes is not made by Proton. It works through Proton's official command line tool, `pass-cli`.

![A note with a hidden value, a one-time code and an attached file](docs/images/note.png)

<p align="center">
  <img src="site/public/shots/vaults-dark.webp" width="260" alt="The first page on a phone: the last notes and the vaults">
  <img src="site/public/shots/phone-dark.webp" width="260" alt="A note open on a phone">
</p>

## Install

You need a Proton account. Download the file for your system from the [latest release](../../releases/latest), start Notes and sign in to Proton in your browser. `pass-cli` is in every package, there is nothing else to install. Notes does not update itself: a new version is installed over the old one.

The app is in English and Hungarian. You can change the language in the settings.

### Windows

Windows 10 or 11, 64-bit. Run `Notes_*_x64-setup.exe`. It installs for your Windows account only, without administrator rights. It is not signed, so Windows may warn about an unknown publisher.

If you have your own `pass-cli` in `%LOCALAPPDATA%\Programs\ProtonPass`, Notes uses that one; it needs version 2.7 or newer.

### Linux

A Flatpak for 64-bit Intel and AMD computers:

```sh
flatpak install --user Notes-*-x86_64.flatpak
```

You need a keyring, such as GNOME Keyring or KWallet; most desktops have one. [docs/LINUX.md](docs/LINUX.md) says how it works and how to build it.

### Android

Android 8 or newer, 64-bit ARM. Open `Notes-*-arm64.apk` and allow the installation. [docs/ANDROID.md](docs/ANDROID.md) says how it works and how to build it.

It has a widget for the home screen: search, and today's note in the vault and folder you choose.

## What it does

- Folders inside folders, as deep as you like. Drag a note or a folder where you want it.
- A note for today with Ctrl+D, a new one with Ctrl+N, search with Ctrl+K.
- Highlight, bold, lists, quotes and code, written as plain characters in the note.
- Hidden values, one-time codes and attached files. Drop a file on a note to attach it.
- Without a connection you can read and go on writing. The window says so, and the notes wait on your computer, encrypted, until Proton can be reached.
- Ask [Lumo](https://proton.me/lumo/api) with your own API key, or a model on your computer through Ollama or LM Studio. This is off until you set it up.

All of it is in [docs/FEATURES.md](docs/FEATURES.md), with what `pass-cli` cannot do.

## Your data

- You sign in on Proton's page. The app never sees your password.
- There is no server, no account and no tracking of its own.
- The copy on your device is encrypted, for your Windows account, with a key from your Linux keyring or with a key of your phone, and leaves out hidden values and one-time code secrets. Signing out deletes it.
- The usage statistics and the update check of `pass-cli` are turned off.
- A language model gets only what you send with a question, never a hidden value or a code.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) says what is stored, where, what each command runs and which addresses are used.

## Build it yourself

You need [Node.js](https://nodejs.org) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for Windows.

```powershell
npm install
npm run tauri dev
npm run tauri build -- --no-bundle
```

The last one makes `src-tauri\target\release\notes.exe`, which runs without an installation but needs `pass-cli` on the computer. [docs/WINDOWS.md](docs/WINDOWS.md) says how to make the installer.

`npm run dev` opens the page alone in a browser with sample data, without Proton. The checks are `npm run typecheck`, `npm test`, and `cargo test --lib` in `src-tauri`.

The website is in `site/`: `npm run site:dev` shows it, `npm run site:build` builds it. It takes its colours and the version from the app.

## Problems

Open an [issue](../../issues) and say which system and version you have. Leave out the text of your notes. A security problem should not be public: report it under Security, with "Report a vulnerability".

## License

[GPL-3.0](LICENSE). The programs inside the app are listed with their licences in the settings, under About. `npm run licences` writes that list. The icons are from [Lucide](https://lucide.dev), under the ISC license. PDFs are drawn with [pdf.js](https://mozilla.github.io/pdf.js/), under the Apache 2.0 license.
