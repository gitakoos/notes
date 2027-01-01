//! Whether there is a newer version, asked only when the user wants to know. The new one is downloaded in the browser.

use crate::assistant::{send, Address};
use serde_json::Value;

const HOST: &str = "api.github.com";
const PATH: &str = "/repos/gitakoos/notes/releases/latest";
const MAX_BYTES: usize = 1_000_000;

/// The number in the tag of a release, "0.2.0" from "v0.2.0"; nothing else than numbers gets to the page.
fn version_of(release: &[u8]) -> Option<String> {
    let release: Value = serde_json::from_slice(release).ok()?;
    let version = release["tag_name"].as_str()?.trim_start_matches('v');
    let is_version = version.split('.').count() == 3 && version.split('.').all(|part| part.parse::<u16>().is_ok());
    is_version.then(|| version.to_string())
}

pub fn newest() -> Result<String, String> {
    let github = Address { host: HOST.into(), port: 443, is_secure: true, base: String::new() };
    let mut body = Vec::new();
    let status = send(&github, PATH, None, None, |_, piece| {
        body.extend_from_slice(piece);
        body.len() < MAX_BYTES
    })?;
    if status == 404 {
        return Err("no public release".into());
    }
    if status != 200 {
        return Err(format!("no answer about updates ({status})"));
    }
    version_of(&body).ok_or_else(|| "no answer about updates".into())
}

#[cfg(test)]
mod tests {
    use super::version_of;

    #[test]
    fn the_version_comes_from_the_tag() {
        assert_eq!(version_of(br#"{"tag_name":"v0.2.0"}"#).as_deref(), Some("0.2.0"));
    }

    #[test]
    fn anything_else_is_no_version() {
        for release in [&br#"{"tag_name":"v0.2.0-test1"}"#[..], br#"{"tag_name":"<b>1.0.0</b>"}"#, br#"{"tag_name":"1.0"}"#, br#"{"message":"Not Found"}"#, b"oops"] {
            assert_eq!(version_of(release), None);
        }
    }
}
