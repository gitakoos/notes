//! Files of the user on this computer: what was chosen or pasted, a safe name to offer when one is saved, and the saving.

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

const MAX_NAME_CHARS: usize = 120;
const MAX_EXTENSION_CHARS: usize = 16;
/// The window shows files up to this size; bigger ones are only saved.
pub const MAX_SHOWN_BYTES: u64 = 100_000_000;

/// A folder with more than this in it is not one with notes.
const MAX_FOUND: usize = 20_000;
const MAX_FOUND_DEPTH: usize = 20;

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

/// Where a file is saved: a path, or on a phone the address Android gave.
#[cfg(target_os = "android")]
pub type Target = String;
#[cfg(not(target_os = "android"))]
pub type Target = PathBuf;

/// A file the user gave to the app. A pasted picture is only in memory.
#[derive(Clone)]
pub enum Given {
    File(PathBuf),
    Memory(Arc<Vec<u8>>),
}

impl Given {
    pub fn size(&self) -> Result<u64, String> {
        match self {
            Given::File(path) => Ok(fs::metadata(path).map_err(|e| format!("Cannot open file: {e}"))?.len()),
            Given::Memory(bytes) => Ok(bytes.len() as u64),
        }
    }

    pub fn copy_to(&self, out: &mut dyn Write) -> Result<(), String> {
        match self {
            Given::File(path) => {
                let mut file = fs::File::open(path).map_err(|e| format!("Cannot open file: {e}"))?;
                std::io::copy(&mut file, out).map(|_| ()).map_err(|e| e.to_string())
            }
            Given::Memory(bytes) => out.write_all(bytes).map_err(|e| e.to_string()),
        }
    }

    /// Hands over as many bytes as were said before. One that changed since ends the call: the next file must not begin in its place.
    pub fn copy_exactly(&self, size: u64, out: &mut dyn Write) -> Result<(), String> {
        let copied = match self {
            Given::File(path) => {
                let file = fs::File::open(path).map_err(|e| format!("Cannot open file: {e}"))?;
                std::io::copy(&mut file.take(size), out)
            }
            Given::Memory(bytes) => std::io::copy(&mut bytes.as_slice().take(size), out),
        };
        if copied.map_err(|e| e.to_string())? == size { Ok(()) } else { Err("the file has changed".into()) }
    }

    /// Writes the encrypted copy that waits until Proton has the file.
    pub fn seal(&self, to: &Path) -> Result<(), String> {
        match self {
            Given::File(path) => crate::store::seal_file(fs::File::open(path).map_err(|e| format!("Cannot open file: {e}"))?, to),
            Given::Memory(bytes) => crate::store::seal_file(bytes.as_slice(), to),
        }
    }

    fn read(&self, most: u64, refusal: &str) -> Result<Vec<u8>, String> {
        if self.size()? > most {
            return Err(refusal.into());
        }
        let mut bytes = Vec::new();
        self.copy_to(&mut bytes)?;
        Ok(bytes)
    }

    /// The bytes to show in the window.
    pub fn read_shown(&self) -> Result<Vec<u8>, String> {
        self.read(MAX_SHOWN_BYTES, "the file is too big to show")
    }

    /// The bytes for a question, up to the given size.
    pub fn read_asked(&self, most: u64) -> Result<Vec<u8>, String> {
        self.read(most, "the file is too big to ask about")
    }
}

/// The files that are being written now.
#[cfg(not(target_os = "android"))]
static HALF: std::sync::Mutex<Vec<PathBuf>> = std::sync::Mutex::new(Vec::new());

#[cfg(not(target_os = "android"))]
fn halves() -> std::sync::MutexGuard<'static, Vec<PathBuf>> {
    HALF.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Deletes the files the app was still writing when it was closed.
#[cfg(not(target_os = "android"))]
pub fn drop_halves() {
    for part in halves().drain(..) {
        let _ = fs::remove_file(part);
    }
}

/// A new file beside the wanted one. A file of the user that has such a name already stays as it is.
#[cfg(not(target_os = "android"))]
fn new_half(target: &Path) -> std::io::Result<(PathBuf, fs::File)> {
    let mut number = 0;
    loop {
        let mut name = target.file_name().ok_or(std::io::ErrorKind::InvalidInput)?.to_owned();
        name.push(if number == 0 { ".part".to_string() } else { format!(".{number}.part") });
        let part = target.with_file_name(name);
        match fs::File::create_new(&part) {
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && number < 99 => number += 1,
            file => return file.map(|file| (part, file)),
        }
    }
}

/// Writes a new file beside the wanted one and puts it in its place when it is whole, so a failed one leaves nothing and an older one stays.
#[cfg(not(target_os = "android"))]
pub fn save(target: &Target, write: impl FnOnce(fs::File) -> Result<(), String>) -> Result<(), String> {
    let failed = |e: std::io::Error| format!("the file could not be written: {e}");
    let (part, file) = new_half(target).map_err(failed)?;
    halves().push(part.clone());
    let done = write(file).and_then(|()| fs::rename(&part, target).map_err(failed));
    halves().retain(|half| *half != part);
    done.inspect_err(|_| {
        let _ = fs::remove_file(&part);
    })
}

/// Writes into the file Android made where the user chose, and deletes that when it fails.
#[cfg(target_os = "android")]
pub fn save(target: &Target, write: impl FnOnce(fs::File) -> Result<(), String>) -> Result<(), String> {
    crate::phone::open_place(target).and_then(write).inspect_err(|_| {
        let _ = crate::phone::drop_place(target);
    })
}

/// Marks a file like any download, so Windows warns before it runs a program.
pub fn mark_as_foreign(target: &Target) {
    #[cfg(windows)]
    {
        let mut mark = target.as_os_str().to_owned();
        mark.push(":Zone.Identifier");
        let _ = fs::write(mark, "[ZoneTransfer]\r\nZoneId=3\r\n");
    }
    #[cfg(not(windows))]
    let _ = target;
}

/// Counts what is written into it.
struct Counted(u64);

impl Write for Counted {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0 += bytes.len() as u64;
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// How long a file that waits is without its encryption. It is read to its end for that, so a damaged one shows here.
pub fn size_of_waiting(sealed: &Path) -> Result<u64, String> {
    let mut count = Counted(0);
    crate::store::open_file(sealed, &mut count)?;
    Ok(count.0)
}

/// The bytes of a file that waits to be attached, to show it in the window. Nothing of it gets readable on the disk.
pub fn read_waiting(sealed: &Path) -> Result<Vec<u8>, String> {
    if fs::metadata(sealed).map_err(|_| "the waiting file is gone")?.len() > MAX_SHOWN_BYTES {
        return Err("the file is too big to show".into());
    }
    let mut bytes = Vec::new();
    crate::store::open_file(sealed, &mut bytes)?;
    Ok(bytes)
}

/// A file in a folder the user chose.
pub struct Found {
    pub path: PathBuf,
    /// Its place in the folder, with `/` between the names.
    pub place: String,
    pub size: u64,
    /// Unix seconds; the time it was made is not known on every system.
    pub created: Option<u64>,
    pub modified: Option<u64>,
}

fn seconds(time: std::io::Result<SystemTime>) -> Option<u64> {
    time.ok()?.duration_since(SystemTime::UNIX_EPOCH).ok().map(|since| since.as_secs())
}

/// The files in a folder and in the folders in it, without the hidden ones. Links are not followed: they could lead out of it.
pub fn files_in(folder: &Path) -> Result<Vec<Found>, String> {
    let mut found = Vec::new();
    let mut folders = vec![(folder.to_path_buf(), String::new(), 0)];
    while let Some((folder, place, depth)) = folders.pop() {
        for entry in fs::read_dir(&folder).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name();
            let Some(name) = name.to_str().filter(|name| !name.starts_with('.')) else { continue };
            let about = entry.metadata().map_err(|e| e.to_string())?;
            let place = format!("{place}{name}");
            if about.is_dir() && depth < MAX_FOUND_DEPTH {
                folders.push((entry.path(), format!("{place}/"), depth + 1));
            } else if about.is_file() {
                found.push(Found { path: entry.path(), place, size: about.len(), created: seconds(about.created()), modified: seconds(about.modified()) });
            }
            if found.len() + folders.len() > MAX_FOUND {
                return Err("too many files".into());
            }
        }
    }
    found.sort_by(|a, b| a.place.cmp(&b.place));
    Ok(found)
}

/// Makes a new folder in a chosen one, under a name that is not there yet.
#[cfg(not(target_os = "android"))]
pub fn new_folder(parent: &Path, name: &str) -> Result<PathBuf, String> {
    let name = safe_name(name);
    let names = std::iter::once(name.clone()).chain((2..100).map(|n| format!("{name} {n}")));
    for name in names {
        match fs::create_dir(parent.join(&name)) {
            Ok(()) => return Ok(parent.join(name)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("the folder could not be made".into())
}

/// Where an exported file goes, with the folders on the way made. Every name must be a plain one, and nothing may be there yet.
#[cfg(not(target_os = "android"))]
pub fn export_place(folder: &Path, names: &[String]) -> Result<PathBuf, String> {
    if names.is_empty() || names.len() > MAX_FOUND_DEPTH + 1 || names.iter().any(|name| safe_name(name) != *name) {
        return Err("invalid path".into());
    }
    let place = names.iter().fold(folder.to_path_buf(), |place, name| place.join(name));
    fs::create_dir_all(place.parent().ok_or("invalid path")?).map_err(|e| e.to_string())?;
    if place.exists() { Err("the file is there already".into()) } else { Ok(place) }
}

/// Writes a new text file with the time its note was changed last.
#[cfg(not(target_os = "android"))]
pub fn write_note(place: &Path, text: &str, modified: Option<u64>) -> Result<(), String> {
    let mut file = fs::File::create_new(place).map_err(|e| e.to_string())?;
    file.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    if let Some(at) = modified {
        let _ = file.set_modified(SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(at));
    }
    Ok(())
}

/// Removes the folder for files on their way that the first builds had, with what a crash may have left in it.
#[cfg(not(target_os = "android"))]
pub fn clear_old_files() {
    let _ = fs::remove_dir_all(std::env::temp_dir().join("eu.akoos.notes-files"));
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

    fn folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("notes-files-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn a_folder_is_listed_without_its_hidden_parts() {
        let root = folder("list");
        fs::create_dir_all(root.join("Trips/2026")).unwrap();
        fs::create_dir_all(root.join(".obsidian")).unwrap();
        for file in ["b.md", "Trips/2026/a.md", ".obsidian/app.json"] {
            fs::write(root.join(file), b"abc").unwrap();
        }
        let found = files_in(&root).unwrap();
        assert_eq!(found.iter().map(|file| file.place.as_str()).collect::<Vec<_>>(), ["Trips/2026/a.md", "b.md"]);
        assert_eq!(found[0].size, 3);
        assert!(found[0].modified.is_some());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn an_exported_note_stays_in_its_folder_and_replaces_nothing() {
        let root = folder("export");
        let names = |names: &[&str]| names.iter().map(|name| (*name).to_string()).collect::<Vec<_>>();
        let place = export_place(&root, &names(&["Trips", "Rome.md"])).unwrap();
        write_note(&place, "text", Some(1_000_000_000)).unwrap();
        assert_eq!(seconds(fs::metadata(&place).unwrap().modified()), Some(1_000_000_000));
        assert!(export_place(&root, &names(&["Trips", "Rome.md"])).is_err());
        assert!(export_place(&root, &names(&["..", "Rome.md"])).is_err());
        assert!(export_place(&root, &names(&["a/b.md"])).is_err());
        assert!(export_place(&root, &[]).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_new_folder_never_takes_the_place_of_another() {
        let root = folder("new");
        assert_eq!(new_folder(&root, "Notes").unwrap(), root.join("Notes"));
        assert_eq!(new_folder(&root, "Notes").unwrap(), root.join("Notes 2"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    #[cfg(not(target_os = "android"))]
    fn a_saved_file_replaces_the_old_one_only_when_it_is_whole() {
        let target = folder("save").join("a.txt");
        fs::write(&target, b"older one").unwrap();
        assert!(save(&target, |_| Err("stopped".into())).is_err());
        assert_eq!(fs::read(&target).unwrap(), b"older one");
        save(&target, |mut file| file.write_all(b"new").map_err(|e| e.to_string())).unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"new");
        assert_eq!(fs::read_dir(target.parent().unwrap()).unwrap().count(), 1);
        fs::remove_dir_all(target.parent().unwrap()).unwrap();
    }

    #[test]
    #[cfg(not(target_os = "android"))]
    fn a_half_never_takes_the_place_of_a_file_of_the_user() {
        let target = folder("half").join("a.txt");
        let own = target.with_file_name("a.txt.part");
        fs::write(&own, b"own").unwrap();
        save(&target, |mut file| file.write_all(b"new").map_err(|e| e.to_string())).unwrap();
        assert_eq!(fs::read(&own).unwrap(), b"own");
        assert_eq!(fs::read(&target).unwrap(), b"new");
        assert_eq!(fs::read_dir(target.parent().unwrap()).unwrap().count(), 2);
        fs::remove_dir_all(target.parent().unwrap()).unwrap();
    }

    #[test]
    #[cfg(not(target_os = "android"))]
    fn a_file_saved_over_itself_stays_whole() {
        let file = folder("same").join("a.txt");
        fs::write(&file, b"whole").unwrap();
        save(&file, |mut out| Given::File(file.clone()).copy_to(&mut out)).unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"whole");
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_pasted_picture_waits_encrypted_and_its_size_is_known() {
        let sealed = folder("pasted").join("a.bin");
        Given::Memory(Arc::new(b"picture bytes".to_vec())).seal(&sealed).unwrap();
        assert!(!fs::read(&sealed).unwrap().windows(7).any(|part| part == b"picture"));
        assert_eq!(size_of_waiting(&sealed).unwrap(), 13);
        assert_eq!(read_waiting(&sealed).unwrap(), b"picture bytes");
        fs::remove_dir_all(sealed.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_file_too_big_for_a_question_is_refused() {
        let given = Given::Memory(Arc::new(vec![0; 11]));
        assert_eq!(given.read_asked(10), Err("the file is too big to ask about".into()));
        assert_eq!(given.read_asked(11).unwrap().len(), 11);
    }
}
