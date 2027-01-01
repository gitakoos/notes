//! Moves the window with the mouse that holds it. On Windows by itself: the way of the window library counts a click that
//! moved nothing as a move that never ends, and starts no other after it.

use tauri::WebviewWindow;
use windows_sys::Win32::Foundation::POINT;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture;
use windows_sys::Win32::UI::WindowsAndMessaging::{GetCursorPos, PostMessageW, HTCAPTION, WM_NCLBUTTONDOWN};

/// A place on the screen as a window message has it: 16 bits for each side, also left of or over the first screen.
fn packed(x: i32, y: i32) -> isize {
    (u32::from(x as u16) | (u32::from(y as u16) << 16)) as isize
}

pub fn start(window: &WebviewWindow) -> Result<(), String> {
    let handle = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    window
        .run_on_main_thread(move || {
            let mut at = POINT { x: 0, y: 0 };
            // SAFETY: called on the thread of the window; `at` outlives the call, and a window that is gone only makes the post fail.
            unsafe {
                GetCursorPos(&mut at);
                ReleaseCapture();
                PostMessageW(handle as _, WM_NCLBUTTONDOWN, HTCAPTION as usize, packed(at.x, at.y));
            }
        })
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::packed;

    #[test]
    fn packs_a_place_on_the_first_screen() {
        assert_eq!(packed(100, 2), 0x0002_0064);
    }

    #[test]
    fn packs_a_place_on_a_screen_at_the_left() {
        assert_eq!(packed(-1, 5), 0x0005_FFFF);
    }
}
