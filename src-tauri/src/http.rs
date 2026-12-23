//! One request over Windows' own HTTP client: its certificates, no redirects, no cookies, no sign-in of its own.

use crate::assistant::Address;
use std::ffi::c_void;
use std::ptr::{null, null_mut};
use windows_sys::Win32::Foundation::GetLastError;
use windows_sys::Win32::Networking::WinHttp::*;

const AGENT: &str = "PassNotes";
const CONNECT_MS: i32 = 15_000;
/// A model on this computer can take minutes to load before it says anything.
static ANSWER_MS: i32 = 300_000;
const PIECE: usize = 16 * 1024;

struct Handle(*mut c_void);

impl Handle {
    fn new(raw: *mut c_void) -> Result<Self, String> {
        if raw.is_null() { Err(unreachable()) } else { Ok(Self(raw)) }
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        // SAFETY: the handle is open and nothing uses it after this.
        unsafe { WinHttpCloseHandle(self.0) };
    }
}

fn unreachable() -> String {
    // SAFETY: a plain call without arguments.
    format!("assistant unreachable ({})", unsafe { GetLastError() })
}

fn check(ok: i32) -> Result<(), String> {
    if ok == 0 { Err(unreachable()) } else { Ok(()) }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

/// Sends a GET, or a POST when there is a body, and hands over the answer as it arrives until `on_data` says false. Gives back the status.
/// `key` must be free of line breaks.
pub fn send(to: &Address, path: &str, key: Option<&str>, body: Option<&[u8]>, mut on_data: impl FnMut(u32, &[u8]) -> bool) -> Result<u32, String> {
    let access = if to.is_secure { WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY } else { WINHTTP_ACCESS_TYPE_NO_PROXY };
    let mut headers = String::from("Accept: application/json, text/event-stream\r\n");
    if body.is_some() {
        headers.push_str("Content-Type: application/json\r\n");
    }
    if let Some(key) = key {
        headers.push_str(&format!("Authorization: Bearer {key}\r\n"));
    }
    let headers = wide(&headers);
    let content = body.unwrap_or_default();
    let length = u32::try_from(content.len()).map_err(|_| "assistant question too long")?;
    let off = WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_AUTHENTICATION;
    // SAFETY: every text ends with a zero and, like the body and the buffers, outlives the call it is given to; the handles close in reverse order.
    unsafe {
        let session = Handle::new(WinHttpOpen(wide(AGENT).as_ptr(), access, null(), null(), 0))?;
        check(WinHttpSetTimeouts(session.0, CONNECT_MS, CONNECT_MS, ANSWER_MS, ANSWER_MS))?;
        let connection = Handle::new(WinHttpConnect(session.0, wide(&to.host).as_ptr(), to.port, 0))?;
        let verb = wide(if body.is_some() { "POST" } else { "GET" });
        let object = wide(&format!("{}{path}", to.base));
        let secure = if to.is_secure { WINHTTP_FLAG_SECURE } else { 0 };
        let request = Handle::new(WinHttpOpenRequest(connection.0, verb.as_ptr(), object.as_ptr(), null(), null(), null(), secure))?;
        check(WinHttpSetOption(request.0, WINHTTP_OPTION_DISABLE_FEATURE, (&raw const off).cast(), size_of::<u32>() as u32))?;
        // (the whole wait for the first byte has a limit of its own, 90 seconds unless it is set)
        check(WinHttpSetOption(request.0, WINHTTP_OPTION_RECEIVE_RESPONSE_TIMEOUT, (&raw const ANSWER_MS).cast(), size_of::<i32>() as u32))?;
        check(WinHttpSendRequest(request.0, headers.as_ptr(), u32::MAX, content.as_ptr().cast(), length, length, 0))?;
        check(WinHttpReceiveResponse(request.0, null_mut()))?;
        let mut status = 0u32;
        let mut size = size_of::<u32>() as u32;
        check(WinHttpQueryHeaders(request.0, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, null(), (&raw mut status).cast(), &mut size, null_mut()))?;
        let mut piece = vec![0u8; PIECE];
        loop {
            // (without asking first, a read would wait until the whole piece is full)
            let mut waiting = 0u32;
            check(WinHttpQueryDataAvailable(request.0, &mut waiting))?;
            if waiting == 0 {
                return Ok(status);
            }
            let mut read = 0u32;
            check(WinHttpReadData(request.0, piece.as_mut_ptr().cast(), waiting.min(PIECE as u32), &mut read))?;
            if read == 0 || !on_data(status, &piece[..read as usize]) {
                return Ok(status);
            }
        }
    }
}
