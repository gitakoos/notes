//! Notes beside the clock of Windows: its window is hidden, and once all is saved the engine of the window sleeps, so that
//! it uses no processor and little memory.

use crate::log;
use serde::Deserialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};
use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Controller, ICoreWebView2_3};
use webview2_com::TrySuspendCompletedHandler;
use windows::core::Interface;

const ICON: &str = "notes";
const OPEN: &str = "open";
const NEW_NOTE: &str = "new-note";
const QUIT: &str = "quit";

/// The window is hidden and the icon is there.
static RESTING: AtomicBool = AtomicBool::new(false);

pub fn is_resting() -> bool {
    RESTING.load(Ordering::Relaxed)
}

/// The words of the menu, in the language of the app.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Labels {
    open: String,
    new_note: String,
    quit: String,
}

fn menu(app: &AppHandle, labels: &Labels) -> tauri::Result<Menu<Wry>> {
    let item = |id: &str, words: &str| MenuItem::with_id(app, id, words, true, None::<&str>);
    Menu::with_items(app, &[&item(OPEN, &labels.open)?, &item(NEW_NOTE, &labels.new_note)?, &item(QUIT, &labels.quit)?])
}

fn show_icon(app: &AppHandle, labels: &Labels) -> tauri::Result<()> {
    let menu = menu(app, labels)?;
    if let Some(icon) = app.tray_by_id(ICON) {
        icon.set_menu(Some(menu))?;
        return icon.set_visible(true);
    }
    let mut icon = TrayIconBuilder::with_id(ICON).tooltip("Notes").menu(&menu).show_menu_on_left_click(false);
    if let Some(image) = app.default_window_icon() {
        icon = icon.icon(image.clone());
    }
    icon.on_menu_event(|app, event| match event.id().as_ref() {
        // (what was not saved yet is in the encrypted copy, as after closing the window)
        QUIT => app.exit(0),
        other => wake(app, other == NEW_NOTE),
    })
    .on_tray_icon_event(|icon, event| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
            wake(icon.app_handle(), false);
        }
    })
    .build(app)?;
    Ok(())
}

/// Hides the window. Without the icon there would be no way back, so that comes first.
pub fn hide(app: &AppHandle, labels: &Labels) -> Result<(), String> {
    show_icon(app, labels).map_err(|e| e.to_string())?;
    RESTING.store(true, Ordering::Relaxed);
    app.get_webview_window("main").map_or(Ok(()), |window| window.hide()).map_err(|e| e.to_string())
}

fn suspend(controller: &ICoreWebView2Controller) -> windows::core::Result<()> {
    let told = TrySuspendCompletedHandler::create(Box::new(|code, is_asleep| {
        log::note("tray", "asleep", &[("ok", log::Value::Flag(code.is_ok() && is_asleep))]);
        Ok(())
    }));
    // SAFETY: runs on the thread of the window, which the controller belongs to.
    unsafe {
        controller.SetIsVisible(false)?;
        controller.CoreWebView2()?.cast::<ICoreWebView2_3>()?.TrySuspend(&told)
    }
}

/// Puts the engine of the hidden window to sleep: its page stands still until the window is back.
pub fn sleep(app: &AppHandle) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else { return Ok(()) };
    window
        .with_webview(|view| {
            if is_resting() && suspend(&view.controller()).is_err() {
                log::note("tray", "not_asleep", &[]);
            }
        })
        .map_err(|e| e.to_string())
}

/// Brings the window back, and tells the page, which then starts a note if that was asked for.
pub fn wake(app: &AppHandle, wants_note: bool) {
    if !RESTING.swap(false, Ordering::Relaxed) {
        return;
    }
    let Some(window) = app.get_webview_window("main") else { return };
    // (a page that is seen again wakes up by itself)
    // SAFETY: runs on the thread of the window, which the controller belongs to.
    let _ = window.with_webview(|view| drop(unsafe { view.controller().SetIsVisible(true) }));
    let _ = window.show().and_then(|()| window.unminimize()).and_then(|()| window.set_focus());
    if let Some(icon) = app.tray_by_id(ICON) {
        let _ = icon.set_visible(false);
    }
    let _ = app.emit("tray-opened", wants_note);
}
