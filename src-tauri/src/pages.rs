//! The web pages the app can open in the browser: a few of its own, which the page of the app just names, and Proton's sign-in.

use serde::Deserialize;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WebPage {
    Author,
    Site,
    Source,
    Releases,
}

impl WebPage {
    pub fn address(self) -> &'static str {
        match self {
            WebPage::Author => "https://akoos.eu",
            WebPage::Site => "https://www.notesforproton.eu",
            WebPage::Source => "https://github.com/gitakoos/notes",
            WebPage::Releases => "https://github.com/gitakoos/notes/releases/latest",
        }
    }
}

/// Shows a folder of the app in Windows' file manager.
#[cfg(windows)]
pub fn open_folder(folder: &std::path::Path) -> Result<(), String> {
    show(folder.to_str().ok_or("invalid path")?)
}

pub fn open(page: WebPage) -> Result<(), String> {
    show(page.address())
}

/// Opens the sign-in page `pass-cli` gave.
#[cfg(not(target_os = "android"))]
pub fn open_sign_in(address: &str) -> Result<(), String> {
    show(address)
}

#[cfg(windows)]
fn show(address: &str) -> Result<(), String> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    /// Windows answers with a number above this when it worked.
    const LAST_ERROR: isize = 32;
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (verb, address) = (wide("open"), wide(address));
    // SAFETY: both texts end with a zero and outlive the call.
    let answer = unsafe { ShellExecuteW(null_mut(), verb.as_ptr(), address.as_ptr(), null(), null(), SW_SHOWNORMAL) };
    if answer as isize > LAST_ERROR { Ok(()) } else { Err("no browser".into()) }
}

#[cfg(target_os = "android")]
fn show(address: &str) -> Result<(), String> {
    crate::phone::open_page(address)
}

#[cfg(target_os = "linux")]
fn show(address: &str) -> Result<(), String> {
    gio::AppInfo::launch_default_for_uri(address, gio::AppLaunchContext::NONE).map_err(|_| "no browser".into())
}

#[cfg(not(any(windows, target_os = "android", target_os = "linux")))]
fn show(_address: &str) -> Result<(), String> {
    Err("no browser".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_is_known_by_its_name_only() {
        assert_eq!(serde_json::from_str::<WebPage>("\"source\"").unwrap().address(), "https://github.com/gitakoos/notes");
        assert_eq!(serde_json::from_str::<WebPage>("\"author\"").unwrap().address(), "https://akoos.eu");
        assert!(serde_json::from_str::<WebPage>("\"https://example.com\"").is_err());
    }
}
