//! What is different on Linux. The desktop's keyring keeps one secret for the app, which the Secret portal hands over; the
//! keys of the encrypted copy and of the CLI's session are made from it. It can ask for the keyring's password, so the
//! calls belong on a blocking thread.

use gio::prelude::*;
use gio::{BusType, Cancellable, DBusCallFlags, DBusConnection, DBusSignalFlags, UnixFDList};
use glib::variant::{Handle, ToVariant};
use glib::{ControlFlow, MainContext, Priority, Variant};
use ring::hkdf;
use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::Duration;

const PORTAL: &str = "org.freedesktop.portal.Desktop";
const PORTAL_PATH: &str = "/org/freedesktop/portal/desktop";
const REQUEST: &str = "org.freedesktop.portal.Request";
/// Names the one request; the portal builds the place of its answer from it.
const TOKEN: &str = "notes_secret";
/// The keyring's password may have to be typed first.
const ANSWER_LIMIT: Duration = Duration::from_secs(5 * 60);
/// A shorter secret is not one a keyring makes.
const MIN_SECRET_BYTES: usize = 32;

static KEYS: OnceLock<Keys> = OnceLock::new();
static ASKING: Mutex<()> = Mutex::new(());

pub struct Keys {
    pub store: [u8; 32],
    cli: [u8; 32],
    /// Names the folder of the CLI's session: a keyring that was reset cannot open the old one.
    session: [u8; 32],
}

fn no_keyring(why: impl std::fmt::Display) -> String {
    format!("no keyring ({why})")
}

/// A key of its own for each use, so none of them tells anything about the secret or another key.
fn derived(secret: &[u8], label: &str) -> Result<[u8; 32], String> {
    let mut key = [0; 32];
    let info = [label.as_bytes()];
    let made = hkdf::Salt::new(hkdf::HKDF_SHA256, b"eu.akoos.notes").extract(secret);
    made.expand(&info, hkdf::HKDF_SHA256).and_then(|okm| okm.fill(&mut key)).map_err(|_| "the key could not be made")?;
    Ok(key)
}

fn keys_from(secret: &[u8]) -> Result<Keys, String> {
    if secret.len() < MIN_SECRET_BYTES {
        return Err(no_keyring("its secret is too short"));
    }
    Ok(Keys { store: derived(secret, "store")?, cli: derived(secret, "cli")?, session: derived(secret, "session")? })
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Where the portal answers a request of this connection.
fn request_path(connection: &DBusConnection) -> Result<String, String> {
    let sender = connection.unique_name().ok_or_else(|| no_keyring("no name on the bus"))?;
    Ok(format!("{PORTAL_PATH}/request/{}/{TOKEN}", sender.trim_start_matches(':').replace('.', "_")))
}

/// Asks the portal for the app's secret and waits until the keyring wrote it.
fn ask_secret() -> Result<Vec<u8>, String> {
    let (mut reader, writer) = std::io::pipe().map_err(no_keyring)?;
    let connection = gio::bus_get_sync(BusType::Session, Cancellable::NONE).map_err(no_keyring)?;
    let answer = Arc::new(OnceLock::<u32>::new());
    let heard = answer.clone();
    let path = request_path(&connection)?;
    let subscription = connection.signal_subscribe(Some(PORTAL), Some(REQUEST), Some("Response"), Some(&path), None, DBusSignalFlags::NONE, move |_, _, _, _, _, words| {
        let _ = heard.set(words.try_child_value(0).and_then(|code| code.get()).unwrap_or(u32::MAX));
    });
    let files = UnixFDList::new();
    let place = files.append(writer).map_err(no_keyring)?;
    let options = HashMap::from([("handle_token".to_string(), TOKEN.to_variant())]);
    let words: Variant = (Handle(place), options).to_variant();
    let asked = connection.call_with_unix_fd_list_sync(Some(PORTAL), PORTAL_PATH, "org.freedesktop.portal.Secret", "RetrieveSecret", Some(&words), None, DBusCallFlags::NONE, -1, Some(&files), Cancellable::NONE);
    drop(files);
    let context = MainContext::ref_thread_default();
    let late = answer.clone();
    let limit = glib::timeout_source_new(ANSWER_LIMIT, None, Priority::DEFAULT, move || {
        let _ = late.set(u32::MAX);
        ControlFlow::Break
    });
    limit.attach(Some(&context));
    while asked.is_ok() && answer.get().is_none() {
        context.iteration(true);
    }
    limit.destroy();
    connection.signal_unsubscribe(subscription);
    asked.map_err(no_keyring)?;
    if answer.get() != Some(&0) {
        return Err(no_keyring("it was not opened"));
    }
    let mut secret = Vec::new();
    reader.read_to_end(&mut secret).map_err(no_keyring)?;
    Ok(secret)
}

pub fn keys() -> Result<&'static Keys, String> {
    let _turn = ASKING.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(known) = KEYS.get() {
        return Ok(known);
    }
    let secret = MainContext::new().with_thread_default(ask_secret).map_err(no_keyring)??;
    let fresh = keys_from(&secret)?;
    Ok(KEYS.get_or_init(|| fresh))
}

fn session_folder(keys: &Keys) -> PathBuf {
    glib::user_data_dir().join("eu.akoos.notes").join("session").join(hex(&keys.session[..8]))
}

/// What the CLI needs to know here: where its session is, and the key it encrypts it with. By itself it would keep the key in
/// the kernel's keyring, which a sandbox cannot use and a restart empties.
pub fn cli_settings() -> Result<Vec<(&'static str, String)>, String> {
    let keys = keys()?;
    let session = session_folder(keys);
    std::fs::create_dir_all(&session).map_err(|e| e.to_string())?;
    let session = session.to_str().ok_or("invalid path")?.to_string();
    Ok(vec![("PROTON_PASS_SESSION_DIR", session), ("PROTON_PASS_KEY_PROVIDER", "env".into()), ("PROTON_PASS_ENCRYPTION_KEY", hex(&keys.cli))])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_use_has_a_key_of_its_own() {
        let keys = keys_from(&[7; 64]).unwrap();
        assert_ne!(keys.store, keys.cli);
        assert_ne!(keys.cli, keys.session);
        assert_ne!(keys.store, keys.session);
    }

    #[test]
    fn the_same_secret_gives_the_same_keys() {
        assert_eq!(keys_from(&[7; 64]).unwrap().store, keys_from(&[7; 64]).unwrap().store);
        assert_ne!(keys_from(&[7; 64]).unwrap().store, keys_from(&[8; 64]).unwrap().store);
    }

    #[test]
    fn an_empty_or_short_secret_is_refused() {
        assert!(keys_from(&[]).is_err());
        assert!(keys_from(&[7; 31]).is_err());
        assert!(keys_from(&[7; 32]).is_ok());
    }

    #[test]
    fn a_key_is_written_as_hex() {
        assert_eq!(hex(&[0, 10, 255]), "000aff");
    }
}
