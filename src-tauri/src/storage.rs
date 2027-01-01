//! Where the app keeps what on this device, to show it in the settings.

use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::AppHandle;
#[cfg(not(windows))]
use tauri::Manager;

use crate::cli;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub enum What {
    Notes,
    Session,
    LumoKey,
    Log,
    #[cfg(windows)]
    Window,
}

/// Something in the folder of the app and how much it is.
#[derive(Serialize)]
pub struct Place {
    what: What,
    name: String,
    bytes: u64,
}

#[derive(Serialize)]
pub struct Storage {
    folder: String,
    places: Vec<Place>,
}

/// The folder of an installed Notes that has everything the app keeps. The uninstaller knows this name (`pages.nsh`).
#[cfg(windows)]
const OWN_FOLDER: &str = "notes-data";

#[cfg(windows)]
fn copy_all(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let (from, to) = (entry.as_ref().map(std::fs::DirEntry::path), to.join(entry.as_ref().map(std::fs::DirEntry::file_name).unwrap_or_default()));
        let from = from.map_err(|e| std::io::Error::new(e.kind(), "unreadable"))?;
        if from.is_dir() { copy_all(&from, &to)? } else { std::fs::copy(&from, &to).map(|_| ())? }
    }
    Ok(())
}

/// Moves a folder, to another drive too. A failed move leaves the old one as it was.
#[cfg(windows)]
fn move_all(from: &Path, to: &Path) -> std::io::Result<()> {
    match std::fs::rename(from, to) {
        Err(e) if e.kind() == std::io::ErrorKind::CrossesDevices => {
            let half = to.with_extension("new");
            let _ = std::fs::remove_dir_all(&half);
            copy_all(from, &half).and_then(|()| std::fs::rename(&half, to))?;
            let _ = std::fs::remove_dir_all(from);
            Ok(())
        }
        result => result,
    }
}

/// Where everything is kept: beside an installed program, together with what an earlier version kept in the user's local
/// folder. A program that was only copied somewhere, or one that cannot write beside itself, goes on in that.
#[cfg(windows)]
fn settle(program: &Path, local: PathBuf) -> PathBuf {
    let own = program.join(OWN_FOLDER);
    if own.is_dir() {
        let _ = std::fs::remove_dir(&local); // (only an empty one goes)
        return own;
    }
    if !program.join("uninstall.exe").exists() {
        return local;
    }
    let is_there = if local.is_dir() { move_all(&local, &own) } else { std::fs::create_dir(&own) };
    if is_there.is_ok() { own } else { local }
}

#[cfg(windows)]
pub fn own_folder() -> Result<&'static Path, String> {
    static FOLDER: std::sync::OnceLock<Option<PathBuf>> = std::sync::OnceLock::new();
    let find = || {
        let local = Path::new(&std::env::var_os("LOCALAPPDATA")?).join("eu.akoos.notes");
        Some(settle(std::env::current_exe().ok()?.parent()?, local))
    };
    FOLDER.get_or_init(find).as_deref().ok_or_else(|| "no local folder".into())
}

/// The folder with everything the app keeps on this device.
pub fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    #[cfg(windows)]
    {
        let _ = app;
        own_folder().map(Path::to_path_buf)
    }
    #[cfg(not(windows))]
    app.path().app_local_data_dir().map_err(|e| e.to_string())
}

pub fn log_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(folder(app)?.join("log.bin"))
}

fn size(path: &Path) -> u64 {
    let Ok(about) = std::fs::symlink_metadata(path) else { return 0 };
    if !about.is_dir() {
        return about.len();
    }
    std::fs::read_dir(path).map_or(0, |inner| inner.flatten().map(|entry| size(&entry.path())).sum())
}

/// The folder and what is in it, the things of the user first.
pub fn places(app: &AppHandle) -> Result<Storage, String> {
    let folder = folder(app)?;
    let mut all = vec![(What::Notes, folder.join("kept"))];
    all.extend(cli::session_folder().map(|path| (What::Session, path)));
    all.extend([(What::LumoKey, folder.join("assistant")), (What::Log, log_file(app)?)]);
    #[cfg(windows)]
    all.push((What::Window, crate::webview::folder(&folder)));
    let named = |path: &Path| path.strip_prefix(&folder).unwrap_or(path).components().next().map(|name| name.as_os_str().to_string_lossy().into_owned()).unwrap_or_default();
    let places = all.into_iter().filter(|(_, path)| path.exists()).map(|(what, path)| Place { what, bytes: size(&path), name: named(&path) }).collect();
    Ok(Storage { folder: folder.display().to_string(), places })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    fn folders(name: &str) -> (PathBuf, PathBuf, PathBuf) {
        let root = std::env::temp_dir().join(format!("notes-settle-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let (program, local) = (root.join("Notes"), root.join("local"));
        std::fs::create_dir_all(&program).unwrap();
        std::fs::create_dir_all(local.join("kept")).unwrap();
        std::fs::write(local.join("kept").join("a.bin"), b"x").unwrap();
        (root, program, local)
    }

    #[cfg(windows)]
    #[test]
    fn what_an_earlier_version_kept_goes_beside_the_installed_program() {
        let (root, program, local) = folders("moved");
        std::fs::write(program.join("uninstall.exe"), b"").unwrap();
        let own = settle(&program, local.clone());
        assert_eq!(own, program.join("notes-data"));
        assert!(own.join("kept").join("a.bin").exists() && !local.exists());
        assert_eq!(settle(&program, local), own);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn a_program_that_was_not_installed_makes_no_folder_beside_itself() {
        let (root, program, local) = folders("copied");
        assert_eq!(settle(&program, local.clone()), local);
        assert!(!program.join("notes-data").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn a_folder_is_copied_whole() {
        let (root, program, local) = folders("copy");
        copy_all(&local, &program.join("there")).unwrap();
        assert_eq!(size(&program.join("there")), 1);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_folder_is_as_big_as_all_in_it() {
        let folder = std::env::temp_dir().join(format!("notes-size-{}", std::process::id()));
        std::fs::create_dir_all(folder.join("inner")).unwrap();
        std::fs::write(folder.join("a"), [0; 10]).unwrap();
        std::fs::write(folder.join("inner").join("b"), [0; 5]).unwrap();
        assert_eq!(size(&folder), 15);
        assert_eq!(size(&folder.join("none")), 0);
        std::fs::remove_dir_all(folder).unwrap();
    }
}
