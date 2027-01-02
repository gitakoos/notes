mod assistant;
mod cli;
mod clipboard;
mod files;
mod lock;
mod log;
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
mod move_window;
mod reminders;
#[cfg(windows)]
mod single;
mod storage;
#[cfg(any(target_os = "android", test))]
mod tick;
mod store;
#[cfg(windows)]
mod tray;
mod updates;
#[cfg(windows)]
mod webview;

use cli::{strings, CliResult};
use serde::Serialize;
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody, Response};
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
struct Picked(Mutex<Vec<files::Given>>);

impl Picked {
    fn add(&self, path: PathBuf) -> Result<PickedFile, String> {
        let about = std::fs::metadata(&path).map_err(|e| e.to_string())?;
        if !about.is_file() {
            return Err("not a file".into());
        }
        let name = path.file_name().and_then(|name| name.to_str()).ok_or("invalid path")?.to_string();
        let id = self.keep(files::Given::File(path))?;
        Ok(PickedFile { id, name, size: about.len() })
    }

    fn keep(&self, file: files::Given) -> Result<usize, String> {
        let mut files = self.0.lock().map_err(|e| e.to_string())?;
        files.push(file);
        Ok(files.len() - 1)
    }

    /// Lets go of a file; its path, when it is one on the disk.
    fn forget(&self, id: usize) -> Result<Option<PathBuf>, String> {
        let given = self.0.lock().map_err(|e| e.to_string())?.get_mut(id).map(|file| std::mem::replace(file, files::Given::Memory(Arc::default())));
        Ok(given.and_then(|file| if let files::Given::File(path) = file { Some(path) } else { None }))
    }

    fn file(&self, id: usize) -> Result<files::Given, String> {
        self.0.lock().map_err(|e| e.to_string())?.get(id).cloned().ok_or_else(|| "no file was chosen".into())
    }
}

/// The folders notes are exported to; the page only knows their number.
#[derive(Default)]
struct Exports(#[cfg(not(target_os = "android"))] Mutex<Vec<PathBuf>>);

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

    pub fn pick_files(window: &WebviewWindow, many: bool) -> Result<Vec<PathBuf>, String> {
        let dialog = rfd::FileDialog::new().set_parent(window);
        Ok(if many { dialog.pick_files().unwrap_or_default() } else { dialog.pick_file().into_iter().collect() })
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

    pub fn pick_files(_window: &WebviewWindow, many: bool) -> Result<Vec<PathBuf>, String> {
        phone::pick_files(many)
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
    blocking(|| cli::account(CALL_LIMIT)).await
}

/// The web sign-in in the browser. Nothing it prints is passed on (it can carry the sign-in link), only that it asks for the extra password, every time it does.
#[tauri::command]
async fn pass_login(on_extra_password: Channel<()>) -> Result<bool, String> {
    blocking(|| {
        let started = Instant::now();
        let result = cli::sign_in(LOGIN_LIMIT, move || {
            let _ = on_extra_password.send(());
        });
        log::ended("proton", "sign_in", started, &result);
        if !matches!(result, Ok(true)) {
            let _ = cli::account(CALL_LIMIT);
        }
        result
    })
    .await
}

#[tauri::command]
async fn pass_login_extra_password(password: String) -> Result<(), String> {
    blocking(move || cli::give_extra_password(&password)).await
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
        let _ = phone::forget_kept();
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
async fn pass_change_vault(share_id: String, name: Option<String>, icon: Option<u8>, color: Option<u8>) -> Result<CliResult, String> {
    call(cli::change_vault_args(&share_id, name.as_deref(), icon, color)?).await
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

/// Deletes a folder, but only an empty one: Proton has no trash for folders. What is in the trash from it goes to the top of the
/// vault first and stays in the trash, so it can still be restored.
#[tauri::command]
async fn pass_delete_folder(share_id: String, folder_id: String) -> Result<CliResult, String> {
    let args = cli::delete_folder_args(&share_id, &folder_id)?;
    let mut list_args = cli::vault_args(&["item", "list"], &share_id)?;
    list_args.extend(strings(&["--output", "json"]));
    let list = call(list_args).await?;
    if !list.ok {
        return Ok(list);
    }
    for item_id in cli::trashed_in(&list, &folder_id)? {
        let moved = call(cli::move_args(&share_id, &item_id, None)?).await?;
        if !moved.ok {
            return Ok(moved);
        }
    }
    call(args).await
}

/// The notes of one vault, the items of the chosen kinds, and the vault's folders, as the CLI's JSON.
#[tauri::command]
async fn pass_notes(share_id: String, kinds: Vec<cli::ItemKind>) -> Result<CliResult, String> {
    call(cli::list_args(&share_id, &kinds)?).await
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

/// A new item of another kind than a note; the answer has its id in a list.
#[tauri::command]
async fn pass_create_item(share_id: String, folder_id: Option<String>, kind: cli::ItemKind, title: String, note: String, fields: Vec<cli::Field>) -> Result<CliResult, String> {
    call_with(cli::vault_args(&["note", "import"], &share_id)?, cli::item_words(kind, folder_id.as_deref(), &title, &note, &fields)?).await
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

/// The versions of a note Proton still has, with their titles and texts.
#[tauri::command]
async fn pass_note_history(share_id: String, item_id: String) -> Result<CliResult, String> {
    call(cli::item_args(&["note", "history"], &share_id, &item_id)?).await
}

/// Makes many notes with one call; the answer has their ids in the same order.
#[tauri::command]
async fn pass_import_notes(share_id: String, notes: Vec<cli::ImportedNote>) -> Result<CliResult, String> {
    call_with(cli::vault_args(&["note", "import"], &share_id)?, cli::import_words(&notes)?).await
}

/// Who can open an item, who is invited to it, and the links to it.
#[tauri::command]
async fn pass_shared(share_id: String, item_id: String) -> Result<CliResult, String> {
    call(cli::item_args(&["note", "shared"], &share_id, &item_id)?).await
}

/// Makes a secure link to an item; the answer has the link with its key.
#[tauri::command]
async fn pass_link(share_id: String, item_id: String, expires_in: u64, max_reads: Option<u32>) -> Result<CliResult, String> {
    call_with(cli::item_args(&["note", "link"], &share_id, &item_id)?, cli::link_words(expires_in, max_reads)?).await
}

#[tauri::command]
async fn pass_unlink(share_id: String, item_id: String, link_id: String) -> Result<CliResult, String> {
    call(cli::unlink_args(&share_id, &item_id, &link_id)?).await
}

/// Shares an item with somebody through Proton.
#[tauri::command]
async fn pass_invite(share_id: String, item_id: String, email: String, role: cli::Role) -> Result<CliResult, String> {
    call_with(cli::item_args(&["note", "invite"], &share_id, &item_id)?, cli::invite_words(&email, role)?).await
}

#[tauri::command]
async fn pass_uninvite(share_id: String, item_id: String, invite_id: String, is_new: bool) -> Result<CliResult, String> {
    call(cli::uninvite_args(&share_id, &item_id, &invite_id, is_new)?).await
}

/// Takes an item away from somebody it was shared with.
#[tauri::command]
async fn pass_expel(share_id: String, member_share_id: String) -> Result<CliResult, String> {
    call(cli::expel_args(&share_id, &member_share_id)?).await
}

/// Offers a text to the other apps of the phone; a computer has no such list.
#[tauri::command]
async fn share_text(text: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    return blocking(move || phone::share_text(&text)).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = text;
        Err("only on a phone".into())
    }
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

/// Asks for files in the system's own dialog, one or `many`; none when nothing was chosen. The page gets their names, never their paths.
#[tauri::command]
async fn pass_pick_files(window: WebviewWindow, picked: State<'_, Picked>, many: bool) -> Result<Vec<PickedFile>, String> {
    let chosen = blocking(move || dialogs::pick_files(&window, many)).await?;
    chosen.into_iter().map(|path| picked.add(path)).collect()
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
    let known = |file: files::Found| Ok(FolderFile { id: picked.keep(files::Given::File(file.path))?, place: file.place, size: file.size, created: file.created, modified: file.modified });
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
    picked.keep(files::Given::Memory(Arc::new(bytes)))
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
        blocking(move || save_attached(None, &files::export_place(&folder, &names)?, &share_id, &item_id, &attachment_id)).await
    }
    #[cfg(target_os = "android")]
    {
        let _ = (exports, folder, names, share_id, item_id, attachment_id);
        Err("not on a phone".into())
    }
}

/// A file chosen before, with the note it goes to and its name there.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChosenFile {
    item_id: String,
    file_id: usize,
    name: String,
}

/// Attaches files chosen before to notes of a vault with one call; the answer says for each how it went.
#[tauri::command]
async fn pass_attach_files(picked: State<'_, Picked>, share_id: String, files: Vec<ChosenFile>) -> Result<CliResult, String> {
    let given = files.iter().map(|file| picked.file(file.file_id)).collect::<Result<Vec<_>, _>>()?;
    blocking(move || {
        let sizes = given.iter().map(|file| file.size()).collect::<Result<Vec<_>, _>>()?;
        let named: Vec<_> = files.into_iter().zip(&sizes).map(|(ChosenFile { item_id, name, .. }, &size)| cli::FileToAttach { item_id, name, size }).collect();
        send_files(&share_id, &named, move |pipe| given.iter().zip(sizes).try_for_each(|(file, size)| file.copy_exactly(size, pipe)))
    })
    .await
}

/// Attaches several files with one call; `feed` writes the bytes of all of them, one after the other.
fn send_files(share_id: &str, files: &[cli::FileToAttach], feed: impl FnOnce(&mut dyn Write) -> Result<(), String> + Send + 'static) -> Result<CliResult, String> {
    let args = cli::vault_args(&["note", "attach-files"], share_id)?;
    let line = cli::files_words(files)?;
    let all = move |pipe: &mut dyn Write| pipe.write_all(line.as_bytes()).map_err(|e| e.to_string()).and_then(|()| feed(pipe));
    cli::send_file(args, Box::new(all), FILE_LIMIT)
}

/// Saves an attached file. It goes from the CLI, or from the copy of it here, straight into the file the user wanted.
fn save_attached(seen: Option<&Path>, target: &files::Target, share_id: &str, item_id: &str, attachment_id: &str) -> Result<(), String> {
    let args = cli::file_args(share_id, item_id, attachment_id)?;
    let copy = seen.and_then(store::read_seen);
    // (Android empties a file as it opens it, so there the new one is whole before that)
    #[cfg(target_os = "android")]
    let copy = Some(copy.map_or_else(|| cli::fetch_file(args.clone(), Vec::new(), FILE_LIMIT), Ok)?);
    files::save(target, |mut file| match copy {
        Some(bytes) => file.write_all(&bytes).map_err(|e| format!("the file could not be written: {e}")),
        None => cli::fetch_file(args, file, FILE_LIMIT).map(|_| ()),
    })?;
    files::mark_as_foreign(target);
    Ok(())
}

/// Hands the bytes of a file to the page. As the answer of a command they would go as text on Android, which ends the page with a file of 20 MB.
fn hand_over(bytes: Vec<u8>, to: &Channel<Response>) -> Result<(), String> {
    to.send(Response::new(bytes)).map_err(|e| e.to_string())
}

/// Tells the page of a file that was read; its bytes follow as they are.
fn give_file(id: &str, bytes: Vec<u8>, to: &Channel<InvokeResponseBody>) -> Result<(), String> {
    to.send(InvokeResponseBody::Json(serde_json::json!({ "id": id }).to_string())).map_err(|e| e.to_string())?;
    to.send(InvokeResponseBody::Raw(bytes)).map_err(|e| e.to_string())
}

/// Files of a note, to show them in the window: the ones read before from their encrypted copies, all others with one call.
/// The list of the note's files comes with that call, which is made only for the list too when no file is named.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn pass_read_files(app: AppHandle, account: String, share_id: String, item_id: String, ids: Vec<String>, names: Vec<String>, with_list: bool, files: Channel<InvokeResponseBody>) -> Result<(), String> {
    let store = store_file(&app, &account)?;
    let clears = store::clears();
    blocking(move || {
        let mut missing = Vec::new();
        for id in ids {
            match store::read_seen(&seen_file(&store, &id)?) {
                Some(bytes) => give_file(&id, bytes, &files)?,
                None => missing.push(id),
            }
        }
        // (the bytes can reach the page after the end of this call, so the end is told the same way)
        let told = files.clone();
        let end = move || told.send(InvokeResponseBody::Json("{}".into())).map_err(|e| e.to_string());
        if missing.is_empty() && !with_list {
            return end();
        }
        let folder = store::seen_folder(&store);
        let give = move |file| match file {
            cli::NoteFile::List(line) => files.send(InvokeResponseBody::Json(line)).map_err(|e| e.to_string()),
            cli::NoteFile::Failed { id, why } => files.send(InvokeResponseBody::Json(serde_json::json!({ "id": id, "error": why }).to_string())).map_err(|e| e.to_string()),
            cli::NoteFile::Read { id, bytes } => {
                let to = seen_file(&store, &id)?;
                give_file(&id, bytes.clone(), &files)?;
                if store::keep_seen(&bytes, &to, clears).is_err() {
                    log::note("store", "seen", &[("failed", "write".into())]); // (it is only read again the next time)
                }
                Ok(())
            }
        };
        cli::read_files(&share_id, &item_id, &cli::WantedFiles { ids: missing, names }, files::MAX_SHOWN_BYTES, FILE_LIMIT, give)?;
        end()?;
        if folder.exists() { store::trim_seen(&folder, store::MAX_SEEN_BYTES) } else { Ok(()) }
    })
    .await
}

/// Asks where to save an attached file, then saves it there; false when no place was chosen.
#[tauri::command]
async fn pass_save_file(app: AppHandle, window: WebviewWindow, account: String, share_id: String, item_id: String, attachment_id: String, name: String) -> Result<bool, String> {
    let seen = seen_file(&store_file(&app, &account)?, &attachment_id)?;
    blocking(move || {
        let Some(target) = dialogs::choose_place(&window, &files::safe_name(&name))? else {
            return Ok(false);
        };
        save_attached(Some(&seen), &target, &share_id, &item_id, &attachment_id).map(|()| true)
    })
    .await
}

#[tauri::command]
async fn clipboard_read() -> Result<String, String> {
    blocking(clipboard::read).await
}

/// Moves the window with the mouse that holds it.
#[tauri::command]
fn move_window(window: WebviewWindow) -> Result<(), String> {
    #[cfg(windows)]
    return move_window::start(&window);
    #[cfg(target_os = "linux")]
    return window.start_dragging().map_err(|e| e.to_string());
    #[cfg(target_os = "android")]
    {
        let _ = window;
        Ok(())
    }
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

/// The widgets of the phone with something of the notes, and the ticks made on them; a computer has none.
#[tauri::command]
async fn content_widgets() -> Result<Option<serde_json::Value>, String> {
    #[cfg(target_os = "android")]
    return blocking(phone::content_widgets).await;
    #[cfg(not(target_os = "android"))]
    Ok(None)
}

/// What widgets show from now on, as a JSON list.
#[tauri::command]
async fn show_widgets(views: String, seen: i32) -> Result<(), String> {
    #[cfg(target_os = "android")]
    return blocking(move || phone::show_widgets(&views, seen)).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (views, seen);
        Ok(())
    }
}

/// Asks the home screen of the phone for a new widget.
#[tauri::command]
async fn pin_widget(view: String) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    return blocking(move || phone::pin_widget(&view)).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = view;
        Ok(false)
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

/// Gives the system the reminders that come next, in the place of the ones it has.
#[tauri::command]
async fn reminders_set(app: AppHandle, reminders: Vec<reminders::Reminder>, labels: reminders::Labels) -> Result<(), String> {
    blocking(move || {
        let (started, count) = (Instant::now(), reminders.len());
        let result = reminders::set(&app, reminders, labels);
        log::note("reminders", "set", &[("count", count.into())]);
        if result.is_err() {
            log::ended("reminders", "set", started, &result);
        }
        result
    })
    .await
}

/// Whether the system shows notifications of the app. A phone asks the user for it first.
#[tauri::command]
async fn reminders_allowed(app: AppHandle) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        let _ = app;
        blocking(phone::may_notify).await
    }
    #[cfg(not(target_os = "android"))]
    blocking(move || reminders::allowed(&app)).await
}

/// The note of a notification that was clicked, if there is one that was not taken yet.
#[tauri::command]
async fn take_reminder() -> Result<Option<String>, String> {
    #[cfg(target_os = "android")]
    return blocking(phone::take_reminder).await;
    #[cfg(not(target_os = "android"))]
    Ok(reminders::take_clicked())
}

/// Hides the window; an icon beside the clock brings it back.
#[cfg(windows)]
#[tauri::command]
async fn tray_hide(app: AppHandle, labels: tray::Labels) -> Result<(), String> {
    blocking(move || tray::hide(&app, &labels)).await
}

/// The page is done with its work in the tray, and sleeps until the window is back.
#[cfg(windows)]
#[tauri::command]
async fn tray_sleep(app: AppHandle) -> Result<(), String> {
    blocking(move || tray::sleep(&app)).await
}

/// Keeps a phone from stopping the app in the background while something is being saved. At its end a notification tells whether all of it `is_saved`, if that is given.
#[tauri::command]
async fn stay_awake(is_saving: bool, is_saved: Option<bool>) -> Result<(), String> {
    #[cfg(target_os = "android")]
    blocking(move || phone::stay_awake(is_saving, is_saved)).await?;
    #[cfg(not(target_os = "android"))]
    let _ = (is_saving, is_saved);
    Ok(())
}

/// Opens one of the app's own web pages in the browser.
#[tauri::command]
async fn open_page(page: pages::WebPage) -> Result<(), String> {
    blocking(move || pages::open(page)).await
}

/// Opens the page of a link in a note in the browser, when the link is clicked.
#[tauri::command]
async fn open_link(address: String) -> Result<(), String> {
    blocking(move || pages::open_link(&address)).await
}

fn store_file(app: &AppHandle, account: &str) -> Result<PathBuf, String> {
    if !cli::valid_id(account) {
        return Err("invalid account id".into());
    }
    Ok(storage::folder(app)?.join("kept").join(store::name(account)))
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
    blocking(move || if is_whole { store::write_whole(&file, &data) } else { store::write(&store::changes(&file), &data) }).await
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

/// Where the encrypted copy of a file that was read from Proton is.
fn seen_file(store: &Path, id: &str) -> Result<PathBuf, String> {
    if !cli::valid_id(id) {
        return Err("invalid file id".into());
    }
    Ok(store::seen_folder(store).join(format!("{id}.bin")))
}

/// Deletes the copies of the files that no note has any more: all but these.
#[tauri::command]
async fn seen_keep_only(app: AppHandle, account: String, ids: Vec<String>) -> Result<(), String> {
    let store = store_file(&app, &account)?;
    let wanted = ids.iter().map(|id| seen_file(&store, id)).collect::<Result<Vec<_>, _>>()?;
    blocking(move || store::keep_only(&store::seen_folder(&store), &wanted)).await
}

#[tauri::command]
async fn seen_drop(app: AppHandle, account: String, id: String) -> Result<(), String> {
    let sealed = seen_file(&store_file(&app, &account)?, &id)?;
    blocking(move || if sealed.exists() { std::fs::remove_file(sealed).map_err(|e| e.to_string()) } else { Ok(()) }).await
}

/// Where a file of an account waits, encrypted, until Proton has it.
fn waiting_file(app: &AppHandle, account: &str, id: &str) -> Result<PathBuf, String> {
    if !cli::valid_id(id) {
        return Err("invalid file id".into());
    }
    Ok(store::files_folder(&store_file(app, account)?).join(format!("{id}.bin")))
}

/// Keeps an encrypted copy of a chosen or pasted file until it is attached.
#[tauri::command]
async fn waiting_keep(app: AppHandle, picked: State<'_, Picked>, account: String, id: String, file_id: usize) -> Result<(), String> {
    let (from, to) = (picked.file(file_id)?, waiting_file(&app, &account, &id)?);
    blocking(move || from.seal(&to)).await
}

/// Attaches a file that waited. It goes to the CLI as it is opened, and is never on the disk without its encryption.
#[tauri::command]
async fn waiting_attach(app: AppHandle, account: String, id: String, share_id: String, item_id: String, name: String) -> Result<CliResult, String> {
    let sealed = waiting_file(&app, &account, &id)?;
    blocking(move || {
        let args = cli::attach_args(&share_id, &item_id, &name, files::size_of_waiting(&sealed)?)?;
        cli::send_file(args, Box::new(move |pipe| store::open_file(&sealed, pipe)), FILE_LIMIT)
    })
    .await
}

#[tauri::command]
async fn waiting_read(app: AppHandle, account: String, id: String, bytes: Channel<Response>) -> Result<(), String> {
    let sealed = waiting_file(&app, &account, &id)?;
    blocking(move || hand_over(files::read_waiting(&sealed)?, &bytes)).await
}

/// Deletes the waiting files of an account, all but these.
/// A file that waits, with its name in the note.
#[derive(serde::Deserialize)]
struct WaitingFile {
    id: String,
    name: String,
}

/// Attaches files that waited to a note with one call; the answer says for each how it went.
#[tauri::command]
async fn waiting_attach_files(app: AppHandle, account: String, share_id: String, item_id: String, files: Vec<WaitingFile>) -> Result<CliResult, String> {
    let sealed = files.iter().map(|file| waiting_file(&app, &account, &file.id)).collect::<Result<Vec<_>, _>>()?;
    blocking(move || {
        let sizes = sealed.iter().map(|file| files::size_of_waiting(file)).collect::<Result<Vec<_>, _>>()?;
        let named: Vec<_> = files.into_iter().zip(sizes).map(|(WaitingFile { name, .. }, size)| cli::FileToAttach { item_id: item_id.clone(), name, size }).collect();
        send_files(&share_id, &named, move |pipe| sealed.iter().try_for_each(|file| store::open_file(file, pipe)))
    })
    .await
}

#[tauri::command]
async fn waiting_keep_only(app: AppHandle, account: String, ids: Vec<String>) -> Result<(), String> {
    let folder = store::files_folder(&store_file(&app, &account)?);
    let wanted = ids.iter().map(|id| waiting_file(&app, &account, id)).collect::<Result<Vec<_>, _>>()?;
    blocking(move || store::keep_only(&folder, &wanted)).await
}

/// Proton has a file that waited: its copy stays as the one of a file that was read, so that it need not come back.
#[tauri::command]
async fn waiting_settle(app: AppHandle, account: String, id: String, attachment_id: String) -> Result<(), String> {
    let store = store_file(&app, &account)?;
    let (from, to) = (waiting_file(&app, &account, &id)?, seen_file(&store, &attachment_id)?);
    blocking(move || {
        let folder = store::seen_folder(&store);
        std::fs::create_dir_all(&folder).and_then(|()| std::fs::rename(from, to)).map_err(|e| e.to_string())?;
        store::trim_seen(&folder, store::MAX_SEEN_BYTES)
    })
    .await
}

#[tauri::command]
async fn waiting_drop(app: AppHandle, account: String, id: String) -> Result<(), String> {
    let sealed = waiting_file(&app, &account, &id)?;
    blocking(move || if sealed.exists() { std::fs::remove_file(sealed).map_err(|e| e.to_string()) } else { Ok(()) }).await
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
    Ok(storage::folder(app)?.join("lock.bin"))
}

/// The number of the newest version on GitHub.
#[tauri::command]
async fn newest_version() -> Result<String, String> {
    blocking(|| {
        let started = Instant::now();
        let result = updates::newest();
        log::ended("app", "check_updates", started, &result);
        result
    })
    .await
}

/// Writes down something the page did; `offset` is how far the user's clock is from UTC, in minutes.
#[tauri::command]
fn log_note(area: String, event: String, fields: serde_json::Map<String, serde_json::Value>, offset: i64) {
    log::set_offset(offset);
    let fields: Vec<_> = fields.iter().map(|(name, value)| (name.as_str(), value.clone().into())).collect();
    log::note(&area, &event, &fields);
}

/// The log as a text; `header` is what the page says of the app.
#[tauri::command]
fn log_text(header: Vec<String>) -> String {
    log::report(&header)
}

/// Asks where to save the log, then saves it there; false when no place was chosen.
#[tauri::command]
async fn log_save(window: WebviewWindow, header: Vec<String>, name: String) -> Result<bool, String> {
    blocking(move || {
        let Some(target) = dialogs::choose_place(&window, &files::safe_name(&name))? else {
            return Ok(false);
        };
        files::save(&target, |mut file| file.write_all(log::report(&header).as_bytes()).map_err(|e| e.to_string())).map(|()| true)
    })
    .await
}

#[tauri::command]
async fn log_clear() -> Result<(), String> {
    blocking(log::clear).await
}

/// Where the app keeps what on this device.
#[tauri::command]
async fn storage_places(app: AppHandle) -> Result<storage::Storage, String> {
    blocking(move || storage::places(&app)).await
}

/// Shows the folder of what the app keeps, on Windows.
#[tauri::command]
async fn storage_open(app: AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    return blocking(move || pages::open_folder(&storage::folder(&app)?)).await;
    #[cfg(not(windows))]
    {
        let _ = app;
        Err("only on Windows".into())
    }
}

fn key_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(storage::folder(app)?.join("assistant").join("lumo-key.bin"))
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
async fn read_opened_file(picked: State<'_, Picked>, file_id: usize, bytes: Channel<Response>) -> Result<(), String> {
    let file = picked.file(file_id)?;
    blocking(move || hand_over(file.read_shown()?, &bytes)).await
}

/// Asks where to save a copy of a file the user chose, then saves it there; false when no place was chosen.
#[tauri::command]
async fn save_opened_file(window: WebviewWindow, picked: State<'_, Picked>, file_id: usize, name: String) -> Result<bool, String> {
    let given = picked.file(file_id)?;
    blocking(move || {
        let Some(target) = dialogs::choose_place(&window, &files::safe_name(&name))? else {
            return Ok(false);
        };
        files::save(&target, |mut file| given.copy_to(&mut file)).map(|()| true)
    })
    .await
}

/// A shown file is closed: its copy goes, where the system gave one instead of the file itself.
#[tauri::command]
async fn close_opened_file(picked: State<'_, Picked>, file_id: usize) -> Result<(), String> {
    let path = picked.forget(file_id)?;
    #[cfg(target_os = "android")]
    if let Some(path) = path {
        return blocking(move || phone::drop_copy(&path)).await;
    }
    #[cfg(not(target_os = "android"))]
    let _ = path;
    Ok(())
}

/// The bytes of a file the user chose or dropped, for a question.
#[tauri::command]
async fn read_picked_file(picked: State<'_, Picked>, file_id: usize, bytes: Channel<Response>) -> Result<(), String> {
    let file = picked.file(file_id)?;
    blocking(move || hand_over(file.read_asked(MAX_ASKED_BYTES)?, &bytes)).await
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
    blocking(move || {
        let started = Instant::now();
        let result = lumo_key(service, &file).and_then(|key| assistant::models(service, &url, key.as_deref()));
        log::ended("assistant", "models", started, &result);
        result
    })
    .await
}

/// Asks a model; the lines of its answer go to the page as they arrive.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn assistant_ask(app: AppHandle, asking: State<'_, Asking>, id: u32, service: assistant::Service, url: String, model: String, messages: serde_json::Value, tools: serde_json::Value, on_line: Channel<String>) -> Result<(), String> {
    let file = key_file(&app)?;
    let stop = Arc::new(AtomicBool::new(false));
    asking.0.lock().map_err(|e| e.to_string())?.insert(id, stop.clone());
    let result = blocking(move || {
        let started = Instant::now();
        let key = lumo_key(service, &file)?;
        let result = assistant::ask(assistant::Question { service, url: &url, model: &model, messages, tools }, key.as_deref(), &stop, |line| {
            let _ = on_line.send(line);
        });
        log::ended("assistant", "ask", started, &result);
        result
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
    #[cfg(windows)]
    webview::no_error_reports();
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
            #[cfg(windows)]
            if tray::is_resting() {
                match event {
                    // (the page sleeps and could not answer)
                    WindowEvent::CloseRequested { .. } => window.app_handle().exit(0),
                    // (Notes was started again, which shows the window of this one)
                    WindowEvent::Focused(true) => tray::wake(window.app_handle(), false),
                    _ => {}
                }
            }
        })
        .setup(|app| {
            #[cfg(not(target_os = "android"))]
            files::clear_old_files();
            log::note("app", "start", &[("version", env!("CARGO_PKG_VERSION").into()), ("system", std::env::consts::OS.into())]);
            log::start(storage::log_file(app.handle())?);
            let config = app.config().app.windows.first().ok_or("no window")?.clone();
            let window = WebviewWindowBuilder::from_config(app.handle(), &config)?;
            #[cfg(windows)]
            let window = {
                let data = storage::folder(app.handle())?;
                let crashes = webview::forget_crashes(&data);
                if crashes > 0 {
                    log::note("app", "window_crashed", &[("times", crashes.into())]);
                }
                // (without a folder of its own Tauri makes an empty one in the old place)
                window.with_environment(webview::environment(&data)?).data_directory(data)
            };
            window
                .on_navigation(is_own_page)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .on_download(|_, _| false)
                .build()?;
            #[cfg(windows)]
            if reminders::listen(app.handle()).is_err() {
                log::note("reminders", "not_listening", &[]);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            move_window,
            pass_info,
            pass_login,
            pass_login_extra_password,
            pass_login_give_up,
            pass_logout,
            pass_vaults,
            pass_create_vault,
            pass_change_vault,
            pass_create_folder,
            pass_rename_folder,
            pass_move_folder,
            pass_delete_folder,
            pass_notes,
            pass_item,
            pass_create_note,
            pass_create_item,
            pass_update_note,
            pass_trash_note,
            pass_move_note,
            pass_change_field,
            pass_note_history,
            pass_import_notes,
            pass_detach,
            pass_shared,
            pass_link,
            pass_unlink,
            pass_invite,
            pass_uninvite,
            pass_expel,
            share_text,
            pass_pick_files,
            pass_attach_files,
            pick_folder,
            keep_pasted,
            export_open,
            export_note,
            export_file,
            pass_read_files,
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
            #[cfg(windows)]
            tray_hide,
            #[cfg(windows)]
            tray_sleep,
            reminders_set,
            reminders_allowed,
            take_reminder,
            open_page,
            open_link,
            newest_version,
            log_note,
            log_text,
            log_save,
            log_clear,
            storage_places,
            storage_open,
            lock_kind,
            lock_verify,
            lock_check_password,
            lock_set_password,
            lock_hide_preview,
            lock_show_page,
            take_errand,
            set_widget_place,
            content_widgets,
            show_widgets,
            pin_widget,
            show_keyboard,
            store_read,
            store_write,
            store_set_aside,
            store_clear,
            waiting_keep,
            waiting_attach,
            waiting_attach_files,
            waiting_read,
            waiting_keep_only,
            waiting_drop,
            waiting_settle,
            seen_keep_only,
            seen_drop
        ])
        .build(tauri::generate_context!())
        .expect("error while running Notes")
        .run(|_app, event| match event {
            tauri::RunEvent::Exit => {
                cli::end_sign_in();
                #[cfg(not(target_os = "android"))]
                {
                    clipboard::forget_secret();
                    files::drop_halves();
                }
                log::note("app", "end", &[]);
                log::save();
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
