//! Attached files on this computer: a safe name to offer when one is saved, and a short-lived place for what Proton sends.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

const MAX_NAME_CHARS: usize = 120;
const MAX_EXTENSION_CHARS: usize = 16;
/// The window shows files up to this size; bigger ones are only saved.
const MAX_SHOWN_BYTES: u64 = 100_000_000;

static FETCHED: AtomicUsize = AtomicUsize::new(0);

/// The name cut to a length Windows takes, with its extension.
fn shortened(name: &str) -> String {
    let extension = Path::new(name).extension().and_then(|e| e.to_str()).filter(|e| e.chars().count() <= MAX_EXTENSION_CHARS).map(|e| format!(".{e}")).unwrap_or_default();
    let stem = name.strip_suffix(&extension).unwrap_or(name);
    stem.chars().take(MAX_NAME_CHARS - extension.chars().count()).chain(extension.chars()).collect()
}

/// The marks that turn the direction of a text: with one of them "exe.pdf" can be the look of a program.
fn turns_text(c: char) -> bool {
    matches!(c, '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
}

/// A file name with nothing in it that means something to Windows, and that shows its real ending.
pub fn safe_name(name: &str) -> String {
    let clean: String = name.chars().filter(|c| !turns_text(*c)).map(|c| if c.is_control() || r#"\/:*?"<>|"#.contains(c) { '_' } else { c }).collect();
    let clean = shortened(&clean);
    let clean = clean.trim_matches(|c: char| c == '.' || c.is_whitespace()).to_string();
    let stem = clean.split('.').next().unwrap_or("").to_ascii_uppercase();
    let device = ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str()) || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")));
    if clean.is_empty() || device { format!("file_{clean}") } else { clean }
}

#[cfg(not(target_os = "android"))]
fn cache_folder() -> Result<PathBuf, String> {
    Ok(std::env::temp_dir())
}

#[cfg(target_os = "android")]
fn cache_folder() -> Result<PathBuf, String> {
    Ok(crate::phone::places()?.cache.clone())
}

fn fetching_folder() -> Result<PathBuf, String> {
    Ok(cache_folder()?.join("eu.akoos.notes-files"))
}

/// A file on its way from Proton, in a folder of its own that goes away with this.
pub struct Fetched {
    folder: PathBuf,
}

impl Fetched {
    pub fn new() -> Result<Self, String> {
        let folder = fetching_folder()?.join(format!("{}-{}", std::process::id(), FETCHED.fetch_add(1, Ordering::Relaxed)));
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        Ok(Self { folder })
    }

    pub fn path(&self) -> PathBuf {
        self.folder.join("file")
    }

    pub fn read(&self) -> Result<Vec<u8>, String> {
        read_shown(&self.path())
    }

    #[cfg(target_os = "android")]
    pub fn save_as(&self, place: &str) -> Result<(), String> {
        copy_to(&self.path(), place)
    }

    /// Puts the whole file where the user wants it, marked like any download, so Windows warns before it runs a program.
    #[cfg(not(target_os = "android"))]
    pub fn save_as(&self, target: &Path) -> Result<(), String> {
        copy_to(&self.path(), target)?;
        #[cfg(windows)]
        {
            let mut mark = target.as_os_str().to_owned();
            mark.push(":Zone.Identifier");
            let _ = fs::write(mark, "[ZoneTransfer]\r\nZoneId=3\r\n");
        }
        Ok(())
    }
}

impl Drop for Fetched {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

/// Puts a copy of a file where the user wants it.
#[cfg(target_os = "android")]
pub fn copy_to(from: &Path, place: &str) -> Result<(), String> {
    crate::phone::save_file(from, place).map_err(|e| format!("the file could not be written: {e}"))
}

/// Puts a copy of a file where the user wants it; a file over itself is left as it is, copying would empty it.
#[cfg(not(target_os = "android"))]
pub fn copy_to(from: &Path, target: &Path) -> Result<(), String> {
    if fs::canonicalize(from).is_ok_and(|from| fs::canonicalize(target).is_ok_and(|target| from == target)) {
        return Ok(());
    }
    fs::copy(from, target).map(|_| ()).map_err(|e| format!("the file could not be written: {e}"))
}

/// The bytes of a file to show in the window.
pub fn read_shown(path: &Path) -> Result<Vec<u8>, String> {
    if fs::metadata(path).map_err(|e| e.to_string())?.len() > MAX_SHOWN_BYTES {
        return Err("the file is too big to show".into());
    }
    fs::read(path).map_err(|e| e.to_string())
}

/// The bytes of a file on this computer the user gave to the app, up to the given size.
pub fn read_given(path: &Path, limit: u64) -> Result<Vec<u8>, String> {
    if fs::metadata(path).map_err(|e| e.to_string())?.len() > limit {
        return Err("the file is too big to ask about".into());
    }
    fs::read(path).map_err(|e| e.to_string())
}

/// Removes what an earlier run may have left when it was stopped in the middle.
pub fn clear_fetched() {
    if let Ok(folder) = fetching_folder() {
        let _ = fs::remove_dir_all(folder);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_cannot_leave_its_folder() {
        assert_eq!(safe_name(r"..\..\a/b.pdf"), "_.._a_b.pdf");
        assert_eq!(safe_name(".."), "file_");
    }

    #[test]
    fn a_name_cannot_hide_its_ending() {
        assert_eq!(safe_name("bill\u{202e}fdp.exe"), "billfdp.exe");
    }

    #[test]
    fn a_device_name_becomes_a_plain_one() {
        assert_eq!(safe_name("nul.txt"), "file_nul.txt");
        assert_eq!(safe_name("COM1"), "file_COM1");
    }

    #[test]
    fn an_ordinary_name_stays() {
        assert_eq!(safe_name("Számla 2026. március.pdf"), "Számla 2026. március.pdf");
    }

    #[test]
    fn a_long_name_keeps_its_extension() {
        assert_eq!(safe_name(&format!("{}.pdf", "a".repeat(300))), format!("{}.pdf", "a".repeat(116)));
    }

    #[test]
    fn a_fetched_file_leaves_nothing_behind() {
        let fetched = Fetched::new().unwrap();
        let path = fetched.path();
        fs::write(&path, b"abc").unwrap();
        assert_eq!(fetched.read().unwrap(), b"abc");
        drop(fetched);
        assert!(!path.parent().unwrap().exists());
    }

    #[test]
    #[cfg(not(target_os = "android"))]
    fn a_saved_file_is_whole_and_replaces_the_old_one() {
        let fetched = Fetched::new().unwrap();
        fs::write(fetched.path(), b"new").unwrap();
        let target = std::env::temp_dir().join(format!("notes-save-{}.txt", std::process::id()));
        fs::write(&target, b"older one").unwrap();
        fetched.save_as(&target).unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"new");
        fs::remove_file(&target).unwrap();
    }

    #[test]
    #[cfg(not(target_os = "android"))]
    fn a_file_saved_over_itself_stays_whole() {
        let file = std::env::temp_dir().join(format!("notes-same-{}.txt", std::process::id()));
        fs::write(&file, b"whole").unwrap();
        copy_to(&file, &file).unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"whole");
        fs::remove_file(&file).unwrap();
    }
}
