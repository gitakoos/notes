//! One request on Android and Linux: its own certificates, no redirects, no cookies.

use crate::assistant::Address;
use std::io::Read;
use std::time::Duration;
use ureq::{Agent, Body, Proxy, http::Response};

const CONNECT: Duration = Duration::from_secs(15);
const ANSWER: Duration = Duration::from_secs(300);
/// A model on a slow computer writes a long answer for minutes.
const WHOLE_ANSWER: Duration = Duration::from_secs(30 * 60);
const PIECE: usize = 16 * 1024;

fn unreachable(error: ureq::Error) -> String {
    format!("assistant unreachable ({error})")
}

/// Sends a GET, or a POST when there is a body, and hands over the answer as it arrives until `on_data` says false. Gives back the status.
/// `key` must be free of line breaks.
pub fn send(to: &Address, path: &str, key: Option<&str>, body: Option<&[u8]>, mut on_data: impl FnMut(u32, &[u8]) -> bool) -> Result<u32, String> {
    let agent: Agent = Agent::config_builder()
        .https_only(to.is_secure)
        .http_status_as_error(false)
        .max_redirects(0)
        .user_agent("Notes")
        .proxy(if to.is_secure { Proxy::try_from_env() } else { None })
        .timeout_connect(Some(CONNECT))
        .timeout_recv_response(Some(ANSWER))
        .timeout_recv_body(Some(WHOLE_ANSWER))
        .build()
        .into();
    let scheme = if to.is_secure { "https" } else { "http" };
    let url = format!("{scheme}://{}:{}{}{path}", to.host, to.port, to.base);
    let accept = "application/json, text/event-stream";
    let bearer = key.map(|key| format!("Bearer {key}"));
    let mut answer: Response<Body> = match body {
        Some(content) => {
            let mut request = agent.post(&url).header("Accept", accept).header("Content-Type", "application/json");
            if let Some(bearer) = &bearer {
                request = request.header("Authorization", bearer);
            }
            request.send(content)
        }
        None => {
            let mut request = agent.get(&url).header("Accept", accept);
            if let Some(bearer) = &bearer {
                request = request.header("Authorization", bearer);
            }
            request.call()
        }
    }
    .map_err(unreachable)?;
    let status = u32::from(answer.status().as_u16());
    let mut reader = answer.body_mut().as_reader();
    let mut piece = vec![0u8; PIECE];
    loop {
        let read = reader.read(&mut piece).map_err(|e| format!("assistant unreachable ({e})"))?;
        if read == 0 || !on_data(status, &piece[..read]) {
            return Ok(status);
        }
    }
}
