//! What only Android can do for the app: its key store, its file picker, its browser and its clipboard. The calls go to
//! `PhonePlugin.kt` and wait for the answer, so they belong on a blocking thread.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::Wry;

/// The CLI is packed as a native library: Android only starts programs from that folder.
const CLI_FILE: &str = "libpasscli.so";
const KEY_HEX: usize = 64;

static PLUGIN: OnceLock<PluginHandle<Wry>> = OnceLock::new();
static PLACES: OnceLock<Places> = OnceLock::new();
static KEYS: OnceLock<Keys> = OnceLock::new();

#[derive(Deserialize)]
pub struct Places {
    programs: PathBuf,
    files: PathBuf,
    pub cache: PathBuf,
}

/// Two keys of this installation, in hex. The key store of the phone keeps them sealed.
#[derive(Deserialize)]
pub struct Keys {
    pub store: String,
    pub cli: String,
}

#[derive(Deserialize)]
struct Answer<T> {
    value: Option<T>,
}

/// What a widget on the home screen asks for; the place is where it puts today's notes.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Errand {
    kind: String,
    widget: i32,
    share_id: Option<String>,
    folder_id: Option<String>,
    note_id: Option<String>,
}

pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("phone")
        .setup(|_, api| {
            let handle = api.register_android_plugin("eu.akoos.notes", "PhonePlugin")?;
            let _ = PLUGIN.set(handle);
            Ok(())
        })
        .build()
}

fn ask<T: DeserializeOwned>(command: &str, args: impl Serialize) -> Result<T, String> {
    PLUGIN.get().ok_or("the phone is not ready")?.run_mobile_plugin(command, args).map_err(|e| e.to_string())
}

fn ask_value<T: DeserializeOwned>(command: &str, args: impl Serialize) -> Result<Option<T>, String> {
    Ok(ask::<Answer<T>>(command, args)?.value)
}

fn remembered<T: DeserializeOwned>(cell: &'static OnceLock<T>, command: &str) -> Result<&'static T, String> {
    if let Some(known) = cell.get() {
        return Ok(known);
    }
    let fresh = ask(command, ())?;
    Ok(cell.get_or_init(|| fresh))
}

/// Takes the places and the keys from a widget, which works without the window. What is known already stays.
pub fn know(asked: &str) -> Result<(), String> {
    let _ = PLACES.set(serde_json::from_str(asked).map_err(|e| e.to_string())?);
    let _ = KEYS.set(serde_json::from_str(asked).map_err(|e| e.to_string())?);
    Ok(())
}

pub fn places() -> Result<&'static Places, String> {
    remembered(&PLACES, "places")
}

pub fn keys() -> Result<&'static Keys, String> {
    let keys = remembered(&KEYS, "keys")?;
    if keys.store.len() == KEY_HEX && keys.cli.len() == KEY_HEX { Ok(keys) } else { Err("the keys of the phone are damaged".into()) }
}

pub fn cli_path() -> Result<PathBuf, String> {
    Ok(places()?.programs.join(CLI_FILE))
}

/// What the CLI needs to know here: where it may write, and the key it encrypts its session with.
pub fn cli_settings() -> Result<Vec<(&'static str, String)>, String> {
    let Places { files, cache, .. } = places()?;
    let session = files.join("session");
    // (the session of Proton's own client, from the test builds: this one cannot use it)
    let _ = std::fs::remove_dir_all(files.join("pass"));
    std::fs::create_dir_all(&session).map_err(|e| e.to_string())?;
    let text = |path: &Path| path.to_str().map(str::to_string).ok_or("invalid path");
    Ok(vec![
        ("HOME", text(files)?),
        ("TMPDIR", text(cache)?),
        ("PROTON_PASS_SESSION_DIR", text(&session)?),
        ("PROTON_PASS_KEY_PROVIDER", "env".into()),
        ("PROTON_PASS_ENCRYPTION_KEY", keys()?.cli.clone()),
    ])
}

/// Opens the sign-in page in the browser, and keeps the app and its network awake until `sign_in_over`.
pub fn open_sign_in(url: &str) -> Result<(), String> {
    ask("openSignIn", json!({ "url": url }))
}

/// Opens a web page in the browser.
pub fn open_page(url: &str) -> Result<(), String> {
    ask("openPage", json!({ "url": url }))
}

/// Android's list of the apps that take a text.
pub fn share_text(text: &str) -> Result<(), String> {
    ask("shareText", json!({ "text": text }))
}

/// Keeps the app and its network awake in the background while something is being saved.
pub fn stay_awake(is_saving: bool, is_saved: Option<bool>) -> Result<(), String> {
    ask("stayAwake", json!({ "isSaving": is_saving, "isSaved": is_saved }))
}

pub fn sign_in_over() -> Result<(), String> {
    ask("signInOver", ())
}

/// Lets the user choose a file, or `many`; copies of them lie in the cache until the next start.
pub fn pick_files(many: bool) -> Result<Vec<PathBuf>, String> {
    Ok(ask_value("pickFiles", json!({ "many": many }))?.unwrap_or_default())
}

/// A file another app asked to open here, if there is one that was not taken yet; a copy of it lies in the cache.
pub fn take_opened() -> Result<Option<PathBuf>, String> {
    ask_value("takeOpened", ())
}

/// What a widget asked for, if there is something that was not taken yet.
pub fn take_errand() -> Result<Option<Errand>, String> {
    ask_value("takeErrand", ())
}

/// Gives a widget the place of today's notes, and the name it shows for it.
pub fn set_widget_place(widget: i32, share_id: &str, folder_id: Option<&str>, name: &str) -> Result<(), String> {
    ask("setWidgetPlace", json!({ "widget": widget, "shareId": share_id, "folderId": folder_id, "name": name }))
}

/// The widgets with something of the notes, and the ticks made on them, as JSON for the page.
pub fn content_widgets() -> Result<Option<serde_json::Value>, String> {
    ask_value("contentWidgets", ())
}

/// What widgets show from now on, sealed on the phone.
pub fn show_widgets(views: &str, seen: i32) -> Result<(), String> {
    ask("showWidgets", json!({ "views": views, "seen": seen }))
}

/// Asks the launcher for a new widget; false when it cannot do that.
pub fn pin_widget(view: &str) -> Result<bool, String> {
    Ok(ask_value("pinWidget", json!({ "view": view }))?.unwrap_or(false))
}

/// Deletes the widgets' places and contents, and the copies of picked files.
pub fn forget_kept() -> Result<(), String> {
    ask("forgetKept", ())
}

/// Android keeps these reminders, sealed, and shows a notification for each, also when the app is closed.
pub fn set_reminders(reminders: &[crate::reminders::Reminder], labels: &crate::reminders::Labels) -> Result<(), String> {
    ask("setReminders", json!({ "reminders": serde_json::to_string(reminders).map_err(|e| e.to_string())?, "soon": labels.soon() }))
}

/// Whether the app may show notifications; asks the user when Android wants that.
pub fn may_notify() -> Result<bool, String> {
    Ok(ask_value("mayNotify", ())?.unwrap_or(false))
}

/// The note of a notification that was tapped, if there is one that was not taken yet.
pub fn take_reminder() -> Result<Option<String>, String> {
    ask_value("takeReminder", ())
}

pub fn show_keyboard() -> Result<(), String> {
    ask("showKeyboard", ())
}

/// Deletes the copy of a file that was picked or opened.
pub fn drop_copy(file: &Path) -> Result<(), String> {
    ask("dropCopy", json!({ "file": file }))
}

/// Asks where to save a file; the place is only an address for `open_place`.
pub fn choose_place(name: &str) -> Result<Option<String>, String> {
    ask_value("choosePlace", json!({ "name": name }))
}

/// The file at a chosen place, to write into.
pub fn open_place(place: &str) -> Result<std::fs::File, String> {
    use std::os::fd::FromRawFd;
    let number: i32 = ask_value("openPlace", json!({ "place": place }))?.ok_or("the file could not be written")?;
    // SAFETY: Android gave this open file away for good, so it is closed only here.
    Ok(unsafe { std::fs::File::from_raw_fd(number) })
}

/// Deletes the file `choose_place` made, when nothing could be saved in it.
pub fn drop_place(place: &str) -> Result<(), String> {
    ask("dropPlace", json!({ "place": place }))
}

pub fn read_clipboard() -> Result<String, String> {
    Ok(ask_value("readClipboard", ())?.unwrap_or_default())
}

pub fn copy_secret(text: &str) -> Result<(), String> {
    ask("copySecret", json!({ "text": text }))
}

/// Empties the clipboard, unless something else is seen on it.
pub fn forget_secret() -> Result<(), String> {
    ask("forgetSecret", ())
}

/// Whether the phone has a PIN, a pattern, a password or a fingerprint set up.
pub fn has_screen_lock() -> Result<bool, String> {
    Ok(ask_value("hasScreenLock", ())?.unwrap_or(false))
}

/// Asks for the screen lock of the phone; false when it was not given.
pub fn ask_owner(reason: &str) -> Result<bool, String> {
    Ok(ask_value("askOwner", json!({ "reason": reason }))?.unwrap_or(false))
}

/// Keeps pictures of the window out of the recent apps also where Android has no word for that alone.
pub fn hide_preview(on: bool) -> Result<(), String> {
    ask("hidePreview", json!({ "on": on }))
}

/// Shows the page again after the locked app was away, once it has drawn itself; comes back when that can be seen.
pub fn show_page() -> Result<(), String> {
    ask("showPage", ())
}

/// The bars of the system in the colours of the window.
pub fn set_look(background: &str, is_dark: bool) -> Result<(), String> {
    ask("setLook", json!({ "background": background, "isDark": is_dark }))
}

pub fn hide() -> Result<(), String> {
    ask("hide", ())
}
