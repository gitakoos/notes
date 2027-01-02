<p align="center">
  <a href="https://www.notesforproton.eu"><img src="docs/images/banner.png" alt="Notes on desktop and Android"></a>
</p>

<p align="center">
  <a href="../../releases/latest">Download</a> ·
  <a href="https://www.notesforproton.eu">Website</a> ·
  <a href="https://www.notesforproton.eu/features/">Features</a>
</p>

Notes is an app for the notes in your Proton Pass account, for Windows, Linux and Android. Your notes stay in Proton Pass, so they are also available in Proton's own apps.

This is an independent project, not affiliated with Proton. It uses `pass-cli`, Proton's open source command line tool, [changed for notes](docs/PASS-CLI.md): some commands are added, and the ones for logins and cards are removed.

## Install

You need a Proton account with a plan that includes `pass-cli`. Take the file for your system from the [latest release](../../releases/latest), start Notes and sign in to Proton in your browser.

- **Windows 10 and 11:** run `Notes_*_x64-setup.exe`. No administrator rights needed. The installer is not signed, so Windows may show an unknown publisher warning.
- **Linux:** `flatpak install --user Notes-*-x86_64.flatpak`. Requires a keyring such as GNOME Keyring or KWallet.
- **Android 8 and newer, with an up-to-date Android System WebView:** open `Notes-*-arm64.apk`.

To update, install the new version over the old one.

## What it does

- Markdown editor with checklists, tables, images, code and highlighting.
- Vaults and folders from Proton Pass, with search across all of them.
- Home page with your recent notes and vaults, and several notes open in tabs on desktop.
- Sections under a note, each with its own title.
- `[[Links]]` between notes, backlinks and a graph. Web links open in your browser.
- Reminders: type `/reminder` and a time such as "tomorrow 9", or select a date in your text, and your device notifies you.
- Version history. Restore a whole version or a single deleted field.
- Hidden fields, two-factor codes and attachments. Add several files at once, and open images, PDF, audio and video in the app.
- Share by secure link or email invitation, and show a Wi-Fi network as a QR code.
- Optional: API credentials, databases, servers, SSH keys and Wi-Fi networks from Proton Pass beside your notes.
- Offline mode. Changes are encrypted on your device and sync when you are back online.
- Import from Obsidian or any Markdown folder (beta), and export to Markdown (desktop).
- Daily note, with the date as its title.
- Home screen widgets on Android: a note with to-dos you can tick, a vault, or search and the daily note.
- On Windows, Notes can close to the system tray.
- App lock with Windows Hello, your phone's screen lock, or a password on Linux.
- Optional assistant: [Lumo](https://proton.me/lumo/api) with your own API key, or your own model on your own server. If you allow it, it can search, create, edit and move notes in the vaults you choose.
- English, German, Spanish, French, Hungarian, Dutch and Polish.

<p align="center">
  <img src="docs/images/phones.png" width="550" alt="The home page, a note, and a note with a hidden value and a one-time code on a phone">
  <img src="docs/images/widgets.png" width="222" alt="Widgets with a note, the search and a vault on the Android home screen">
</p>

## Your data

You sign in on Proton's page, so the app never sees your Proton password. If your account has an extra password for Proton Pass, the app asks for it once and does not save it. The sign-in is for the whole Pass account, but the included `pass-cli` gives out no logins, cards, aliases or identities. There is no server in between and no tracking. The local copy is encrypted and deleted when you sign out. The settings show what is stored and how big it is. See the [privacy page](https://www.notesforproton.eu/privacy/) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for details.

## Build

With [Node.js](https://nodejs.org) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/): `npm install`, then `npm run tauri dev`. The packages: [Windows](docs/WINDOWS.md), [Linux](docs/LINUX.md), [Android](docs/ANDROID.md).

## Problems

Open an [issue](../../issues) with your system and app version, or ask on [Discord](https://discord.com/invite/9dBfxpVENq). Do not include the content of your notes.

## License

[GPL-3.0](LICENSE). The licences of the programs in the app are in its settings, under About.
