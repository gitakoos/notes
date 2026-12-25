mod assistant;
mod cli;
mod clipboard;
mod files;
mod lock;
mod pages;
#[cfg(windows)]
mod http;
#[cfg(any(target_os = "android", target_os = "linux"))]
#[path = "http_rustls.rs"]
mod http;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "android")]
mod phone;
#[cfg(windows)]
mod single;
mod store;
mod updates;

use cli::{strings, CliResult};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::ipc::{Channel, Response};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, PhysicalPosition, State, Url, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent};

/// How long a call may take before it counts as lost: an ordinary one, one with a file, and the sign-in in the browser.
const CALL_LIMIT: Duration = Duration::from_secs(90);
const FILE_LIMIT: Duration = Duration::from_secs(30 * 60);
const LOGIN_LIMIT: Duration = Duration::from_secs(12 * 60);

/// The biggest file a question can carry.
const MAX_ASKED_BYTES: u64 = 40_000_000;

/// The files the user chose or dropped on the window; the page only knows their number here and their name.
#[derive(Default)]
struct Picked(Mutex<Vec<Given>>);

/// A file of the user, or one the window gave, which goes away with this.
struct Given {
    path: PathBuf,
    own: Option<files::Fetched>,
}

impl Picked {
    fn add(&self, path: PathBuf) -> Result<PickedFile, String> {
        let about = std::fs::metadata(&path).map_err(|e| e.to_string())?;
        if !about.is_file() {
            return Err("not a file".into());
        }
        let name = path.file_name().and_then(|name| name.to_str()).ok_or("invalid path")?.to_string();
        let id = self.keep(Given { path, own: None })?;
        Ok(PickedFile { id, name, size: about.len() })
    }

    fn keep(&self, file: Given) -> Result<usize, String> {
        let mut files = self.0.lock().map_err(|e| e.to_string())?;
        files.push(file);
        Ok(files.len() - 1)
    }

    /// Lets go of a file the window gave; false for one of the user.
    fn drop_own(&self, id: usize) -> Result<bool, String> {
        Ok(self.0.lock().map_err(|e| e.to_string())?.get_mut(id).and_then(|file| file.own.take()).is_some())
    }

    fn path(&self, id: usize) -> Result<PathBuf, String> {
        self.0.lock().map_err(|e| e.to_string())?.get(id).map(|file| file.path.clone()).ok_or_else(|| "no file was chosen".into())
    }
}

/// The folders notes are exported to; the page only knows their number.
#[derive(Default)]
struct Exports(Mutex<Vec<PathBuf>>);

/// The questions on their way, with what stops each.
#[derive(Default)]
struct Asking(Mutex<HashMap<u32, Arc<AtomicBool>>>);

#[derive(Serialize, Clone)]
struct PickedFile {
    id: usize,
    name: String,
    size: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderFile {
    id: usize,
    place: String,
    size: u64,
    created: Option<u64>,
    modified: Option<u64>,
}

/// A folder the user chose, with the files in it.
#[derive(Serialize)]
struct PickedFolder {
    name: String,
    files: Vec<FolderFile>,
}

/// The system's own windows for choosing a file, and a place for one.
#[cfg(not(target_os = "android"))]
mod dialogs {
    use std::path::PathBuf;
    use tauri::WebviewWindow;

    pub fn pick_file(window: &WebviewWindow) -> Result<Option<PathBuf>, String> {
        Ok(rfd::FileDialog::new().set_parent(window).pick_file())
    }

    pub fn pick_folder(window: &WebviewWindow) -> Result<Option<PathBuf>, String> {
        Ok(rfd::FileDialog::new().set_parent(window).pick_folder())
    }

    pub fn choose_place(window: &WebviewWindow, name: &str) -> Result<Option<PathBuf>, String> {
        Ok(rfd::FileDialog::new().set_parent(window).set_file_name(name).save_file())
    }
}

#[cfg(target_os = "android")]
mod dialogs {
    use crate::phone;
    use std::path::PathBuf;
    use tauri::WebviewWindow;

    pub fn pick_file(_window: &WebviewWindow) -> Result<Option<PathBuf>, String> {
        phone::pick_file()
    }

    pub fn pick_folder(_window: &WebviewWindow) -> Result<Option<PathBuf>, String> {
        Err("not on a phone".into())
    }

    pub fn choose_place(_window: &WebviewWindow, name: &str) -> Result<Option<String>, String> {
        phone::choose_place(name)
    }
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

async fn call(args: Vec<String>) -> Result<CliResult, String> {
    blocking(move || cli::run(args, None, CALL_LIMIT)).await
}

/// Who is signed in; `ok` is false when nobody is, or when Proton cannot be reached.
#[tauri::command]
async fn pass_info() -> Result<CliResult, String> {
    call(strings(&["info", "--output", "json"])).await
}

/// The web sign-in in the browser. Nothing it prints is passed on (it can carry the sign-in link).
#[tauri::command]
async fn pass_login() -> Result<bool, String> {
    blocking(|| cli::sign_in(LOGIN_LIMIT)).await
}

#[tauri::command]
fn pass_login_give_up() {
    cli::give_up_sign_in();
}

#[tauri::command]
async fn pass_logout() -> Result<CliResult, String> {
    blocking(|| {
        clipboard::forget_secret();
        #[cfg(target_os = "android")]
        let _ = phone::forget_widget_places();
        Ok(())
    })
    .await?;
    let result = call(strings(&["logout"])).await?;
    if result.ok {
        blocking(cli::forget_session).await?;
    }
    Ok(result)
}

#[tauri::command]
async fn pass_vaults() -> Result<CliResult, String> {
    call(strings(&["vault", "list", "--output", "json"])).await
}

#[tauri::command]
async fn pass_create_vault(name: String) -> Result<CliResult, String> {
    call(cli::create_vault_args(&name)?).await
}

#[tauri::command]
async fn pass_create_folder(share_id: String, parent_id: Option<String>, name: String) -> Result<CliResult, String> {
    call(cli::create_folder_args(&share_id, parent_id.as_deref(), &name)?).await
}

#[tauri::command]
async fn pass_rename_folder(share_id: String, folder_id: String, name: String) -> Result<CliResult, String> {
    call(cli::rename_folder_args(&share_id, &folder_id, &name)?).await
}

#[tauri::command]
async fn pass_move_folder(share_id: String, folder_id: String, parent_id: Option<String>) -> Result<CliResult, String> {
    call(cli::move_folder_args(&share_id, &folder_id, parent_id.as_deref())?).await
}

/// Deletes a folder, but only an empty one: Proton has no trash for folders.
#[tauri::command]
async fn pass_delete_folder(share_id: String, folder_id: String) -> Result<CliResult, String> {
    let args = cli::delete_folder_args(&share_id, &folder_id)?;
    let mut list_args = cli::vault_args(&["item", "list"], &share_id)?;
    list_args.extend(strings(&["--output", "json"]));
    let list = call(list_args).await?;
    if !list.ok {
        return Ok(list);
    }
    if !cli::folder_is_empty(&list, &folder_id)? {
        return Err("the folder is not empty".into());
    }
    call(args).await
}

/// Every active note of one vault with its text, and the vault's folders, as the CLI's JSON.
#[tauri::command]
async fn pass_notes(share_id: String) -> Result<CliResult, String> {
    let mut args = cli::vault_args(&["item", "list"], &share_id)?;
    args.extend(strings(&["--filter-type", "note", "--filter-state", "active", "--show-secrets", "--output", "json"]));
    call(args).await
}

/// One item with everything the CLI knows of it, among them the list of its attached files.
#[tauri::command]
async fn pass_item(share_id: String, item_id: String) -> Result<CliResult, String> {
    let mut args = cli::item_args(&["item", "view"], &share_id, &item_id)?;
    args.extend(strings(&["--output", "json"]));
    call(args).await
}

async fn call_with(args: Vec<String>, words: String) -> Result<CliResult, String> {
    blocking(move || cli::run(args, Some(words), CALL_LIMIT)).await
}

/// A new note. Every text goes in through the standard input, so it never meets a command line.
#[tauri::command]
async fn pass_create_note(share_id: String, folder_id: Option<String>, title: String, note: String) -> Result<CliResult, String> {
    call_with(cli::create_args(&share_id, folder_id.as_deref())?, cli::note_words(&title, &note)?).await
}

/// Changes the title and the text of a note.
#[tauri::command]
async fn pass_update_note(share_id: String, item_id: String, title: String, note: String) -> Result<CliResult, String> {
    call_with(cli::item_args(&["note", "edit"], &share_id, &item_id)?, cli::note_words(&title, &note)?).await
}

/// Adds a field without `from`, deletes one without `to`, or puts `to` in the place of `from`.
#[tauri::command]
async fn pass_change_field(share_id: String, item_id: String, from: Option<cli::Field>, to: Option<cli::Field>) -> Result<CliResult, String> {
    call_with(cli::item_args(&["note", "edit"], &share_id, &item_id)?, cli::field_words(from.as_ref(), to.as_ref())?).await
}

/// The versions of a note Proton still has, with their titles and texts. Fields are not in it.
#[tauri::command]
async fn pass_note_history(share_id: String, item_id: String) -> Result<CliResult, String> {
    call(cli::item_args(&["note", "history"], &share_id, &item_id)?).await
}

/// Makes many notes with one call; the answer has their ids in the same order.
#[tauri::command]
async fn pass_import_notes(share_id: String, notes: Vec<cli::ImportedNote>) -> Result<CliResult, String> {
    call_with(cli::vault_args(&["note", "import"], &share_id)?, cli::import_words(&notes)?).await
}

/// Takes an attached file off a note.
#[tauri::command]
async fn pass_detach(share_id: String, item_id: String, attachment_id: String) -> Result<CliResult, String> {
    call(cli::detach_args(&share_id, &item_id, &attachment_id)?).await
}

/// Moves a note to the trash; nothing is deleted for good.
#[tauri::command]
async fn pass_trash_note(share_id: String, item_id: String) -> Result<CliResult, String> {
    call(cli::item_args(&["item", "trash"], &share_id, &item_id)?).await
}

#[tauri::command]
async fn pass_move_note(share_id: String, item_id: String, folder_id: Option<String>) -> Result<CliResult, String> {
    call(cli::move_args(&share_id, &item_id, folder_id.as_deref())?).await
}

/// Asks for a file in the system's own dialog; `None` when nothing was chosen. The page gets its name, never its path.
#[tauri::command]
async fn pass_pick_file(window: WebviewWindow, picked: State<'_, Picked>) -> Result<Option<PickedFile>, String> {
    let chosen = blocking(move || dialogs::pick_file(&window)).await?;
    chosen.map(|path| picked.add(path)).transpose()
}

/// Asks for a folder and lists the files in it. The page gets their places in the folder, never where that is.
#[tauri::command]
async fn pick_folder(window: WebviewWindow, picked: State<'_, Picked>) -> Result<Option<PickedFolder>, String> {
    let chosen = blocking(move || {
        let Some(folder) = dialogs::pick_folder(&window)? else { return Ok(None) };
        let name = folder.file_name().and_then(|name| name.to_str()).unwrap_or_default().to_string();
        Ok(Some((name, files::files_in(&folder)?)))
    })
    .await?;
    let Some((name, found)) = chosen else { return Ok(None) };
    let known = |file: files::Found| Ok(FolderFile { id: picked.keep(Given { path: file.path, own: None })?, place: file.place, size: file.size, created: file.created, modified: file.modified });
    Ok(Some(PickedFolder { name, files: found.into_iter().map(known).collect::<Result<_, String>>()? }))
}

/// Takes the bytes of a picture from the clipboard, so that it can be attached like a chosen file.
#[tauri::command]
fn keep_pasted(request: tauri::ipc::Request<'_>, picked: State<'_, Picked>) -> Result<usize, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        // (Android's web view cannot send bytes as they are)
        tauri::ipc::InvokeBody::Json(value) => serde_json::from_value(value.clone()).map_err(|_| "not a file")?,
    };
    if bytes.is_empty() || bytes.len() as u64 > MAX_ASKED_BYTES {
        return Err("the file is too big".into());
    }
    let own = files::Fetched::with(&bytes)?;
    picked.keep(Given { path: own.path(), own: Some(own) })
}

/// Asks where to export notes and makes a new folder there; its number, or `None` when nothing was chosen.
#[tauri::command]
async fn export_open(window: WebviewWindow, exports: State<'_, Exports>, name: String) -> Result<Option<usize>, String> {
    #[cfg(not(target_os = "android"))]
    {
        let made = blocking(move || dialogs::pick_folder(&window)?.map(|parent| files::new_folder(&parent, &name)).transpose()).await?;
        let Some(folder) = made else { return Ok(None) };
        let mut folders = exports.0.lock().map_err(|e| e.to_string())?;
        folders.push(folder);
        Ok(Some(folders.len() - 1))
    }
    #[cfg(target_os = "android")]
    {
        let _ = (window, exports, name);
        Err("not on a phone".into())
    }
}

#[cfg(not(target_os = "android"))]
fn export_folder(exports: &State<'_, Exports>, folder: usize) -> Result<PathBuf, String> {
    exports.0.lock().map_err(|e| e.to_string())?.get(folder).cloned().ok_or_else(|| "no folder was chosen".into())
}

/// Writes a note as a text file into an exported folder.
#[tauri::command]
async fn export_note(exports: State<'_, Exports>, folder: usize, names: Vec<String>, text: String, modified: Option<u64>) -> Result<(), String> {
    #[cfg(not(target_os = "android"))]
    {
        let folder = export_folder(&exports, folder)?;
        blocking(move || files::write_note(&files::export_place(&folder, &names)?, &text, modified)).await
    }
    #[cfg(target_os = "android")]
    {
        let _ = (exports, folder, names, text, modified);
        Err("not on a phone".into())
    }
}

/// Saves an attached file into an exported folder.
#[tauri::command]
async fn export_file(exports: State<'_, Exports>, folder: usize, names: Vec<String>, share_id: String, item_id: String, attachment_id: String) -> Result<(), String> {
    #[cfg(not(target_os = "android"))]
    {
        let folder = export_folder(&exports, folder)?;
        blocking(move || fetch(&share_id, &item_id, &attachment_id)?.save_as(&files::export_place(&folder, &names)?)).await
    }
    #[cfg(target_os = "android")]
    {
        let _ = (exports, folder, names, share_id, item_id, attachment_id);
        Err("not on a phone".into())
    }
}

/// Attaches a file chosen before, under the given name.
#[tauri::command]
async fn pass_attach(picked: State<'_, Picked>, share_id: String, item_id: String, file_id: usize, name: String) -> Result<CliResult, String> {
    let file = picked.path(file_id)?;
    let args = cli::upload_args(&share_id, &item_id, &file, &name)?;
    blocking(move || cli::run(args, None, FILE_LIMIT)).await
}

fn fetch(share_id: &str, item_id: &str, attachment_id: &str) -> Result<files::Fetched, String> {
    let file = files::Fetched::new()?;
    let result = cli::run(cli::download_args(share_id, item_id, attachment_id, &file.path())?, None, FILE_LIMIT)?;
    if result.ok { Ok(file) } else { Err(result.stderr) }
}

/// The bytes of an attached file, to show it in the window. Nothing of it stays on the disk.
#[tauri::command]
async fn pass_read_file(share_id: String, item_id: String, attachment_id: String) -> Result<Response, String> {
    blocking(move || fetch(&share_id, &item_id, &attachment_id)?.read().map(Response::new)).await
}

/// Asks where to save an attached file, then saves it there; false when no place was chosen.
#[tauri::command]
async fn pass_save_file(window: WebviewWindow, share_id: String, item_id: String, attachment_id: String, name: String) -> Result<bool, String> {
    blocking(move || {
        let Some(target) = dialogs::choose_place(&window, &files::safe_name(&name))? else {
            return Ok(false);
        };
        saved(&target, fetch(&share_id, &item_id, &attachment_id).and_then(|file| file.save_as(&target)))
    })
    .await
}

/// How a saving ended. Android made the file empty when the place was chosen, so a failed one goes away.
#[cfg(target_os = "android")]
fn saved(place: &str, result: Result<(), String>) -> Result<bool, String> {
    if result.is_err() {
        let _ = phone::drop_place(place);
    }
    result.map(|()| true)
}

#[cfg(not(target_os = "android"))]
fn saved(_place: &Path, result: Result<(), String>) -> Result<bool, String> {
    result.map(|()| true)
}

#[tauri::command]
async fn clipboard_read() -> Result<String, String> {
    blocking(clipboard::read).await
}

#[tauri::command]
async fn clipboard_copy_secret(window: WebviewWindow, text: String) -> Result<(), String> {
    #[cfg(windows)]
    let handle = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    #[cfg(not(windows))]
    let handle = 0;
    #[cfg(not(windows))]
    let _ = window;
    blocking(move || clipboard::copy_secret(handle, &text)).await
}

/// The bars of the phone in the window's colours; a computer has none.
#[tauri::command]
async fn set_look(background: String, is_dark: bool) -> Result<(), String> {
    #[cfg(target_os = "android")]
    return blocking(move || phone::set_look(&background, is_dark)).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (background, is_dark);
        Ok(())
    }
}

/// What a widget on the phone's home screen asked for; a computer has none.
#[cfg(target_os = "android")]
#[tauri::command]
async fn take_errand() -> Result<Option<phone::Errand>, String> {
    blocking(phone::take_errand).await
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
async fn take_errand() -> Result<Option<()>, String> {
    Ok(None)
}

/// Gives a widget the place of today's notes; its name is shown on the home screen.
#[tauri::command]
async fn set_widget_place(widget: i32, share_id: String, folder_id: Option<String>, name: String) -> Result<(), String> {
    if !cli::valid_id(&share_id) || folder_id.as_deref().is_some_and(|id| !cli::valid_id(id)) {
        return Err("invalid place".into());
    }
    #[cfg(target_os = "android")]
    return blocking(move || phone::set_widget_place(widget, &share_id, folder_id.as_deref(), &name)).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (widget, name);
        Ok(())
    }
}

/// Shows the keyboard of the phone for the field that has the cursor.
#[tauri::command]
async fn show_keyboard() -> Result<(), String> {
    #[cfg(target_os = "android")]
    blocking(phone::show_keyboard).await?;
    Ok(())
}

/// Puts the app in the background, as Android's back does at the first page of an app.
#[tauri::command]
async fn hide_app() -> Result<(), String> {
    #[cfg(target_os = "android")]
    blocking(phone::hide).await?;
    Ok(())
}

/// Keeps a phone from stopping the app in the background while something is being saved.
#[tauri::command]
async fn stay_awake(is_saving: bool) -> Result<(), String> {
    #[cfg(target_os = "android")]
    blocking(move || phone::stay_awake(is_saving)).await?;
    #[cfg(not(target_os = "android"))]
    let _ = is_saving;
    Ok(())
}

/// Opens one of the app's own web pages in the browser.
#[tauri::command]
async fn open_page(page: pages::WebPage) -> Result<(), String> {
    blocking(move || pages::open(page)).await
}

fn store_file(app: &AppHandle, account: &str) -> Result<PathBuf, String> {
    if !cli::valid_id(account) {
        return Err("invalid account id".into());
    }
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("kept").join(store::name(account)))
}

/// The file of a version before 0.1.0, which has the account in its name.
fn old_store_file(file: &Path, account: &str) -> PathBuf {
    file.with_file_name(format!("{account}.bin"))
}

/// Gives a file of a version before 0.1.0 the name of today.
fn take_over_store(file: &Path, account: &str) {
    let named = old_store_file(file, account);
    if !file.exists() && named.exists() {
        let _ = std::fs::rename(named, file);
    }
}

/// The encrypted copy: everything, and what changed since that was written.
#[derive(Serialize)]
struct Kept {
    whole: Option<String>,
    changes: Option<String>,
}

#[tauri::command]
async fn store_read(app: AppHandle, account: String) -> Result<Kept, String> {
    let file = store_file(&app, &account)?;
    blocking(move || {
        take_over_store(&file, &account);
        Ok(Kept { whole: store::read(&file)?, changes: store::read(&store::changes(&file))? })
    })
    .await
}

#[tauri::command]
async fn store_write(app: AppHandle, account: String, is_whole: bool, data: String) -> Result<(), String> {
    let file = store_file(&app, &account)?;
    blocking(move || store::write(&if is_whole { file } else { store::changes(&file) }, &data)).await
}

#[tauri::command]
async fn store_set_aside(app: AppHandle, account: String) -> Result<(), String> {
    let file = store_file(&app, &account)?;
    blocking(move || {
        #[cfg(target_os = "android")]
        phone::keys()?; // (without its keys no copy can be read, so nothing is wrong with this one)
        store::set_aside(&file)
    })
    .await
}

#[tauri::command]
async fn store_clear(app: AppHandle, account: String) -> Result<(), String> {
    let file = store_file(&app, &account)?;
    blocking(move || {
        store::clear(&old_store_file(&file, &account))?;
        store::clear(&file)
    })
    .await
}

fn window_id(window: &WebviewWindow) -> Result<isize, String> {
    #[cfg(windows)]
    return Ok(window.hwnd().map_err(|e| e.to_string())?.0 as isize);
    #[cfg(not(windows))]
    {
        let _ = window;
        Ok(0)
    }
}

#[tauri::command]
async fn lock_kind() -> Result<lock::Kind, String> {
    blocking(|| Ok(lock::kind())).await
}

/// Asks whether the owner is here; `reason` stands in the question of the system.
#[tauri::command]
async fn lock_verify(window: WebviewWindow, reason: String) -> Result<lock::Answer, String> {
    let window = window_id(&window)?;
    blocking(move || lock::verify(window, &reason)).await
}

/// Whether this is the password of the app, on Linux. Without a kept one there is nothing to check against.
#[tauri::command]
async fn lock_check_password(app: AppHandle, password: String) -> Result<lock::Answer, String> {
    #[cfg(target_os = "linux")]
    {
        let file = lock_file(&app)?;
        blocking(move || {
            Ok(match lock::password::is_right(&file, &password)? {
                Some(true) => lock::Answer::Verified,
                Some(false) => lock::Answer::Refused,
                None => lock::Answer::Unavailable,
            })
        })
        .await
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, password);
        Err("the system asks here".into())
    }
}

/// Keeps the password of the app; an empty one forgets it.
#[tauri::command]
async fn lock_set_password(app: AppHandle, password: String) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let file = lock_file(&app)?;
        blocking(move || if password.is_empty() { store::clear(&file) } else { lock::password::keep(&file, &password) }).await
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, password);
        Ok(())
    }
}

/// Keeps pictures of the window out of the taskbar, and of the recent apps on a phone.
#[tauri::command]
fn lock_hide_preview(window: WebviewWindow, on: bool) -> Result<(), String> {
    lock::hide_preview(window_id(&window)?, on);
    Ok(())
}

/// Shows the page of a phone again after the locked app was away, once it has drawn itself; a computer hides nothing.
#[tauri::command]
async fn lock_show_page() -> Result<(), String> {
    #[cfg(target_os = "android")]
    return blocking(phone::show_page).await;
    #[cfg(not(target_os = "android"))]
    Ok(())
}

#[cfg(target_os = "linux")]
fn lock_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("lock.bin"))
}

/// The number of the newest version on GitHub.
#[tauri::command]
async fn newest_version() -> Result<String, String> {
    blocking(updates::newest).await
}

fn key_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("assistant").join("lumo-key.bin"))
}

/// The kept key, read only when the question goes to Lumo.
fn lumo_key(service: assistant::Service, file: &Path) -> Result<Option<String>, String> {
    if service == assistant::Service::Lumo { store::read(file) } else { Ok(None) }
}

/// A file another app asked the app to open; `None` when there is none, and always on a computer.
#[tauri::command]
async fn take_opened_file(picked: State<'_, Picked>) -> Result<Option<PickedFile>, String> {
    #[cfg(target_os = "android")]
    return blocking(phone::take_opened).await?.map(|path| picked.add(path)).transpose();
    #[cfg(not(target_os = "android"))]
    {
        let _ = picked;
        Ok(None)
    }
}

/// The bytes of a file the user chose, to show it in the window.
#[tauri::command]
async fn read_opened_file(picked: State<'_, Picked>, file_id: usize) -> Result<Response, String> {
    let path = picked.path(file_id)?;
    blocking(move || files::read_shown(&path).map(Response::new)).await
}

/// Asks where to save a copy of a file the user chose, then saves it there; false when no place was chosen.
#[tauri::command]
async fn save_opened_file(window: WebviewWindow, picked: State<'_, Picked>, file_id: usize, name: String) -> Result<bool, String> {
    let path = picked.path(file_id)?;
    blocking(move || {
        let Some(target) = dialogs::choose_place(&window, &files::safe_name(&name))? else {
            return Ok(false);
        };
        saved(&target, files::copy_to(&path, &target))
    })
    .await
}

/// A shown file is closed: its copy goes, where the system gave one instead of the file itself.
#[tauri::command]
async fn close_opened_file(picked: State<'_, Picked>, file_id: usize) -> Result<(), String> {
    if picked.drop_own(file_id)? {
        return Ok(());
    }
    let path = picked.path(file_id)?;
    #[cfg(target_os = "android")]
    return blocking(move || phone::drop_copy(&path)).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = path;
        Ok(())
    }
}

/// The bytes of a file the user chose or dropped, for a question.
#[tauri::command]
async fn read_picked_file(picked: State<'_, Picked>, file_id: usize) -> Result<Response, String> {
    let path = picked.path(file_id)?;
    blocking(move || files::read_given(&path, MAX_ASKED_BYTES).map(Response::new)).await
}

/// Whether there is a Lumo key; the key itself never goes back to the page.
#[tauri::command]
async fn assistant_has_key(app: AppHandle) -> Result<bool, String> {
    let file = key_file(&app)?;
    blocking(move || Ok(store::read(&file)?.is_some())).await
}

/// Keeps the Lumo key encrypted; an empty one deletes it.
#[tauri::command]
async fn assistant_set_key(app: AppHandle, key: String) -> Result<(), String> {
    let file = key_file(&app)?;
    let key = key.trim().to_string();
    if key.is_empty() {
        return blocking(move || store::clear(&file)).await;
    }
    if !assistant::valid_key(&key) {
        return Err("assistant key".into());
    }
    blocking(move || store::write(&file, &key)).await
}

#[tauri::command]
async fn assistant_models(app: AppHandle, service: assistant::Service, url: String) -> Result<String, String> {
    let file = key_file(&app)?;
    blocking(move || assistant::models(service, &url, lumo_key(service, &file)?.as_deref())).await
}

/// Asks a model; the lines of its answer go to the page as they arrive.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn assistant_ask(app: AppHandle, asking: State<'_, Asking>, id: u32, service: assistant::Service, url: String, model: String, messages: serde_json::Value, on_line: Channel<String>) -> Result<(), String> {
    let file = key_file(&app)?;
    let stop = Arc::new(AtomicBool::new(false));
    asking.0.lock().map_err(|e| e.to_string())?.insert(id, stop.clone());
    let result = blocking(move || {
        let key = lumo_key(service, &file)?;
        assistant::ask(assistant::Question { service, url: &url, model: &model, messages }, key.as_deref(), &stop, |line| {
            let _ = on_line.send(line);
        })
    })
    .await;
    asking.0.lock().map_err(|e| e.to_string())?.remove(&id);
    result
}

#[tauri::command]
fn assistant_stop(asking: State<'_, Asking>, id: u32) -> Result<(), String> {
    if let Some(stop) = asking.0.lock().map_err(|e| e.to_string())?.get(&id) {
        stop.store(true, Ordering::Relaxed);
    }
    Ok(())
}

/// Files held over the window or dropped on it; the page gets where, and their names but not their paths.
#[derive(Serialize, Clone)]
struct FilesOver {
    x: f64,
    y: f64,
    /// Empty until they are dropped.
    files: Vec<PickedFile>,
}

fn pass_on_files(window: &Window, event: &DragDropEvent) {
    let at = |position: &PhysicalPosition<f64>, files| {
        let place = position.to_logical::<f64>(window.scale_factor().unwrap_or(1.0));
        FilesOver { x: place.x, y: place.y, files }
    };
    let _ = match event {
        DragDropEvent::Enter { position, .. } | DragDropEvent::Over { position } => window.emit("files-over", at(position, Vec::new())),
        DragDropEvent::Drop { paths, position } => {
            let picked = window.state::<Picked>();
            window.emit("files-dropped", at(position, paths.iter().filter_map(|path| picked.add(path.clone()).ok()).collect()))
        }
        _ => window.emit("files-left", ()),
    };
}

/// The page itself; nothing else ever loads in the window.
fn is_own_page(url: &Url) -> bool {
    let is_dev = cfg!(debug_assertions) && url.host_str() == Some("localhost");
    is_dev || url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(windows)]
    if !single::is_first() {
        return single::show_running();
    }
    #[cfg(target_os = "linux")]
    glib::set_prgname(Some("eu.akoos.notes")); // (the desktop finds the icon of a window by this name)
    let builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    let builder = builder.plugin(phone::plugin());
    builder
        .manage(Picked::default())
        .manage(Asking::default())
        .manage(Exports::default())
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(event) = event {
                pass_on_files(window, event);
            }
        })
        .setup(|app| {
            #[cfg(not(target_os = "android"))]
            files::clear_fetched();
            let config = app.config().app.windows.first().ok_or("no window")?.clone();
            WebviewWindowBuilder::from_config(app.handle(), &config)?
                .on_navigation(is_own_page)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .on_download(|_, _| false)
                .build()?;
            #[cfg(target_os = "android")]
            tauri::async_runtime::spawn_blocking(files::clear_fetched);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pass_info,
            pass_login,
            pass_login_give_up,
            pass_logout,
            pass_vaults,
            pass_create_vault,
            pass_create_folder,
            pass_rename_folder,
            pass_move_folder,
            pass_delete_folder,
            pass_notes,
            pass_item,
            pass_create_note,
            pass_update_note,
            pass_trash_note,
            pass_move_note,
            pass_change_field,
            pass_note_history,
            pass_import_notes,
            pass_detach,
            pass_pick_file,
            pass_attach,
            pick_folder,
            keep_pasted,
            export_open,
            export_note,
            export_file,
            pass_read_file,
            pass_save_file,
            read_picked_file,
            take_opened_file,
            read_opened_file,
            save_opened_file,
            close_opened_file,
            assistant_has_key,
            assistant_set_key,
            assistant_models,
            assistant_ask,
            assistant_stop,
            clipboard_read,
            clipboard_copy_secret,
            set_look,
            hide_app,
            stay_awake,
            open_page,
            newest_version,
            lock_kind,
            lock_verify,
            lock_check_password,
            lock_set_password,
            lock_hide_preview,
            lock_show_page,
            take_errand,
            set_widget_place,
            show_keyboard,
            store_read,
            store_write,
            store_set_aside,
            store_clear
        ])
        .build(tauri::generate_context!())
        .expect("error while running Notes")
        .run(|_app, event| match event {
            tauri::RunEvent::Exit => {
                cli::end_sign_in();
                #[cfg(not(target_os = "android"))]
                clipboard::forget_secret();
                files::clear_fetched();
            }
            // (GTK lets only one Notes run, and says this again in it when another one is started)
            #[cfg(target_os = "linux")]
            tauri::RunEvent::Ready => {
                if let Some(window) = _app.get_webview_window("main") {
                    let _ = window.unminimize().and_then(|()| window.set_focus());
                }
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::is_own_page;

    #[test]
    fn the_window_stays_on_its_own_page() {
        assert!(is_own_page(&"http://tauri.localhost/".parse().unwrap()));
        assert!(!is_own_page(&"https://example.com/".parse().unwrap()));
        assert!(!is_own_page(&"https://tauri.localhost.example.com/".parse().unwrap()));
    }
}
