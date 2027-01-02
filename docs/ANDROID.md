# The Android app

The same page and Rust host as on Windows, with the changed `pass-cli` of the app packed inside ([PASS-CLI.md](PASS-CLI.md)). Android 8 or newer, 64-bit, with an Android System WebView of version 111 or newer. With an older one the app says that it has to be updated.

## How it runs `pass-cli`

- Android starts programs only from the folder of an app's native libraries. The CLI is in the APK as `libpasscli.so` and is unpacked at installation (`useLegacyPackaging`).
- `src-tauri/src/phone.rs` tells it where to write (`PROTON_PASS_SESSION_DIR`, the app's private files) and the key it encrypts its session with (`PROTON_PASS_ENCRYPTION_KEY`).
- It prints the sign-in page, and `PhonePlugin.kt` opens it as a normal tab of the default browser, only on `https://account.proton.me`. The page does not send the user back: the CLI asks Proton every ten seconds whether the sign-in is done. Android cuts the network of an app in the background, so a foreground service (`AwakeService.kt`) runs until the sign-in ends. From Android 13 its notification shows only when the app may notify, which it asks for after the sign-in.
- No other call runs during the sign-in: one that finds nobody signed in deletes the session the sign-in is working on.
- It cannot lock its session file on Android, so the host runs one call at a time. A large attachment on its way holds up the saving of notes until it is done.

## What is kept on the phone

- Two random keys, one for the copy of the notes and one for the CLI's session, sealed with a key of the Android Keystore in `no_backup/keys.bin`.
- The copy of the notes and the Lumo key, encrypted with AES-256-GCM, so a copy of the app's folder is of no use without the phone's key store.
- Nothing of it leaves the phone: Google's backup, `adb backup` and the move to a new phone are all turned off (`allowBackup`, `res/xml/backup_rules.xml`). On a new phone you sign in again.
- From Android 13 the list of recent apps has no picture of the window. An older Android keeps one there, unless the app lock is on.
- A file that was picked or opened from another app lies in the app's cache until it is done, at the latest until the next start.
- For each widget the ids of its vault and folder and their names, sealed with the same key of the Android Keystore (`Sealing.kt`). The launcher gets the names, because they stand on the home screen.
- What the widgets of a note and of a vault show, and the ticks made on them, sealed the same way (`WidgetStore.kt`). The launcher gets the lines that stand on the home screen. With the app lock on they have only names, unless the owner allowed more. Signing out deletes all of it.
- The ids of the account and of the vaults used last, encrypted the same way. Only the settings of the page, such as the theme and the language, are not encrypted.
- The next reminders, sealed with the same key of the Android Keystore (`Reminders.kt`). Android gets only the time of the next one.
- A copied hidden value is marked as sensitive, so Android does not show it, and is taken off after a minute. When Android has closed the app by then, an alarm does it, usually within two minutes.

## What is different

- The app lock asks with Android's own page for the screen lock, which also takes a fingerprint or a face.
- A model of the user's own is one on another machine, given by its address: in the own network, over Tailscale, or anywhere with `https`.
- Notes cannot be imported or exported here: that needs a whole folder of files.
- The table button opens a sheet with the rows and columns, because there is no right click.
- Android's web view cannot show a PDF, so the page draws it with [pdf.js](https://mozilla.github.io/pdf.js/) and asks for the password of a protected one. A tap enlarges it.
- Notes is in the "open with" list of other apps for PDF, pictures, text, sound and video. The file is copied to the cache, up to 100 MB, and the copy is deleted when it is closed and no longer being saved or attached. This works without a sign-in too.
- The widget with the search and today's note (`NoteWidget.kt`) only opens the app and says what for; it reads no notes. `WidgetSetupActivity.kt` answers the launcher when the widget's settings are opened, and the app then asks for the place.
- The widgets of a note and of a vault (`ContentWidget.kt`) show what the page gave them last (`src/widgets.ts`); the page tells them again after every change and when the app is left. From Android 12 the rows are sent with the widget, before that the launcher gets them from `WidgetRows`.
- A task ticked on a widget is kept as its line in the text. `TickJob` waits for a network and calls `tick.rs` in the process of the app, with the same keys and the same turn as every other call of the CLI: it reads the note, turns the one box over and saves it. After six failures the tick is taken back and the widget says so. The page reads the vault again before it takes a tick over. `ACCESS_NETWORK_STATE` is for this waiting; Android gives it without a question.
- Reminders: an alarm wakes `ReminderAlarm` at the time of the next one, also when the app is closed, and it shows the notification. After a restart of the phone, an update of the app, or a change of the clock or the time zone it is set again. `USE_EXACT_ALARM` lets it come at the minute; Android gives that without a question, as it does `RECEIVE_BOOT_COMPLETED`. On a locked phone the words are hidden when Android is set to hide private ones.
- Notes are saved when the app goes to the background, and the same foreground service keeps the app awake until they are in Proton. A notification shows that at once, then for 8 seconds that all is saved, or, until the app is opened, that some changes are not. When the app is swiped away before that, the encrypted copy has the text and it is sent at the next start. A changed field and an attached or deleted file go on at the next start too. A rename, a move or a deletion of a note or folder that is under way when Android ends the app is not tried again.

## Build

You need the Android SDK with NDK 28, a JDK 21, and the Rust target `aarch64-linux-android` (`x86_64-linux-android` for an emulator).

1. Get the source of `pass-cli` and the changes to it, as [PASS-CLI.md](PASS-CLI.md) says.
2. Build it with the NDK's clang for API 26: `cargo build --release --locked --target aarch64-linux-android -p pass-cli`. OpenSSL is needed for the same target. On Windows a static OpenSSL 3.6 was built first and given with `OPENSSL_NO_VENDOR=1`, `OPENSSL_STATIC=1` and `OPENSSL_DIR`. Configure OpenSSL with `--prefix=/usr/local`, or the folder of the build gets into the program.
3. Copy it, stripped, to `src-tauri/gen/android/app/src/main/jniLibs/arm64-v8a/libpasscli.so` (`x86_64/` for an emulator). It is not in the repository.
4. For a signed APK put `keystore.properties` in `src-tauri/gen/android` with `storeFile`, `keyAlias` and `password`. An app can only be updated by an APK signed with the same key.
5. After a new version of `pass-cli` run `npm run licences -- <folder of its source>`, so that the list in the settings has its parts too.
6. `npm run tauri android build -- --apk --target aarch64 --split-per-abi`.
