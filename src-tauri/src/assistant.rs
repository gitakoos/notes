//! Asking a language model: Proton's Lumo with the user's API key, or a model of their own. The page never gets the key
//! back, the key only ever goes to Proton's address, and plain HTTP only to this device and the user's own network.

#[cfg(any(windows, target_os = "android", target_os = "linux"))]
use crate::http;
pub use http::send;
use serde::Deserialize;
use serde_json::{json, Value};
use std::net::IpAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Url;

const LUMO_HOST: &str = "lumo-api.proton.me";
const MAX_KEY_CHARS: usize = 500;
const MAX_MODEL_CHARS: usize = 200;
const MAX_QUESTION_BYTES: usize = 60_000_000;
const MAX_ANSWER_BYTES: usize = 20_000_000;
/// This much of what the service says about a refusal is passed on.
const MAX_REASON_CHARS: usize = 300;

/// Where requests go.
#[derive(Debug, PartialEq, Clone)]
pub struct Address {
    pub host: String,
    pub port: u16,
    pub is_secure: bool,
    /// The start of every path, without a slash at its end.
    pub base: String,
}

#[cfg(not(any(windows, target_os = "android", target_os = "linux")))]
mod http {
    pub fn send(_to: &super::Address, _path: &str, _key: Option<&str>, _body: Option<&[u8]>, _on_data: impl FnMut(u32, &[u8]) -> bool) -> Result<u32, String> {
        Err("assistant unreachable on this system".into())
    }
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Service {
    Lumo,
    Local,
}

/// A key as it can stand in a header.
pub fn valid_key(key: &str) -> bool {
    (1..=MAX_KEY_CHARS).contains(&key.len()) && key.bytes().all(|b| b.is_ascii_graphic())
}

/// Names that only a home or company network, or Tailscale, gives out.
const OWN_NAMES: [&str; 6] = [".local", ".lan", ".home", ".home.arpa", ".internal", ".ts.net"];

/// Whether an address is on this device or in a private network, where plain HTTP does not cross the internet. Tailscale gives out 100.64.0.0/10.
fn is_own_network(host: &str) -> bool {
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => ip.is_loopback() || ip.is_private() || ip.is_link_local() || (ip.octets()[0] == 100 && ip.octets()[1] & 0xc0 == 64),
        Ok(IpAddr::V6(ip)) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
        Err(_) => !host.contains('.') || OWN_NAMES.iter().any(|end| host.ends_with(end)),
    }
}

/// The address of the user's own model, as OpenAI-compatible servers have it (`http://localhost:11434/v1`). HTTPS can go anywhere.
fn local_address(url: &str) -> Result<Address, String> {
    let refused = || "assistant address".to_string();
    let url = Url::parse(url.trim()).map_err(|_| refused())?;
    let host = url.host_str().ok_or_else(refused)?;
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    let is_secure = url.scheme() == "https";
    if !(is_secure || (url.scheme() == "http" && is_own_network(bare))) || !url.username().is_empty() || url.password().is_some() || url.query().is_some() {
        return Err(refused());
    }
    let path = url.path().trim_end_matches('/');
    Ok(Address { host: host.to_string(), port: url.port_or_known_default().ok_or_else(refused)?, is_secure, base: if path.is_empty() { "/v1".into() } else { path.into() } })
}

fn address(service: Service, url: &str) -> Result<Address, String> {
    match service {
        Service::Lumo => Ok(Address { host: LUMO_HOST.into(), port: 443, is_secure: true, base: "/v1".into() }),
        Service::Local => local_address(url),
    }
}

/// Ollama lists models that run on its own servers beside those of this computer. Their names end in "cloud".
fn is_elsewhere(service: Service, model: &str) -> bool {
    let name = model.trim().to_ascii_lowercase();
    service == Service::Local && [":cloud", "-cloud"].iter().any(|end| name.ends_with(end))
}

/// The key that goes with a request: Lumo's own, and none to anything else.
fn key_for(service: Service, key: Option<&str>) -> Result<Option<&str>, String> {
    match service {
        Service::Lumo => key.map(Some).ok_or_else(|| "assistant without a key".into()),
        Service::Local => Ok(None),
    }
}

/// Whether all tools are functions of the app. The ones Proton runs itself, like a search in the web, are named another way and are never asked for.
fn are_own(tools: &Value) -> bool {
    tools.as_array().is_some_and(|tools| tools.iter().all(|tool| tool["type"] == "function" && tool["function"]["name"].is_string() && tool.as_object().is_some_and(|parts| parts.len() == 2)))
}

fn question(model: &str, messages: Value, tools: Value) -> Result<Vec<u8>, String> {
    if !are_own(&tools) {
        return Err("assistant question".into());
    }
    if model.is_empty() || model.chars().count() > MAX_MODEL_CHARS || !messages.is_array() {
        return Err("assistant question".into());
    }
    let mut body = json!({ "model": model, "messages": messages, "stream": true });
    if tools.as_array().is_some_and(|tools| !tools.is_empty()) {
        body["tools"] = tools;
    }
    let body = body.to_string().into_bytes();
    if body.len() > MAX_QUESTION_BYTES { Err("assistant question too long".into()) } else { Ok(body) }
}

/// What a refusal says, in one line.
fn refusal(status: u32, body: &[u8]) -> String {
    let words = serde_json::from_slice::<Value>(body)
        .ok()
        .and_then(|v| [&v["error"]["message"], &v["error"], &v["Error"], &v["message"]].into_iter().find_map(|w| w.as_str().map(str::to_string)))
        .unwrap_or_default();
    let words: String = words.chars().map(|c| if c.is_control() { ' ' } else { c }).take(MAX_REASON_CHARS).collect();
    format!("assistant status {status}: {words}")
}

/// Puts the pieces of an event stream together into its `data:` lines.
#[derive(Default)]
struct Lines {
    rest: Vec<u8>,
}

impl Lines {
    fn add(&mut self, piece: &[u8]) -> Vec<String> {
        self.rest.extend_from_slice(piece);
        let Some(end) = self.rest.iter().rposition(|b| *b == b'\n') else {
            return Vec::new();
        };
        let whole: Vec<u8> = self.rest.drain(..=end).collect();
        whole.split(|b| *b == b'\n').filter_map(data_of).collect()
    }

    fn finish(self) -> Option<String> {
        data_of(&self.rest)
    }
}

fn data_of(line: &[u8]) -> Option<String> {
    String::from_utf8_lossy(line).trim().strip_prefix("data:").map(|data| data.trim().to_string())
}

/// The models a service has, as its JSON.
pub fn models(service: Service, url: &str, key: Option<&str>) -> Result<String, String> {
    let mut body = Vec::new();
    let status = http::send(&address(service, url)?, "/models", key_for(service, key)?, None, |_, piece| {
        body.extend_from_slice(piece);
        body.len() < MAX_ANSWER_BYTES
    })?;
    if status == 200 { String::from_utf8(body).map_err(|e| e.to_string()) } else { Err(refusal(status, &body)) }
}

pub struct Question<'a> {
    pub service: Service,
    pub url: &'a str,
    pub model: &'a str,
    pub messages: Value,
    /// The functions of the app the model may use.
    pub tools: Value,
}

/// Asks, and hands over every `data:` line of the answer as it arrives, until `stop` is set.
pub fn ask(asked: Question, key: Option<&str>, stop: &AtomicBool, mut on_line: impl FnMut(String)) -> Result<(), String> {
    if is_elsewhere(asked.service, asked.model) {
        return Err("assistant model elsewhere".into());
    }
    let body = question(asked.model, asked.messages, asked.tools)?;
    let mut lines = Lines::default();
    let mut refused = Vec::new();
    let mut size = 0;
    let status = http::send(&address(asked.service, asked.url)?, "/chat/completions", key_for(asked.service, key)?, Some(&body), |status, piece| {
        size += piece.len();
        if status == 200 {
            lines.add(piece).into_iter().for_each(&mut on_line);
        } else {
            refused.extend_from_slice(piece);
        }
        size < MAX_ANSWER_BYTES && !stop.load(Ordering::Relaxed)
    })?;
    if status != 200 {
        return Err(refusal(status, &refused));
    }
    lines.finish().into_iter().for_each(&mut on_line);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_own_model_is_reached_without_encryption_only_in_an_own_network() {
        assert_eq!(local_address("http://localhost:11434").unwrap().base, "/v1");
        assert_eq!(local_address("http://127.0.0.1:1234/v1/").unwrap(), Address { host: "127.0.0.1".into(), port: 1234, is_secure: false, base: "/v1".into() });
        assert!(local_address("http://[::1]:8080/v1").is_ok());
        for url in ["http://192.168.1.5:11434", "http://10.0.0.2", "http://100.101.102.103:11434", "http://desktop:11434", "http://box.tail1234.ts.net", "http://nas.local/v1", "http://[fd7a:115c:a1e0::1]:1234"] {
            assert!(!local_address(url).unwrap().is_secure, "{url}");
        }
        assert_eq!(local_address("https://ai.example.com/v1").unwrap(), Address { host: "ai.example.com".into(), port: 443, is_secure: true, base: "/v1".into() });
        for url in ["http://8.8.8.8", "http://100.128.0.1", "http://localhost.example.com", "http://127.0.0.1@example.com/", "http://example.com/v1", "http://[2001:db8::1]", "file:///c:/x", "http://a:b@localhost/", "https://a:b@example.com/", ""] {
            assert!(local_address(url).is_err(), "{url}");
        }
    }

    #[test]
    fn an_own_model_that_runs_on_a_server_is_refused() {
        for model in ["gpt-oss:120b-cloud", "kimi-k2:Cloud "] {
            assert!(is_elsewhere(Service::Local, model), "{model}");
        }
        for model in ["llama3.2:3b", "cloud-notes:7b"] {
            assert!(!is_elsewhere(Service::Local, model), "{model}");
        }
        assert!(!is_elsewhere(Service::Lumo, "x-cloud"));
    }

    #[test]
    fn the_key_only_goes_to_proton() {
        assert_eq!(address(Service::Lumo, "http://localhost:1").unwrap(), Address { host: "lumo-api.proton.me".into(), port: 443, is_secure: true, base: "/v1".into() });
        assert_eq!(key_for(Service::Local, Some("k")).unwrap(), None);
        assert!(key_for(Service::Lumo, None).is_err());
    }

    #[test]
    fn a_key_cannot_add_a_header() {
        assert!(valid_key("abc-123_x.y"));
        assert!(!valid_key("a\r\nX: y"));
        assert!(!valid_key("a b"));
        assert!(!valid_key(""));
    }

    #[test]
    fn lines_cut_anywhere_come_out_whole() {
        let mut lines = Lines::default();
        let stream = "data: {\"a\":\"á\"}\r\n\r\n: ping\ndata: [DONE]".as_bytes();
        let mut out: Vec<String> = stream.chunks(1).flat_map(|b| lines.add(b)).collect();
        out.extend(lines.finish());
        assert_eq!(out, ["{\"a\":\"á\"}", "[DONE]"]);
    }

    #[test]
    fn a_refusal_is_one_short_line() {
        assert_eq!(refusal(401, br#"{"error":{"message":"bad\nkey"}}"#), "assistant status 401: bad key");
        assert_eq!(refusal(401, br#"{"Code":0,"Error":"A valid Lumo API key is required","Details":{}}"#), "assistant status 401: A valid Lumo API key is required");
        assert_eq!(refusal(500, b"<html>"), "assistant status 500: ");
        assert_eq!(refusal(404, br#"{"error":"no model"}"#), "assistant status 404: no model");
    }

    #[test]
    fn the_question_has_only_the_functions_of_the_app() {
        let asked = |tools: Value| question("m", json!([{ "role": "user", "content": "x" }]), tools);
        let body: Value = serde_json::from_slice(&asked(json!([])).unwrap()).unwrap();
        assert_eq!(body, json!({ "model": "m", "messages": [{ "role": "user", "content": "x" }], "stream": true }));
        assert!(question("m", json!("x"), json!([])).is_err());
        let own = json!([{ "type": "function", "function": { "name": "read_note", "description": "", "parameters": {} } }]);
        let body: Value = serde_json::from_slice(&asked(own.clone()).unwrap()).unwrap();
        assert_eq!(body["tools"], own);
        for foreign in [json!([{ "name": "web_search" }]), json!([{ "type": "function", "name": "web_search" }]), json!(["web_search"]), json!({})] {
            assert!(asked(foreign).is_err());
        }
    }
}

/// Real answers over a real connection, from a small server in the test itself.
#[cfg(all(test, any(windows, target_os = "linux")))]
mod wire_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread::JoinHandle;

    fn serve(answer: &'static str) -> (String, JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://127.0.0.1:{}/v1", listener.local_addr().unwrap().port());
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut got = Vec::new();
            let mut piece = [0u8; 4096];
            loop {
                let n = stream.read(&mut piece).unwrap();
                got.extend_from_slice(&piece[..n]);
                let text = String::from_utf8_lossy(&got).to_string();
                let Some((head, body)) = text.split_once("\r\n\r\n") else { continue };
                let length = head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").and_then(|v| v.trim().parse::<usize>().ok())).unwrap_or(0);
                if body.len() >= length {
                    break;
                }
            }
            stream.write_all(answer.as_bytes()).unwrap();
            String::from_utf8(got).unwrap()
        });
        (url, server)
    }

    fn ask_local(url: &str) -> (Result<(), String>, Vec<String>) {
        let mut lines = Vec::new();
        let asked = Question { service: Service::Local, url, model: "m", messages: json!([]), tools: json!([]) };
        let result = ask(asked, Some("secret-key"), &AtomicBool::new(false), |line| lines.push(line));
        (result, lines)
    }

    #[test]
    fn an_answer_arrives_and_the_lumo_key_stays_here() {
        let (url, server) = serve("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\ndata: one\n\ndata: [DONE]\n\n");
        let (result, lines) = ask_local(&url);
        assert_eq!(result, Ok(()));
        assert_eq!(lines, ["one", "[DONE]"]);
        let request = server.join().unwrap();
        assert!(request.starts_with("POST /v1/chat/completions "));
        assert!(!request.contains("secret-key"));
    }

    #[test]
    fn a_redirect_is_not_followed() {
        let (url, server) = serve("HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:9/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        assert_eq!(ask_local(&url).0, Err("assistant status 302: ".into()));
        server.join().unwrap();
    }

    #[test]
    fn nobody_there_is_an_error() {
        let free = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        assert!(ask_local(&format!("http://127.0.0.1:{free}")).0.unwrap_err().starts_with("assistant unreachable"));
    }
}
