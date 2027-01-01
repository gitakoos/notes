//! What the app keeps on this device (unsaved notes, the last reading), encrypted: on Windows with the key of the account
//! (DPAPI), on Android with a key the phone's key store seals, on Linux with one from the desktop's keyring. Another account
//! or device cannot read it.

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use sha2::{Digest, Sha256};

/// A file that waits to be attached is encrypted in parts of this size, so a big one never stands in memory whole.
const PART_BYTES: u64 = 4 * 1024 * 1024;
const DAMAGED: &str = "the kept file is damaged";

#[cfg(windows)]
mod sealing {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};

    fn blob(data: &[u8]) -> Result<CRYPT_INTEGER_BLOB, String> {
        Ok(CRYPT_INTEGER_BLOB { cbData: u32::try_from(data.len()).map_err(|_| "too much data")?, pbData: data.as_ptr().cast_mut() })
    }

    /// Copies the bytes Windows returned, then wipes and frees its buffer.
    fn take(out: CRYPT_INTEGER_BLOB) -> Vec<u8> {
        // SAFETY: after a successful call `out` holds a LocalAlloc buffer of `cbData` bytes that is ours to free.
        unsafe {
            let bytes = std::slice::from_raw_parts_mut(out.pbData, out.cbData as usize);
            let copy = bytes.to_vec();
            bytes.fill(0);
            LocalFree(out.pbData.cast());
            copy
        }
    }

    pub fn seal(data: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(data)?;
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: null_mut() };
        // SAFETY: `input` points at `data`, which outlives the call and is only read.
        let ok = unsafe { CryptProtectData(&input, null(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out) };
        if ok == 0 { Err("the data could not be encrypted".into()) } else { Ok(take(out)) }
    }

    pub fn open(data: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(data)?;
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: null_mut() };
        // SAFETY: as in `seal`.
        let ok = unsafe { CryptUnprotectData(&input, null_mut(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out) };
        if ok == 0 { Err("the kept data could not be read".into()) } else { Ok(take(out)) }
    }
}

#[cfg(any(target_os = "android", target_os = "linux"))]
mod sealing {
    use aes_gcm::aead::{Aead, Generate, Key, Nonce};
    use aes_gcm::{Aes256Gcm, KeyInit};

    const NONCE_BYTES: usize = 12;

    #[cfg(target_os = "android")]
    fn key() -> Result<Vec<u8>, String> {
        let hex = &crate::phone::keys()?.store;
        (0..hex.len()).step_by(2).map(|at| u8::from_str_radix(&hex[at..at + 2], 16)).collect::<Result<_, _>>().map_err(|e| e.to_string())
    }

    #[cfg(all(target_os = "linux", not(test)))]
    fn key() -> Result<Vec<u8>, String> {
        Ok(crate::linux::keys()?.store.to_vec())
    }

    #[cfg(all(target_os = "linux", test))]
    fn key() -> Result<Vec<u8>, String> {
        Ok(vec![7; 32])
    }

    fn cipher() -> Result<Aes256Gcm, String> {
        Ok(Aes256Gcm::new(&Key::<Aes256Gcm>::try_from(key()?.as_slice()).map_err(|_| "the key is damaged")?))
    }

    pub fn seal(data: &[u8]) -> Result<Vec<u8>, String> {
        let nonce = Nonce::<Aes256Gcm>::generate();
        let sealed = cipher()?.encrypt(&nonce, data).map_err(|_| "the data could not be encrypted")?;
        Ok([nonce.as_slice(), &sealed].concat())
    }

    pub fn open(data: &[u8]) -> Result<Vec<u8>, String> {
        let unreadable = "the kept data could not be read";
        let (nonce, sealed) = data.split_at_checked(NONCE_BYTES).ok_or(unreadable)?;
        let nonce = Nonce::<Aes256Gcm>::try_from(nonce).map_err(|_| unreadable)?;
        cipher()?.decrypt(&nonce, sealed).map_err(|_| unreadable.into())
    }
}

#[cfg(not(any(windows, target_os = "android", target_os = "linux")))]
mod sealing {
    pub fn seal(_data: &[u8]) -> Result<Vec<u8>, String> {
        Err("no encrypted storage on this system".into())
    }

    pub fn open(_data: &[u8]) -> Result<Vec<u8>, String> {
        Err("no encrypted storage on this system".into())
    }
}

/// The name of an account's file. It is a hash, so the folder does not tell whose notes these are.
pub fn name(account: &str) -> String {
    let hash: String = Sha256::digest(account).iter().map(|byte| format!("{byte:02x}")).collect();
    format!("{hash}.bin")
}

/// Writes the text next to the file first, so a crash leaves the old or the new one, never a half.
pub fn write(file: &Path, text: &str) -> Result<(), String> {
    let sealed = sealing::seal(text.as_bytes())?;
    if let Some(folder) = file.parent() {
        fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    }
    let fresh = file.with_extension("new");
    let mut out = fs::File::create(&fresh).map_err(|e| e.to_string())?;
    out.write_all(&sealed).and_then(|()| out.sync_all()).map_err(|e| e.to_string())?;
    drop(out);
    fs::rename(&fresh, file).map_err(|e| e.to_string())
}

/// Writes everything anew. The changes beside it belong to the earlier writing and go, with the hidden values that waited in them.
pub fn write_whole(file: &Path, text: &str) -> Result<(), String> {
    write(file, text)?;
    let old = changes(file);
    if old.exists() { fs::remove_file(old).map_err(|e| e.to_string()) } else { Ok(()) }
}

/// The text kept in a file, or `None` without one.
pub fn read(file: &Path) -> Result<Option<String>, String> {
    if !file.exists() {
        return Ok(None);
    }
    let sealed = fs::read(file).map_err(|e| format!("the kept file did not open: {e}"))?;
    let bytes = sealing::open(&sealed)?;
    String::from_utf8(bytes).map(Some).map_err(|e| e.to_string())
}

/// The file beside an account's one with what changed since that was written.
pub fn changes(file: &Path) -> PathBuf {
    file.with_extension("changes")
}

/// The folder beside an account's file with the files that wait to be attached.
pub fn files_folder(file: &Path) -> PathBuf {
    file.with_extension("files")
}

fn next_part(from: &mut impl Read) -> Result<Vec<u8>, String> {
    let mut part = Vec::new();
    from.take(PART_BYTES).read_to_end(&mut part).map_err(|e| e.to_string())?;
    Ok(part)
}

/// Writes an encrypted copy of a file. Every part has its number and whether it is the last one in it, so parts cannot be mixed up or left out.
pub fn seal_file(mut from: impl Read, to: &Path) -> Result<(), String> {
    if let Some(folder) = to.parent() {
        fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    }
    let fresh = to.with_extension("new");
    let mut write = || -> Result<(), String> {
        let mut out = fs::File::create(&fresh).map_err(|e| e.to_string())?;
        let mut part = next_part(&mut from)?;
        for number in 0u64.. {
            let next = next_part(&mut from)?;
            let head = [number.to_le_bytes().as_slice(), &[u8::from(next.is_empty())]].concat();
            let sealed = sealing::seal(&[head.as_slice(), &part].concat())?;
            let length = u32::try_from(sealed.len()).map_err(|e| e.to_string())?;
            out.write_all(&length.to_le_bytes()).and_then(|()| out.write_all(&sealed)).map_err(|e| e.to_string())?;
            if next.is_empty() {
                break;
            }
            part = next;
        }
        out.sync_all().map_err(|e| e.to_string())
    };
    write().and_then(|()| fs::rename(&fresh, to).map_err(|e| e.to_string())).inspect_err(|_| {
        let _ = fs::remove_file(&fresh);
    })
}

/// Keeps files that were read from Proton up to this much; the ones not looked at for the longest time go first.
pub const MAX_SEEN_BYTES: u64 = 500_000_000;

/// The folder beside an account's file with the files that were read from Proton to be shown.
pub fn seen_folder(file: &Path) -> PathBuf {
    file.with_extension("seen")
}

/// The bytes of a file that was read before, or `None`. One that is damaged goes, so that it is read again.
pub fn read_seen(sealed: &Path) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    if open_file(sealed, &mut bytes).is_err() {
        let _ = fs::remove_file(sealed);
        return None;
    }
    let _ = fs::File::options().append(true).open(sealed).and_then(|file| file.set_modified(std::time::SystemTime::now()));
    Some(bytes)
}

/// Deletes the files that were not looked at for the longest time until the rest is not more than `most`.
pub fn trim_seen(folder: &Path, most: u64) -> Result<(), String> {
    let entries = fs::read_dir(folder).map_err(|e| e.to_string())?.flatten();
    let mut files: Vec<_> = entries.filter_map(|entry| entry.metadata().ok().and_then(|about| Some((about.modified().ok()?, about.len(), entry.path())))).collect();
    files.sort();
    let mut all: u64 = files.iter().map(|(_, size, _)| size).sum();
    for (_, size, path) in files {
        if all <= most {
            break;
        }
        fs::remove_file(path).map_err(|e| e.to_string())?;
        all -= size;
    }
    Ok(())
}

/// Writes out what `seal_file` encrypted.
pub fn open_file(from: &Path, out: &mut (impl Write + ?Sized)) -> Result<(), String> {
    let mut from = fs::File::open(from).map_err(|_| "the waiting file is gone")?;
    for number in 0u64.. {
        let mut length = [0; 4];
        from.read_exact(&mut length).map_err(|_| DAMAGED)?;
        let length = u64::from(u32::from_le_bytes(length));
        if length > PART_BYTES * 2 {
            return Err(DAMAGED.into());
        }
        let mut sealed = Vec::new();
        (&mut from).take(length).read_to_end(&mut sealed).map_err(|e| e.to_string())?;
        let part = sealing::open(&sealed)?;
        let (head, data) = part.split_at_checked(9).ok_or(DAMAGED)?;
        if head[..8] != number.to_le_bytes() {
            return Err(DAMAGED.into());
        }
        out.write_all(data).map_err(|e| e.to_string())?;
        if head[8] == 1 {
            break;
        }
    }
    Ok(())
}

/// Deletes the files in a folder that are not among these.
pub fn keep_only(folder: &Path, wanted: &[PathBuf]) -> Result<(), String> {
    if !folder.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(folder).map_err(|e| e.to_string())? {
        let path = entry.map_err(|e| e.to_string())?.path();
        if !wanted.contains(&path) {
            fs::remove_file(path).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn aside(file: &Path, n: usize) -> [PathBuf; 3] {
    ["", "-changes", "-files"].map(|part| file.with_extension(format!("unreadable-{n}{part}")))
}

/// Renames a file that cannot be used, its changes and its waiting files, so that nothing overwrites them or earlier ones set aside.
pub fn set_aside(file: &Path) -> Result<(), String> {
    let Some(places) = (1..).map(|n| aside(file, n)).find(|places| !places.iter().any(|path| path.exists())) else {
        return Ok(());
    };
    for (from, to) in [file.to_path_buf(), changes(file), files_folder(file)].into_iter().zip(places).filter(|(from, _)| from.exists()) {
        fs::rename(from, to).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// How many times a store was cleared. Held while a seen file is written, so that none can come after a sign-out.
static CLEARS: Mutex<u64> = Mutex::new(0);

pub fn clears() -> u64 {
    *CLEARS.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Keeps a file that was read from Proton, unless the user signed out since `clears` was asked for.
pub fn keep_seen(bytes: &[u8], to: &Path, clears: u64) -> Result<(), String> {
    let now = CLEARS.lock().unwrap_or_else(PoisonError::into_inner);
    if *now == clears { seal_file(bytes, to) } else { Ok(()) }
}

/// Deletes a file, its changes, its waiting and its seen files, the ones that were set aside, and one that a crash left half written.
pub fn clear(file: &Path) -> Result<(), String> {
    let mut clears = CLEARS.lock().unwrap_or_else(PoisonError::into_inner);
    *clears += 1;
    let set_aside = (1..).map(|n| aside(file, n)).take_while(|places| places.iter().any(|path| path.exists())).flatten();
    let all = [file.to_path_buf(), changes(file), files_folder(file), seen_folder(file), file.with_extension("new")].into_iter().chain(set_aside);
    for path in all.filter(|path| path.exists()) {
        if path.is_dir() { fs::remove_dir_all(path) } else { fs::remove_file(path) }.map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(all(test, not(target_os = "android")))]
mod tests {
    use super::*;

    fn file(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("notes-test-{}-{name}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        folder.join("store.bin")
    }

    #[test]
    fn gives_back_what_was_written() {
        let file = file("round");
        write(&file, "régi").unwrap();
        write(&file, "árvíz\nkettő").unwrap();
        assert_eq!(read(&file).unwrap().as_deref(), Some("árvíz\nkettő"));
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }

    #[test]
    fn changes_of_an_earlier_writing_do_not_stay() {
        let file = file("anew");
        write_whole(&file, "one").unwrap();
        write(&changes(&file), "secret").unwrap();
        write_whole(&file, "two").unwrap();
        assert_eq!(read(&changes(&file)).unwrap(), None);
        assert_eq!(read(&file).unwrap().as_deref(), Some("two"));
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }

    #[test]
    fn the_text_is_not_readable_in_the_file() {
        let file = file("sealed");
        write(&file, "nagyon titkos szöveg").unwrap();
        let bytes = fs::read(&file).unwrap();
        assert!(!bytes.windows(6).any(|part| part == b"titkos"));
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }

    #[test]
    fn nothing_is_kept_without_a_file() {
        let file = file("none");
        assert_eq!(read(&file).unwrap(), None);
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_damaged_file_is_an_error_and_stays() {
        let file = file("damaged");
        fs::write(&file, b"garbage").unwrap();
        assert!(read(&file).is_err());
        assert!(file.exists());
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }

    #[test]
    fn the_name_of_a_file_does_not_have_the_account() {
        assert_eq!(name("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad.bin");
    }

    #[test]
    fn clearing_takes_the_files_set_aside_too() {
        let file = file("clear");
        for _ in 0..2 {
            fs::write(&file, b"old").unwrap();
            fs::write(changes(&file), b"old").unwrap();
            fs::create_dir_all(files_folder(&file)).unwrap();
            fs::write(files_folder(&file).join("a.bin"), b"old").unwrap();
            set_aside(&file).unwrap();
        }
        write(&file, "new").unwrap();
        write(&changes(&file), "newer").unwrap();
        fs::write(file.with_extension("new"), b"half").unwrap();
        clear(&file).unwrap();
        assert_eq!(fs::read_dir(file.parent().unwrap()).unwrap().count(), 0);
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }

    /// A file with these bytes, encrypted: its folder, and where the encrypted one is.
    fn sealed(name: &str, bytes: &[u8]) -> (PathBuf, PathBuf) {
        let sealed = file(name).with_file_name("sealed.bin");
        seal_file(bytes, &sealed).unwrap();
        (sealed.parent().unwrap().to_path_buf(), sealed)
    }

    #[test]
    fn a_waiting_file_longer_than_a_part_comes_back_whole() {
        let bytes: Vec<u8> = (0..PART_BYTES + 5).map(|at| (at % 251) as u8).collect();
        let (folder, sealed) = sealed("parts", &bytes);
        let mut out = Vec::new();
        open_file(&sealed, &mut out).unwrap();
        assert!(out == bytes);
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_waiting_file_as_long_as_a_part_comes_back_whole() {
        let bytes = vec![7; PART_BYTES as usize];
        let (folder, sealed) = sealed("one-part", &bytes);
        let mut out = Vec::new();
        open_file(&sealed, &mut out).unwrap();
        assert!(out == bytes);
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_waiting_file_is_not_readable_and_leaves_no_half() {
        let (folder, sealed) = sealed("unreadable", b"very secret words");
        assert!(!fs::read(&sealed).unwrap().windows(6).any(|part| part == b"secret"));
        assert!(!sealed.with_extension("new").exists());
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_waiting_file_without_its_last_part_is_an_error() {
        let (folder, sealed) = sealed("cut", &vec![7; PART_BYTES as usize + 5]);
        let bytes = fs::read(&sealed).unwrap();
        let first = 4 + u32::from_le_bytes(bytes[..4].try_into().unwrap()) as usize;
        fs::write(&sealed, &bytes[..first]).unwrap();
        assert_eq!(open_file(&sealed, &mut Vec::new()), Err(DAMAGED.into()));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn only_the_wanted_waiting_files_stay() {
        let folder = files_folder(&file("wanted"));
        fs::create_dir_all(&folder).unwrap();
        for name in ["a.bin", "b.bin", "c.new"] {
            fs::write(folder.join(name), b"x").unwrap();
        }
        keep_only(&folder, &[folder.join("b.bin")]).unwrap();
        assert_eq!(fs::read_dir(&folder).unwrap().map(|entry| entry.unwrap().file_name()).collect::<Vec<_>>(), ["b.bin"]);
        fs::remove_dir_all(folder.parent().unwrap()).unwrap();
    }

    #[test]
    fn the_files_looked_at_last_stay_when_there_are_too_many() {
        let folder = seen_folder(&file("seen"));
        let sealed = |name: &str| folder.join(name);
        for (name, minutes) in [("old.bin", 3), ("older.bin", 5), ("new.bin", 0)] {
            seal_file([7u8; 10].as_slice(), &sealed(name)).unwrap();
            let at = std::time::SystemTime::now() - std::time::Duration::from_secs(minutes * 60);
            fs::File::options().append(true).open(sealed(name)).unwrap().set_modified(at).unwrap();
        }
        let one = fs::metadata(sealed("new.bin")).unwrap().len();
        assert_eq!(read_seen(&sealed("older.bin")).as_deref(), Some([7u8; 10].as_slice()));
        trim_seen(&folder, one * 2).unwrap();
        assert!(sealed("older.bin").exists() && sealed("new.bin").exists() && !sealed("old.bin").exists());
        fs::remove_dir_all(folder.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_file_that_comes_after_the_sign_out_is_not_kept() {
        let file = file("seen-late");
        let before = clears();
        clear(&file).unwrap();
        let sealed = seen_folder(&file).join("a.bin");
        keep_seen(&[1; 10], &sealed, before).unwrap();
        assert!(!sealed.exists());
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_damaged_seen_file_goes() {
        let sealed = seen_folder(&file("seen-damaged")).join("a.bin");
        assert_eq!(read_seen(&sealed), None);
        fs::create_dir_all(sealed.parent().unwrap()).unwrap();
        fs::write(&sealed, b"garbage").unwrap();
        assert_eq!(read_seen(&sealed), None);
        assert!(!sealed.exists());
        fs::remove_dir_all(sealed.parent().unwrap().parent().unwrap()).unwrap();
    }

    #[test]
    fn changes_go_aside_with_their_file() {
        let file = file("together");
        fs::write(&file, b"all").unwrap();
        fs::write(changes(&file), b"some").unwrap();
        set_aside(&file).unwrap();
        assert!(!changes(&file).exists());
        assert_eq!(fs::read(file.with_extension("unreadable-1-changes")).unwrap(), b"some");
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }

    #[test]
    fn files_set_aside_do_not_replace_each_other() {
        let file = file("aside");
        fs::write(&file, b"one").unwrap();
        set_aside(&file).unwrap();
        fs::write(&file, b"two").unwrap();
        set_aside(&file).unwrap();
        assert!(!file.exists());
        assert_eq!(fs::read(file.with_extension("unreadable-1")).unwrap(), b"one");
        assert_eq!(fs::read(file.with_extension("unreadable-2")).unwrap(), b"two");
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
    }
}
