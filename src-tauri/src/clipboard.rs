//! The clipboard, through the system itself: reading it from the page would make the web view ask for a permission, and only
//! here can a secret be kept out of the clipboard history (Win+V) and taken off again.

use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

/// A copied secret stays on the clipboard this long.
const SECRET_STAYS: Duration = Duration::from_secs(60);

/// The clipboard's sequence number after a secret was put on it; 0 without one.
static SECRET: AtomicU32 = AtomicU32::new(0);

#[cfg(windows)]
mod system {
    use std::ptr::null_mut;
    use std::thread;
    use std::time::Duration;
    use windows_sys::Win32::Foundation::{GlobalFree, HANDLE, HWND};
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, GetClipboardData, GetClipboardSequenceNumber, OpenClipboard, RegisterClipboardFormatW, SetClipboardData};
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE};

    const UNICODE_TEXT: u32 = 13;
    /// Another program can have it open for a moment.
    const TRIES: u32 = 10;
    const TRY_AGAIN: Duration = Duration::from_millis(20);

    /// The clipboard while it is open here; it closes with this.
    struct Open;

    impl Open {
        fn new(window: isize) -> Result<Self, String> {
            for _ in 0..TRIES {
                // SAFETY: a plain call; a handle of a window that is gone only makes it fail.
                if unsafe { OpenClipboard(window as HWND) } != 0 {
                    return Ok(Self);
                }
                thread::sleep(TRY_AGAIN);
            }
            Err("the clipboard is busy".into())
        }
    }

    impl Drop for Open {
        fn drop(&mut self) {
            // SAFETY: it was opened by this thread in `new`.
            unsafe { CloseClipboard() };
        }
    }

    pub fn sequence() -> u32 {
        // SAFETY: a plain call without arguments.
        unsafe { GetClipboardSequenceNumber() }
    }

    pub fn read() -> Result<String, String> {
        let _open = Open::new(0)?;
        // SAFETY: the clipboard is open; the handle stays Windows' own and is only read while it is locked, within its size.
        unsafe {
            let data = GetClipboardData(UNICODE_TEXT);
            if data.is_null() {
                return Ok(String::new());
            }
            let start = GlobalLock(data).cast::<u16>();
            if start.is_null() {
                return Err("the clipboard could not be read".into());
            }
            let units = std::slice::from_raw_parts(start, GlobalSize(data) / 2);
            let text = String::from_utf16_lossy(units.split(|unit| *unit == 0).next().unwrap_or_default());
            GlobalUnlock(data);
            Ok(text)
        }
    }

    fn put(format: u32, units: &[u16]) -> Result<(), String> {
        let failed = || Err("the clipboard could not be written".to_string());
        // SAFETY: the block is as big as what is copied into it; Windows owns it after a successful call, otherwise it is freed here.
        unsafe {
            let block = GlobalAlloc(GMEM_MOVEABLE, size_of_val(units));
            if block.is_null() {
                return failed();
            }
            let start = GlobalLock(block).cast::<u16>();
            if start.is_null() {
                GlobalFree(block);
                return failed();
            }
            std::ptr::copy_nonoverlapping(units.as_ptr(), start, units.len());
            GlobalUnlock(block);
            if SetClipboardData(format, block as HANDLE).is_null() {
                GlobalFree(block);
                return failed();
            }
        }
        Ok(())
    }

    /// Puts a text on the clipboard that the clipboard history and the cloud clipboard leave out.
    pub fn write_secret(window: isize, text: &str) -> Result<u32, String> {
        let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
        {
            let _open = Open::new(window)?;
            // SAFETY: the clipboard is open, and the format's name ends with a zero.
            let private = unsafe {
                EmptyClipboard();
                RegisterClipboardFormatW(wide("ExcludeClipboardContentFromMonitorProcessing").as_ptr())
            };
            put(private, &[0])?;
            put(UNICODE_TEXT, &wide(text))?;
        }
        Ok(sequence())
    }

    pub fn clear() {
        if let Ok(_open) = Open::new(null_mut::<()>() as isize) {
            // SAFETY: the clipboard is open.
            unsafe { EmptyClipboard() };
        }
    }
}

#[cfg(target_os = "android")]
mod system {
    use crate::phone;
    use std::sync::atomic::{AtomicU32, Ordering};

    static COPIES: AtomicU32 = AtomicU32::new(0);

    pub fn sequence() -> u32 {
        COPIES.load(Ordering::SeqCst)
    }

    pub fn read() -> Result<String, String> {
        phone::read_clipboard()
    }

    pub fn write_secret(_window: isize, text: &str) -> Result<u32, String> {
        phone::copy_secret(text)?;
        Ok(COPIES.fetch_add(1, Ordering::SeqCst) + 1)
    }

    /// The phone looks whether it is still the secret.
    pub fn clear() {
        let _ = phone::forget_secret();
    }
}

#[cfg(target_os = "linux")]
mod system {
    use gtk::gdk::{Atom, SELECTION_CLIPBOARD};
    use gtk::{Clipboard, TargetEntry, TargetFlags};
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::mpsc;
    use std::time::Duration;

    /// Another program gives its text when it is asked, and may be slow.
    const ANSWER_LIMIT: Duration = Duration::from_secs(5);
    /// KDE's clipboard history leaves out what has this kind with this word in it.
    const PRIVATE: &str = "x-kde-passwordManagerHint";
    const PRIVATE_WORD: &[u8] = b"secret";
    const AS_TEXT: u32 = 0;
    const AS_HINT: u32 = 1;

    /// Grows whenever a secret put on the clipboard here is no longer on it.
    static LEFT: AtomicU32 = AtomicU32::new(1);

    /// Lives as long as the clipboard has the secret.
    struct OnClipboard;

    impl Drop for OnClipboard {
        fn drop(&mut self) {
            LEFT.fetch_add(1, Ordering::SeqCst);
        }
    }

    /// GTK's clipboard belongs to the thread of the window.
    fn with_clipboard(work: impl FnOnce(Clipboard) + Send + 'static) {
        glib::MainContext::default().invoke(move || work(Clipboard::get(&SELECTION_CLIPBOARD)));
    }

    pub fn sequence() -> u32 {
        LEFT.load(Ordering::SeqCst)
    }

    pub fn read() -> Result<String, String> {
        let (give, take) = mpsc::channel();
        with_clipboard(move |clipboard| {
            clipboard.request_text(move |_, text| {
                let _ = give.send(text.map(str::to_string).unwrap_or_default());
            });
        });
        take.recv_timeout(ANSWER_LIMIT).map_err(|_| "the clipboard could not be read".into())
    }

    pub fn write_secret(_window: isize, text: &str) -> Result<u32, String> {
        let (give, take) = mpsc::channel();
        let text = text.to_string();
        with_clipboard(move |clipboard| {
            let kinds = [("UTF8_STRING", AS_TEXT), ("text/plain;charset=utf-8", AS_TEXT), ("text/plain", AS_TEXT), (PRIVATE, AS_HINT)];
            let kinds = kinds.map(|(kind, number)| TargetEntry::new(kind, TargetFlags::empty(), number));
            let held = OnClipboard;
            let is_put = clipboard.set_with_data(&kinds, move |_, data, number| {
                let _ = &held;
                if number == AS_HINT {
                    data.set(&Atom::intern(PRIVATE), 8, PRIVATE_WORD);
                } else {
                    data.set_text(&text);
                }
            });
            let _ = give.send(is_put.then(sequence));
        });
        take.recv_timeout(ANSWER_LIMIT).ok().flatten().ok_or_else(|| "the clipboard could not be written".into())
    }

    pub fn clear() {
        with_clipboard(|clipboard| clipboard.clear());
    }
}

#[cfg(not(any(windows, target_os = "android", target_os = "linux")))]
mod system {
    pub fn sequence() -> u32 {
        0
    }

    pub fn read() -> Result<String, String> {
        Err("no clipboard on this system".into())
    }

    pub fn write_secret(_window: isize, _text: &str) -> Result<u32, String> {
        Err("no clipboard on this system".into())
    }

    pub fn clear() {}
}

pub use system::read;

/// Copies a secret and takes it off the clipboard after a while, unless something else was copied since.
pub fn copy_secret(window: isize, text: &str) -> Result<(), String> {
    let number = system::write_secret(window, text)?;
    SECRET.store(number, Ordering::SeqCst);
    std::thread::spawn(move || {
        std::thread::sleep(SECRET_STAYS);
        if SECRET.load(Ordering::SeqCst) == number {
            forget_secret();
        }
    });
    Ok(())
}

/// Takes the copied secret off the clipboard now, if it is still there.
pub fn forget_secret() {
    let number = SECRET.swap(0, Ordering::SeqCst);
    if number != 0 && number == system::sequence() {
        system::clear();
    }
}
