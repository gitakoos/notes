//! What the app keeps on this device (unsaved notes, the last reading), encrypted: on Windows with the key of the account
//! (DPAPI), on Android with a key the phone's key store seals, on Linux with one from the desktop's keyring. Another account
//! or device cannot read it.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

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

fn aside(file: &Path, n: usize) -> [PathBuf; 2] {
    [file.with_extension(format!("unreadable-{n}")), file.with_extension(format!("unreadable-{n}-changes"))]
}

/// Renames a file that cannot be used, and its changes, so that nothing overwrites them or earlier ones set aside.
pub fn set_aside(file: &Path) -> Result<(), String> {
    let Some(places) = (1..).map(|n| aside(file, n)).find(|places| !places.iter().any(|path| path.exists())) else {
        return Ok(());
    };
    for (from, to) in [file.to_path_buf(), changes(file)].into_iter().zip(places).filter(|(from, _)| from.exists()) {
        fs::rename(from, to).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Deletes a file, its changes, the ones that were set aside, and one that a crash left half written.
pub fn clear(file: &Path) -> Result<(), String> {
    let set_aside = (1..).map(|n| aside(file, n)).take_while(|places| places.iter().any(|path| path.exists())).flatten();
    let all = [file.to_path_buf(), changes(file), file.with_extension("new")].into_iter().chain(set_aside);
    for path in all.filter(|path| path.exists()) {
        fs::remove_file(path).map_err(|e| e.to_string())?;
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
            set_aside(&file).unwrap();
        }
        write(&file, "new").unwrap();
        write(&changes(&file), "newer").unwrap();
        fs::write(file.with_extension("new"), b"half").unwrap();
        clear(&file).unwrap();
        assert_eq!(fs::read_dir(file.parent().unwrap()).unwrap().count(), 0);
        fs::remove_dir_all(file.parent().unwrap()).unwrap();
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
