//! The web pages the app can open in the browser: only these, the page of the app just names one.

use serde::Deserialize;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WebPage {
    Author,
    Source,
}

impl WebPage {
    pub fn address(self) -> &'static str {
        match self {
            WebPage::Author => "https://akoos.eu",
            WebPage::Source => "https://github.com/gitakoos/notes",
        }
    }
}

#[cfg(windows)]
pub fn open(page: WebPage) -> Result<(), String> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    /// Windows answers with a number above this when it worked.
    const LAST_ERROR: isize = 32;
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (verb, address) = (wide("open"), wide(page.address()));
    // SAFETY: both texts end with a zero and outlive the call.
    let answer = unsafe { ShellExecuteW(null_mut(), verb.as_ptr(), address.as_ptr(), null(), null(), SW_SHOWNORMAL) };
    if answer as isize > LAST_ERROR { Ok(()) } else { Err("no browser".into()) }
}

#[cfg(target_os = "android")]
pub fn open(page: WebPage) -> Result<(), String> {
    crate::phone::open_page(page.address())
}

#[cfg(not(any(windows, target_os = "android")))]
pub fn open(page: WebPage) -> Result<(), String> {
    Err(format!("no browser for {}", page.address()))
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
