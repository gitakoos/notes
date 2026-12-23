//! Only one PassNotes runs at a time: two would write over each other's encrypted copy.

use std::ptr::null;
use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
use windows_sys::Win32::System::Threading::CreateMutexW;
use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowW, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE};

const LOCK: &str = "app.passnotes.desktop.single";
const WINDOW_TITLE: &str = "PassNotes";

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

/// Whether this is the only one running. The lock is held until the process ends.
pub fn is_first() -> bool {
    // SAFETY: the name ends with a zero and outlives the call; the handle is left open on purpose.
    unsafe {
        let lock = CreateMutexW(null(), 0, wide(LOCK).as_ptr());
        lock.is_null() || GetLastError() != ERROR_ALREADY_EXISTS
    }
}

/// Brings the window of the one already running to the front.
pub fn show_running() {
    // SAFETY: the title ends with a zero; a window that is gone only makes the calls fail.
    unsafe {
        let window = FindWindowW(null(), wide(WINDOW_TITLE).as_ptr());
        if window.is_null() {
            return;
        }
        if IsIconic(window) != 0 {
            ShowWindow(window, SW_RESTORE);
        }
        SetForegroundWindow(window);
    }
}
