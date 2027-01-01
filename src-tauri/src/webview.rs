//! The engine of the window on Windows, Microsoft's WebView2, set so that it sends nothing by itself. When it crashes it
//! would send a picture of its memory to Microsoft, with the open note in it.

use std::path::{Path, PathBuf};
use std::sync::mpsc;

use webview2_com::Microsoft::Web::WebView2::Win32::{CreateCoreWebView2EnvironmentWithOptions, ICoreWebView2Environment, ICoreWebView2EnvironmentOptions};
use webview2_com::{CoreWebView2EnvironmentOptions, CreateCoreWebView2EnvironmentCompletedHandler};
use windows::core::{Error, HSTRING, PCWSTR};
use windows::Win32::Foundation::{E_POINTER, E_UNEXPECTED};
use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
use windows_sys::Win32::System::Diagnostics::Debug::{SetErrorMode, SEM_FAILCRITICALERRORS, SEM_NOGPFAULTERRORBOX};

/// The first ones are what Tauri sets; the page needs no network, so the engine gets no updates of its parts or trials of features either.
const SWITCHES: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-background-networking --disable-component-update --disable-domain-reliability";

/// Keeps Windows from making an error report of the app, and of `pass-cli`, which takes this over.
pub fn no_error_reports() {
    // SAFETY: only sets a flag of this process.
    unsafe { SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX) };
}

/// Where the engine keeps its files, under the folder of the app.
pub fn folder(data: &Path) -> PathBuf {
    data.join("EBWebView")
}

/// Deletes what the engine wrote about its crashes, and says how many there were.
pub fn forget_crashes(data: &Path) -> usize {
    let Ok(files) = std::fs::read_dir(folder(data).join("Crashpad").join("reports")) else { return 0 };
    files.flatten().filter(|file| std::fs::remove_file(file.path()).is_ok() && file.path().extension().is_some_and(|ending| ending == "dmp")).count()
}

/// The engine for the window. The language is left to the system.
pub fn environment(data: &Path) -> Result<ICoreWebView2Environment, String> {
    let (tell, told) = mpsc::channel();
    let options = CoreWebView2EnvironmentOptions::default();
    // SAFETY: the texts outlive the call, and the answer comes on this thread while `wait_with_pump` runs.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        options.set_additional_browser_arguments(SWITCHES.into());
        options.set_is_custom_crash_reporting_enabled(true);
        let done = CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(move |code, environment| {
            let answer = code.and_then(|()| environment.ok_or_else(|| Error::from(E_POINTER)));
            tell.send(answer).map_err(|_| Error::from(E_UNEXPECTED))
        }));
        CreateCoreWebView2EnvironmentWithOptions(PCWSTR::null(), &HSTRING::from(data), &ICoreWebView2EnvironmentOptions::from(options), &done).map_err(|e| e.to_string())?;
    }
    webview2_com::wait_with_pump(told).map_err(|e| format!("{e:?}"))?.map_err(|e| e.to_string())
}
