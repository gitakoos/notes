//! The web pages the app can open in the browser: a few of its own, which the page of the app just names, Proton's sign-in, and the links in the notes.

use serde::Deserialize;
use tauri::Url;

/// A longer address is no link somebody wrote.
const MAX_ADDRESS: usize = 8192;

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

/// The address of a web page as the system gets it: nothing but `http` and `https`, so a link can start no program and open no file.
fn web_address(text: &str) -> Option<Url> {
    let address = Url::parse(text).ok().filter(|_| text.len() <= MAX_ADDRESS)?;
    (matches!(address.scheme(), "http" | "https") && address.has_host()).then_some(address)
}

/// Opens the page a link in a note goes to.
pub fn open_link(address: &str) -> Result<(), String> {
    show(web_address(address).ok_or("not a web page")?.as_str())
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

    #[test]
    fn a_link_opens_web_pages_only() {
        assert_eq!(web_address("https://example.com/a b?c=\"d\"").unwrap().as_str(), "https://example.com/a%20b?c=%22d%22");
        assert_eq!(web_address("HTTP://Example.com").unwrap().as_str(), "http://example.com/");
        for other in ["file:///C:/Windows/notepad.exe", "javascript:alert(1)", "ms-settings:", "mailto:a@example.com", "C:\\Windows", "\\\\server\\share", "example.com", "https://", ""] {
            assert!(web_address(other).is_none(), "{other}");
        }
    }

    #[test]
    fn a_link_that_is_too_long_is_not_opened() {
        assert!(web_address(&format!("https://example.com/{}", "a".repeat(MAX_ADDRESS))).is_none());
    }
}
