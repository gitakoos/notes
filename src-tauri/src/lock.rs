//! Who may open the app while its lock is on: the owner of the Windows account (Windows Hello) or of the phone (its screen
//! lock). Linux has no such question for every desktop, so there it is a password of the app.

use serde::Serialize;

/// How the owner is asked here; each system has only some of these.
#[allow(dead_code)]
#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Hello,
    Device,
    Password,
    /// Neither Windows Hello nor a screen lock is set up.
    None,
}

#[allow(dead_code)]
#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Answer {
    Verified,
    Refused,
    /// What was asked before is not set up any more, so there is nothing to check against.
    Unavailable,
}

#[cfg(windows)]
mod system {
    use super::{Answer, Kind};
    use windows::core::{factory, HSTRING};
    use windows::Security::Credentials::UI::{UserConsentVerificationResult as Verdict, UserConsentVerifier, UserConsentVerifierAvailability};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_DISALLOW_PEEK, DWMWA_FORCE_ICONIC_REPRESENTATION};
    use windows::Win32::System::WinRT::IUserConsentVerifierInterop;
    use windows_future::IAsyncOperation;

    fn is_set_up(state: UserConsentVerifierAvailability) -> bool {
        use UserConsentVerifierAvailability as State;
        !matches!(state, State::DeviceNotPresent | State::NotConfiguredForUser | State::DisabledByPolicy)
    }

    /// It is busy while another question is open: that is no reason to do without one.
    fn state() -> windows::core::Result<UserConsentVerifierAvailability> {
        UserConsentVerifier::CheckAvailabilityAsync()?.join()
    }

    pub fn kind() -> Kind {
        if state().is_ok_and(is_set_up) { Kind::Hello } else { Kind::None }
    }

    /// The question of Windows stands over the window that asks.
    pub fn verify(window: isize, reason: &str) -> Result<Answer, String> {
        let ask = || -> windows::core::Result<Verdict> {
            let verifier = factory::<UserConsentVerifier, IUserConsentVerifierInterop>()?;
            // SAFETY: a window that is gone only makes the call fail.
            let answer: IAsyncOperation<Verdict> = unsafe { verifier.RequestVerificationForWindowAsync(HWND(window as _), &HSTRING::from(reason))? };
            answer.join()
        };
        if !is_set_up(state().map_err(|e| e.to_string())?) {
            return Ok(Answer::Unavailable);
        }
        Ok(match ask().map_err(|e| e.to_string())? {
            Verdict::Verified => Answer::Verified,
            Verdict::DeviceNotPresent | Verdict::NotConfiguredForUser | Verdict::DisabledByPolicy => Answer::Unavailable,
            _ => Answer::Refused,
        })
    }

    /// The taskbar shows the icon of the app in place of a picture of the window: Windows keeps the last one it saw.
    pub fn hide_preview(window: isize, on: bool) {
        let value = i32::from(on);
        for attribute in [DWMWA_FORCE_ICONIC_REPRESENTATION, DWMWA_DISALLOW_PEEK] {
            // SAFETY: `value` outlives the call, and its size is given.
            let _ = unsafe { DwmSetWindowAttribute(HWND(window as _), attribute, (&raw const value).cast(), size_of::<i32>() as u32) };
        }
    }

    #[cfg(test)]
    mod tests {
        use super::{is_set_up, UserConsentVerifierAvailability as State};

        #[test]
        fn a_busy_windows_hello_is_still_set_up() {
            assert!(is_set_up(State::DeviceBusy));
            assert!(is_set_up(State::Available));
        }

        #[test]
        fn a_removed_windows_hello_is_not_set_up() {
            assert!(!is_set_up(State::NotConfiguredForUser));
            assert!(!is_set_up(State::DeviceNotPresent));
            assert!(!is_set_up(State::DisabledByPolicy));
        }
    }
}

#[cfg(target_os = "android")]
mod system {
    use super::{Answer, Kind};
    use crate::phone;

    pub fn kind() -> Kind {
        if phone::has_screen_lock().unwrap_or(false) { Kind::Device } else { Kind::None }
    }

    pub fn verify(_window: isize, reason: &str) -> Result<Answer, String> {
        if !phone::has_screen_lock()? {
            return Ok(Answer::Unavailable);
        }
        Ok(if phone::ask_owner(reason)? { Answer::Verified } else { Answer::Refused })
    }

    pub fn hide_preview(_window: isize, on: bool) {
        let _ = phone::hide_preview(on);
    }
}

#[cfg(not(any(windows, target_os = "android")))]
mod system {
    use super::{Answer, Kind};

    pub fn kind() -> Kind {
        Kind::Password
    }

    pub fn verify(_window: isize, _reason: &str) -> Result<Answer, String> {
        Ok(Answer::Refused)
    }

    pub fn hide_preview(_window: isize, _on: bool) {}
}

pub use system::{hide_preview, kind, verify};

/// The password of the app, where the system has no question of its own. Only what it derives to is kept, in a sealed file.
#[cfg(target_os = "linux")]
pub mod password {
    use crate::store;
    use ring::pbkdf2;
    use ring::rand::{SecureRandom, SystemRandom};
    use std::num::NonZeroU32;
    use std::path::Path;

    const MIN_CHARS: usize = 8;
    const SALT_BYTES: usize = 16;
    const KEY_BYTES: usize = 32;
    const ROUNDS: NonZeroU32 = NonZeroU32::new(600_000).unwrap();

    pub fn keep(file: &Path, password: &str) -> Result<(), String> {
        if password.chars().count() < MIN_CHARS {
            return Err("the password is too short".into());
        }
        let mut kept = [0; SALT_BYTES + KEY_BYTES];
        let (salt, key) = kept.split_at_mut(SALT_BYTES);
        SystemRandom::new().fill(salt).map_err(|_| "no random numbers")?;
        pbkdf2::derive(pbkdf2::PBKDF2_HMAC_SHA256, ROUNDS, salt, password.as_bytes(), key);
        store::write(file, &kept.iter().map(|byte| format!("{byte:02x}")).collect::<String>())
    }

    /// `None` when no password is kept.
    pub fn is_right(file: &Path, password: &str) -> Result<Option<bool>, String> {
        let Some(hex) = store::read(file)? else {
            return Ok(None);
        };
        let kept: Vec<u8> = (0..hex.len() / 2).filter_map(|at| u8::from_str_radix(hex.get(at * 2..at * 2 + 2)?, 16).ok()).collect();
        let (salt, key) = kept.split_at_checked(SALT_BYTES).ok_or("the kept password is damaged")?;
        Ok(Some(pbkdf2::verify(pbkdf2::PBKDF2_HMAC_SHA256, ROUNDS, salt, password.as_bytes(), key).is_ok()))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn file(name: &str) -> std::path::PathBuf {
            std::env::temp_dir().join(format!("notes-lock-{}-{name}", std::process::id())).join("lock.bin")
        }

        #[test]
        fn only_the_kept_password_opens() {
            let file = file("opens");
            keep(&file, "correct horse").unwrap();
            assert_eq!(is_right(&file, "correct horse").unwrap(), Some(true));
            assert_eq!(is_right(&file, "correct horsf").unwrap(), Some(false));
            assert_eq!(is_right(&file, "").unwrap(), Some(false));
        }

        #[test]
        fn a_short_password_is_refused() {
            assert!(keep(&file("short"), "1234567").is_err());
        }

        #[test]
        fn without_a_kept_password_there_is_no_answer() {
            assert_eq!(is_right(&file("none"), "anything").unwrap(), None);
        }
    }
}
