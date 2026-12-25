//! The Proton Pass CLI: where it is, the fixed argument lists it is called with, and running it.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
#[cfg(not(target_os = "android"))]
use std::ffi::OsString;
use std::io::{Read, Write};
use std::path::Path;
#[cfg(not(target_os = "android"))]
use std::path::PathBuf;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
#[cfg(target_os = "android")]
use std::sync::{Mutex, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

#[cfg(not(target_os = "android"))]
use crate::pages::open_sign_in;
#[cfg(target_os = "android")]
use crate::phone::open_sign_in;

const MAX_TITLE_CHARS: usize = 500;
const MAX_NOTE_BYTES: usize = 1_000_000;
/// An update puts the text on the command line, which Windows limits to 32 767 UTF-16 units with the program's path.
#[cfg(windows)]
const MAX_COMMAND_UNITS: usize = 32_000;
/// Linux and Android limit one argument to 128 KiB.
#[cfg(not(windows))]
const MAX_ARGUMENT_BYTES: usize = 128 * 1024 - 1;
const MAX_ID_CHARS: usize = 200;
const POLL: Duration = Duration::from_millis(15);
/// Names `item update` takes for the note itself, so an extra field cannot have them.
const OWN_FIELDS: [&str; 4] = ["title", "note", "notes", "name"];

/// The CLI asks for no newer version and sends no usage events. Its warnings tell what it left out of a list.
const SETTINGS: [(&str, &str); 3] = [("PROTON_PASS_NO_UPDATE_CHECK", "1"), ("PROTON_PASS_DISABLE_TELEMETRY", "1"), ("PASS_LOG_LEVEL", "warn")];
/// What the user may have set for scripts: a sign-in with a token instead of the browser, and the log of every request.
const NOT_FOR_THE_APP: [&str; 2] = ["PROTON_PASS_PERSONAL_ACCESS_TOKEN", "MUON_LOG_LEVEL"];

fn prepare(command: &mut Command) {
    command.envs(SETTINGS);
    for name in NOT_FOR_THE_APP {
        command.env_remove(name);
    }
}

pub type Args = Result<Vec<String>, String>;

#[derive(Serialize)]
pub struct CliResult {
    pub ok: bool,
    pub stdout: String,
    pub stderr: String,
}

/// `PASS_CLI_PATH`, then the user's own install on Windows, the one the installer put beside the app, and the PATH. The own one
/// comes first: both work on the same session, and the user keeps that one up to date.
#[cfg(not(target_os = "android"))]
fn cli_path() -> OsString {
    if let Some(path) = std::env::var_os("PASS_CLI_PATH") {
        return path;
    }
    let own = std::env::var_os("LOCALAPPDATA").map(|local| Path::new(&local).join("Programs").join("ProtonPass").join("pass-cli.exe"));
    let packed = std::env::current_exe().ok().and_then(|app| Some(app.parent()?.join("pass-cli").join("pass-cli.exe")));
    first_there([own, packed]).map_or_else(|| OsString::from("pass-cli"), PathBuf::into_os_string)
}

#[cfg(not(target_os = "android"))]
fn first_there(places: [Option<PathBuf>; 2]) -> Option<PathBuf> {
    places.into_iter().flatten().find(|place| place.is_file())
}

/// The CLI, ready to be given its arguments.
#[cfg(not(target_os = "android"))]
fn program() -> Result<Command, String> {
    let mut command = Command::new(cli_path());
    prepare(&mut command);
    #[cfg(target_os = "linux")]
    command.envs(crate::linux::cli_settings()?);
    Ok(command)
}

/// The CLI that comes with the app; what it keeps is encrypted with a key of the phone.
#[cfg(target_os = "android")]
fn program() -> Result<Command, String> {
    let mut command = Command::new(crate::phone::cli_path()?);
    prepare(&mut command);
    command.envs(crate::phone::cli_settings()?);
    Ok(command)
}

#[cfg(windows)]
pub fn quiet(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
}

#[cfg(not(windows))]
pub fn quiet(_command: &mut Command) {}

/// Reads all of a pipe beside the program, so a long output cannot block it.
fn read_all(mut pipe: impl Read + Send + 'static) -> JoinHandle<Vec<u8>> {
    thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = pipe.read_to_end(&mut bytes);
        bytes
    })
}

static SIGN_IN_GIVEN_UP: AtomicBool = AtomicBool::new(false);
static SIGNING_IN: AtomicBool = AtomicBool::new(false);
static CALLS: AtomicUsize = AtomicUsize::new(0);
/// How long the end of the app waits for a sign-in to stop.
const END_LIMIT: Duration = Duration::from_secs(1);

/// A call on its way. There is none while somebody signs in: one that finds nobody signed in deletes the session the sign-in works on.
struct Call;

impl Call {
    fn start() -> Result<Self, String> {
        CALLS.fetch_add(1, Ordering::SeqCst);
        let call = Self;
        if SIGNING_IN.load(Ordering::SeqCst) { Err("signing in".into()) } else { Ok(call) }
    }
}

impl Drop for Call {
    fn drop(&mut self) {
        CALLS.fetch_sub(1, Ordering::SeqCst);
    }
}

/// The sign-in on its way, once the calls before it are over; `None` when it was given up meanwhile.
struct SignIn;

impl SignIn {
    fn start() -> Result<Option<Self>, String> {
        if SIGNING_IN.swap(true, Ordering::SeqCst) {
            return Err("signing in".into());
        }
        let turn = Self;
        while CALLS.load(Ordering::SeqCst) > 0 {
            if SIGN_IN_GIVEN_UP.load(Ordering::Relaxed) {
                return Ok(None);
            }
            thread::sleep(POLL);
        }
        Ok(Some(turn))
    }
}

impl Drop for SignIn {
    fn drop(&mut self) {
        SIGNING_IN.store(false, Ordering::SeqCst);
    }
}
/// On Android the CLI cannot lock its session file, so two of them must not renew the session at once.
#[cfg(target_os = "android")]
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Waits for a program to end; `None` when it was stopped because it took too long or was given up.
fn wait(child: &mut Child, limit: Duration, given_up: impl Fn() -> bool) -> Result<Option<ExitStatus>, String> {
    let end = Instant::now() + limit;
    loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            return Ok(Some(status));
        }
        if Instant::now() >= end || given_up() {
            let _ = child.kill();
            let _ = child.wait();
            return Ok(None);
        }
        thread::sleep(POLL);
    }
}

/// Runs the CLI; one that does not end within the limit is stopped and counts as timed out.
pub fn run(args: Vec<String>, stdin: Option<String>, limit: Duration) -> Result<CliResult, String> {
    let _call = Call::start()?;
    #[cfg(target_os = "android")]
    let _turn = ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner);
    let mut command = program()?;
    command.args(&args).stdout(Stdio::piped()).stderr(Stdio::piped());
    command.stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() });
    quiet(&mut command);
    let mut child = command.spawn().map_err(|e| format!("pass-cli did not start: {e}"))?;
    if let (Some(text), Some(mut pipe)) = (stdin, child.stdin.take()) {
        // (beside the program, so one that hangs still meets its limit; what it did not take shows in how it ends)
        thread::spawn(move || pipe.write_all(text.as_bytes()));
    }
    let stdout = read_all(child.stdout.take().ok_or("no output")?);
    let stderr = read_all(child.stderr.take().ok_or("no output")?);
    let Some(status) = wait(&mut child, limit, || false)? else {
        return Ok(CliResult { ok: false, stdout: String::new(), stderr: "Error: timed out".into() });
    };
    let text = |reader: JoinHandle<Vec<u8>>| String::from_utf8_lossy(&reader.join().unwrap_or_default()).into_owned();
    Ok(CliResult { ok: status.success(), stdout: text(stdout), stderr: text(stderr) })
}

/// The address of the sign-in page in a line the CLI prints, if it is there.
fn sign_in_page(line: &str) -> Option<&str> {
    line.split_whitespace().find(|word| word.starts_with("https://account.proton.me/"))
}

/// Ends the sign-in that is waiting for the browser.
pub fn give_up_sign_in() {
    SIGN_IN_GIVEN_UP.store(true, Ordering::Relaxed);
}

/// Stops a sign-in when the app ends: a CLI left behind could still finish it.
pub fn end_sign_in() {
    give_up_sign_in();
    let end = Instant::now() + END_LIMIT;
    while SIGNING_IN.load(Ordering::SeqCst) && Instant::now() < end {
        thread::sleep(POLL);
    }
}

/// What went wrong with a sign-in, without any address: one could carry the sign-in link.
fn without_links(complaint: &str) -> String {
    complaint.lines().filter(|line| !line.contains("://")).collect::<Vec<_>>().join("\n")
}

/// Waits for the sign-in in the browser. False when it was given up or took too long, an error with the CLI's complaint when it failed.
fn signed_in(child: &mut Child, limit: Duration) -> Result<bool, String> {
    let complaint = read_all(child.stderr.take().ok_or("no output")?);
    match wait(child, limit, || SIGN_IN_GIVEN_UP.load(Ordering::Relaxed))? {
        None => Ok(false),
        Some(status) if status.success() => Ok(true),
        Some(_) => Err(without_links(&String::from_utf8_lossy(&complaint.join().unwrap_or_default()))),
    }
}

/// The web sign-in: the CLI only prints the address of the page, which is opened for it here, and waits.
pub fn sign_in(limit: Duration) -> Result<bool, String> {
    use std::io::{BufRead, BufReader};
    SIGN_IN_GIVEN_UP.store(false, Ordering::Relaxed);
    let Some(_turn) = SignIn::start()? else {
        return Ok(false);
    };
    let mut command = program()?;
    command.arg("login").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    quiet(&mut command);
    let mut child = command.spawn().map_err(|e| format!("pass-cli did not start: {e}"))?;
    let lines = BufReader::new(child.stdout.take().ok_or("no output")?).lines();
    let reader = thread::spawn(move || {
        let mut opened = Ok(());
        for line in lines.map_while(Result::ok) {
            if let Some(page) = sign_in_page(&line) {
                opened = open_sign_in(page);
                if opened.is_err() {
                    give_up_sign_in();
                }
            }
        }
        opened
    });
    let result = signed_in(&mut child, limit);
    let opened = reader.join().map_err(|_| "the sign-in stopped");
    #[cfg(target_os = "android")]
    crate::phone::sign_in_over()?;
    opened??;
    result
}

pub fn strings(parts: &[&str]) -> Vec<String> {
    parts.iter().map(|p| (*p).to_string()).collect()
}

pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= MAX_ID_CHARS && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '=')
}

/// One `--option=id` argument, so an id that starts with a dash stays a value.
fn id_arg(option: &str, id: &str) -> Result<String, String> {
    if valid_id(id) {
        Ok(format!("--{option}={id}"))
    } else {
        Err(format!("invalid {option}"))
    }
}

/// A call on one vault: the words of the command and the vault's id.
pub fn vault_args(words: &[&str], share_id: &str) -> Args {
    let mut args = strings(words);
    args.push(id_arg("share-id", share_id)?);
    Ok(args)
}

/// A call on one item of a vault.
pub fn item_args(words: &[&str], share_id: &str, item_id: &str) -> Args {
    let mut args = vault_args(words, share_id)?;
    args.push(id_arg("item-id", item_id)?);
    Ok(args)
}

fn check_title(title: &str) -> Result<&str, String> {
    let title = title.trim();
    if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS || title.chars().any(char::is_control) {
        return Err("the title must be 1-500 characters".into());
    }
    Ok(title)
}

fn name_arg(name: &str) -> Result<String, String> {
    Ok(format!("--name={}", check_title(name)?))
}

pub fn note_template(title: &str, note: &str) -> Result<String, String> {
    let title = check_title(title)?;
    if note.len() > MAX_NOTE_BYTES {
        return Err("the note is too long".into());
    }
    serde_json::to_string(&serde_json::json!({ "title": title, "note": note })).map_err(|e| e.to_string())
}

/// One extra field of a note as the page knows it.
#[derive(Deserialize)]
pub struct Field {
    kind: String,
    name: String,
    value: String,
}

/// The key of a kind of field in what the CLI prints; a template takes only these.
fn field_key(kind: &str) -> Result<&'static str, String> {
    match kind {
        "text" => Ok("Text"),
        "hidden" => Ok("Hidden"),
        "totp" => Ok("Totp"),
        _ => Err("invalid field type".into()),
    }
}

/// The name of an extra field, which `item update` must not take for the note itself.
fn field_name(name: &str) -> Result<&str, String> {
    let name = check_title(name)?;
    if name.contains('=') || OWN_FIELDS.contains(&name.to_lowercase().as_str()) { Err("invalid field name".into()) } else { Ok(name) }
}

/// What it takes to make a note again: its template, the folder it is in, and the id and the name of each attached file.
pub struct Remade {
    pub template: String,
    pub folder: Option<String>,
    pub files: Vec<(String, String)>,
}

/// A note like the one in the output of `item view`, with one field changed or left out.
/// The CLI has no other way to rename or delete a field. A note with something a template cannot hold is refused.
pub fn remade_note(view: &str, field: &Field, to: Option<&Field>) -> Result<Remade, String> {
    let data: Value = serde_json::from_str(view).map_err(|_| "unexpected answer")?;
    let (item, content) = (&data["item"], &data["item"]["content"]);
    if item["state"] != "Active" {
        return Err("the note is in the trash".into());
    }
    let files = data["attachments"].as_array().ok_or("unexpected answer")?;
    if ["custom_icon", "platform_specific"].iter().any(|key| !content[key].is_null()) {
        return Err("the note cannot be made again".into());
    }
    let file = |file: &Value| Some((file["id"].as_str().filter(|id| valid_id(id))?.to_string(), check_title(file["content"]["name"].as_str()?).ok()?.to_string()));
    let files = files.iter().map(file).collect::<Option<Vec<_>>>().ok_or("the note cannot be made again")?;
    let (title, note) = (content["title"].as_str().ok_or("unexpected answer")?, content["note"].as_str().ok_or("unexpected answer")?);
    let mut fields = Vec::new();
    let mut is_found = false;
    for entry in content["extra_fields"].as_array().ok_or("unexpected answer")? {
        let name = entry["name"].as_str().ok_or("unexpected answer")?;
        let has = |kind: &str| Some((kind.to_string(), entry["content"][field_key(kind).ok()?].as_str()?));
        let (kind, value) = ["text", "hidden", "totp"].into_iter().find_map(has).ok_or("the note cannot be made again")?;
        if is_found || name != field.name || kind != field.kind || value != field.value {
            fields.push(json!({ "kind": kind, "title": name, "value": value }));
            continue;
        }
        is_found = true;
        if let Some(to) = to {
            fields.push(json!({ "kind": kind, "title": field_name(&to.name)?, "value": to.value }));
        }
    }
    if !is_found {
        return Err("the field is not there any more".into());
    }
    let folder = item["folder_id"].as_str().map(str::to_string);
    Ok(Remade { template: json!({ "title": title, "note": note, "extra_fields": fields }).to_string(), folder, files })
}

/// A new note; the title and the text come through the standard input as a template.
pub fn create_args(share_id: &str, folder_id: Option<&str>) -> Args {
    let mut args = vault_args(&["item", "create", "note"], share_id)?;
    if let Some(folder) = folder_id {
        args.push(id_arg("folder-id", folder)?);
    }
    args.extend(strings(&["--from-template", "-"]));
    Ok(args)
}

/// Whether the system can start a program with these. On a Windows command line each is quoted, and quotes and backslashes in it may be doubled.
#[cfg(windows)]
fn is_startable(args: &[String]) -> bool {
    args.iter().map(|arg| arg.encode_utf16().count() + arg.matches(['"', '\\']).count() + 3).sum::<usize>() <= MAX_COMMAND_UNITS
}

#[cfg(not(windows))]
fn is_startable(args: &[String]) -> bool {
    args.iter().all(|arg| arg.len() < MAX_ARGUMENT_BYTES)
}

fn within_limit(args: Vec<String>) -> Args {
    if !is_startable(&args) {
        return Err("the note is too long".into());
    }
    Ok(args)
}

/// The title and the text as two `--field=name=value` options (the first `=` after the name splits them).
pub fn update_args(share_id: &str, item_id: &str, title: &str, note: &str) -> Args {
    let title = check_title(title)?;
    let mut args = item_args(&["item", "update"], share_id, item_id)?;
    args.push(format!("--field=title={title}"));
    args.push(format!("--field=note={note}"));
    within_limit(args)
}

/// An extra field: "text", "hidden" or "totp". One with this name gets the value and keeps its type, otherwise it is made.
pub fn field_args(share_id: &str, item_id: &str, kind: &str, name: &str, value: &str) -> Args {
    if !["text", "hidden", "totp"].contains(&kind) {
        return Err("invalid field type".into());
    }
    let name = field_name(name)?;
    let mut args = item_args(&["item", "update"], share_id, item_id)?;
    args.push(format!("--field-type={kind}"));
    args.push(format!("--field={name}={value}"));
    within_limit(args)
}

/// Moves a note to a folder of its vault, or to the top of the vault.
pub fn move_args(share_id: &str, item_id: &str, folder_id: Option<&str>) -> Args {
    let mut args = strings(&["item", "move"]);
    args.push(id_arg("from-share-id", share_id)?);
    args.push(id_arg("item-id", item_id)?);
    args.push(match folder_id {
        Some(folder) => id_arg("to-folder-id", folder)?,
        None => "--to-share-root".into(),
    });
    Ok(args)
}

pub fn create_vault_args(name: &str) -> Args {
    let mut args = strings(&["vault", "create"]);
    args.push(name_arg(name)?);
    Ok(args)
}

pub fn create_folder_args(share_id: &str, parent_id: Option<&str>, name: &str) -> Args {
    let mut args = vault_args(&["folder", "create"], share_id)?;
    args.push(name_arg(name)?);
    if let Some(parent) = parent_id {
        args.push(id_arg("parent-id", parent)?);
    }
    Ok(args)
}

pub fn rename_folder_args(share_id: &str, folder_id: &str, name: &str) -> Args {
    let mut args = vault_args(&["folder", "update"], share_id)?;
    args.push(id_arg("folder-id", folder_id)?);
    args.push(name_arg(name)?);
    Ok(args)
}

/// Moves a folder with everything in it into another one of its vault, or to the top of the vault.
pub fn move_folder_args(share_id: &str, folder_id: &str, parent_id: Option<&str>) -> Args {
    let mut args = vault_args(&["folder", "move"], share_id)?;
    args.push(id_arg("folder-id", folder_id)?);
    if let Some(parent) = parent_id {
        args.push(id_arg("parent-folder-id", parent)?);
    }
    Ok(args)
}

pub fn delete_folder_args(share_id: &str, folder_id: &str) -> Args {
    let mut args = vault_args(&["folder", "delete"], share_id)?;
    args.push(id_arg("folder-id", folder_id)?);
    Ok(args)
}

pub fn download_args(share_id: &str, item_id: &str, attachment_id: &str, output: &Path) -> Args {
    let mut args = item_args(&["item", "attachment", "download"], share_id, item_id)?;
    args.push(id_arg("attachment-id", attachment_id)?);
    args.push(format!("--output={}", output.to_str().ok_or("invalid path")?));
    Ok(args)
}

/// Attaches a file under a name of its own.
pub fn upload_args(share_id: &str, item_id: &str, file: &Path, name: &str) -> Args {
    let mut args = item_args(&["item", "attachment", "upload"], share_id, item_id)?;
    args.push(name_arg(name)?);
    args.push(format!("--file={}", file.to_str().ok_or("invalid path")?));
    Ok(args)
}

/// Whether a folder has nothing in it, of any item type, from the answer of `item list --output json`. When the CLI complains
/// beside a list it left out what it could not open, so nobody knows.
pub fn folder_is_empty(list: &CliResult, folder_id: &str) -> Result<bool, String> {
    if !list.stderr.trim().is_empty() {
        return Err("the folder could not be checked".into());
    }
    let data: Value = serde_json::from_str(&list.stdout).map_err(|e| e.to_string())?;
    let items = data["items"].as_array().ok_or("unexpected answer")?;
    let folders = data["folders"].as_array().ok_or("unexpected answer")?;
    Ok(!items.iter().any(|item| item["folder_id"] == folder_id) && !folders.iter().any(|folder| folder["parent_id"] == folder_id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_call_runs_during_a_sign_in_and_a_sign_in_waits_for_the_calls() {
        let call = Call::start().unwrap();
        SIGN_IN_GIVEN_UP.store(true, Ordering::Relaxed);
        assert!(SignIn::start().unwrap().is_none());
        drop(call);
        SIGN_IN_GIVEN_UP.store(false, Ordering::Relaxed);
        let sign_in = SignIn::start().unwrap();
        assert!(sign_in.is_some());
        assert!(Call::start().is_err());
        assert!(SignIn::start().is_err());
        drop(sign_in);
        assert!(Call::start().is_ok());
    }

    #[test]
    fn only_protons_own_address_counts_as_the_sign_in_page() {
        assert_eq!(sign_in_page("Open https://account.proton.me/desktop/login#payload=x now"), Some("https://account.proton.me/desktop/login#payload=x"));
        assert_eq!(sign_in_page("https://account.proton.me.example.com/login"), None);
        assert_eq!(sign_in_page("Waiting for authentication to complete..."), None);
    }

    #[test]
    fn a_failed_sign_in_is_told_without_its_link() {
        assert_eq!(without_links("Error: no\nopen https://account.proton.me/desktop/login#payload=x\n0: timed out"), "Error: no\n0: timed out");
    }

    #[test]
    fn accepts_a_base64url_id() {
        assert!(valid_id("Qk3_x-9aB=="));
    }

    #[test]
    fn rejects_an_id_with_a_space_a_dot_or_a_slash() {
        assert!(!valid_id("a b"));
        assert!(!valid_id("../x"));
        assert!(!valid_id("a/b"));
    }

    #[test]
    fn rejects_an_empty_or_huge_id() {
        assert!(!valid_id(""));
        assert!(!valid_id(&"a".repeat(MAX_ID_CHARS + 1)));
    }

    #[test]
    fn an_id_that_starts_with_a_dash_stays_the_value_of_the_option() {
        assert_eq!(vault_args(&["item", "list"], "--output").unwrap(), ["item", "list", "--share-id=--output"]);
    }

    #[test]
    fn a_call_on_an_item_refuses_a_bad_id() {
        assert!(item_args(&["item", "trash"], "x y", "i1").is_err());
        assert!(item_args(&["item", "trash"], "s1", "").is_err());
    }

    #[test]
    fn a_note_template_holds_the_title_and_text_as_json() {
        let json = note_template("  Cím ", "egy \"sor\"\nmásik").unwrap();
        let value: serde_json::Value = serde_json::from_str(&json).unwrap();
        assert_eq!(value["title"], "Cím");
        assert_eq!(value["note"], "egy \"sor\"\nmásik");
    }

    #[test]
    fn a_note_needs_a_title_and_a_bearable_length() {
        assert!(note_template("   ", "x").is_err());
        assert!(note_template("t", &"x".repeat(MAX_NOTE_BYTES + 1)).is_err());
    }

    #[test]
    fn a_new_note_goes_to_the_top_of_the_vault_without_a_folder() {
        assert_eq!(create_args("s1", None).unwrap(), ["item", "create", "note", "--share-id=s1", "--from-template", "-"]);
    }

    #[test]
    fn a_new_note_goes_into_the_given_folder() {
        assert_eq!(create_args("s1", Some("f_1-2")).unwrap(), ["item", "create", "note", "--share-id=s1", "--folder-id=f_1-2", "--from-template", "-"]);
        assert!(create_args("s1", Some("a b")).is_err());
    }

    #[test]
    fn an_update_sets_the_title_and_the_text_as_fields() {
        let args = update_args("s1", "i1", " Cím ", "két\nsor = x").unwrap();
        assert_eq!(args, ["item", "update", "--share-id=s1", "--item-id=i1", "--field=title=Cím", "--field=note=két\nsor = x"]);
    }

    #[test]
    fn an_update_needs_a_title_and_a_valid_item_id() {
        assert!(update_args("s1", "i1", " ", "x").is_err());
        assert!(update_args("s1", "bad id", "t", "x").is_err());
    }

    #[test]
    fn an_update_text_over_the_limit_of_the_system_is_refused() {
        assert!(update_args("s1", "i1", "t", &"x".repeat(if cfg!(windows) { 32_000 } else { 128 * 1024 })).is_err());
    }

    #[cfg(not(windows))]
    #[test]
    fn a_text_too_long_for_windows_is_accepted_elsewhere() {
        assert!(update_args("s1", "i1", "t", &"x".repeat(120_000)).is_ok());
    }

    #[test]
    fn an_update_of_a_long_accented_text_within_the_limit_is_accepted() {
        assert!(update_args("s1", "i1", "t", &"á".repeat(30_000)).is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn quotes_count_twice_on_the_command_line() {
        assert!(update_args("s1", "i1", "t", &"\"".repeat(20_000)).is_err());
    }

    #[test]
    fn a_new_field_has_its_type_and_its_name() {
        let args = field_args("s1", "i1", "hidden", "Wifi jelszó", "a=b").unwrap();
        assert_eq!(args, ["item", "update", "--share-id=s1", "--item-id=i1", "--field-type=hidden", "--field=Wifi jelszó=a=b"]);
    }

    #[test]
    fn a_field_cannot_overwrite_the_note_itself() {
        assert!(field_args("s1", "i1", "text", "Title", "x").is_err());
        assert!(field_args("s1", "i1", "text", "note", "x").is_err());
        assert!(field_args("s1", "i1", "text", "a=b", "x").is_err());
    }

    fn field(kind: &str, name: &str, value: &str) -> Field {
        Field { kind: kind.into(), name: name.into(), value: value.into() }
    }

    const VIEW: &str = r#"{"item":{"state":"Active","folder_id":"f1","content":{"title":"T","note":"n","custom_icon":null,"platform_specific":null,"extra_fields":[
        {"name":"Pin","content":{"Hidden":"12"}},{"name":"Code","content":{"Totp":"ABC"}},{"name":"Empty","content":{"Text":""}}]}},"attachments":[]}"#;

    #[test]
    fn a_note_made_again_without_a_field_keeps_the_rest() {
        let Remade { template, folder, files } = remade_note(VIEW, &field("totp", "Code", "ABC"), None).unwrap();
        let fields = json!([{ "kind": "hidden", "title": "Pin", "value": "12" }, { "kind": "text", "title": "Empty", "value": "" }]);
        assert_eq!(serde_json::from_str::<Value>(&template).unwrap(), json!({ "title": "T", "note": "n", "extra_fields": fields }));
        assert_eq!(folder.as_deref(), Some("f1"));
        assert!(files.is_empty());
    }

    #[test]
    fn a_note_made_again_takes_its_files_with_it() {
        let view = VIEW.replace(r#""attachments":[]"#, r#""attachments":[{"id":"a1","content":{"name":"Lease.pdf"}},{"id":"a2","content":{"name":"b.txt"}}]"#);
        let files = remade_note(&view, &field("hidden", "Pin", "12"), None).unwrap().files;
        assert_eq!(files, [("a1".to_string(), "Lease.pdf".to_string()), ("a2".to_string(), "b.txt".to_string())]);
    }

    #[test]
    fn a_changed_field_keeps_its_place_and_its_type() {
        let Remade { template, .. } = remade_note(VIEW, &field("hidden", "Pin", "12"), Some(&field("text", " Door ", "34"))).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&template).unwrap()["extra_fields"][0], json!({ "kind": "hidden", "title": "Door", "value": "34" }));
    }

    #[test]
    fn a_note_a_template_cannot_hold_is_not_made_again() {
        let pin = field("hidden", "Pin", "12");
        assert!(remade_note(&VIEW.replace(r#""attachments":[]"#, r#""attachments":[{"id":"a"}]"#), &pin, None).is_err());
        assert!(remade_note(&VIEW.replace(r#"{"Totp":"ABC"}"#, r#"{"Timestamp":5}"#), &pin, None).is_err());
        assert!(remade_note(&VIEW.replace("Active", "Trashed"), &pin, None).is_err());
        assert!(remade_note(VIEW, &field("hidden", "Pin", "changed"), None).is_err());
        assert!(remade_note(VIEW, &pin, Some(&field("hidden", "note", "x"))).is_err());
    }

    #[test]
    fn an_unknown_field_type_is_refused() {
        assert!(field_args("s1", "i1", "timestamp", "a", "x").is_err());
    }

    #[test]
    fn a_note_moves_to_a_folder_or_to_the_top() {
        assert_eq!(move_args("s1", "i1", Some("f1")).unwrap(), ["item", "move", "--from-share-id=s1", "--item-id=i1", "--to-folder-id=f1"]);
        assert_eq!(move_args("s1", "i1", None).unwrap(), ["item", "move", "--from-share-id=s1", "--item-id=i1", "--to-share-root"]);
    }

    #[test]
    fn a_folder_is_made_at_the_top_or_in_another() {
        assert_eq!(create_folder_args("s1", None, " Levesek ").unwrap(), ["folder", "create", "--share-id=s1", "--name=Levesek"]);
        assert_eq!(create_folder_args("s1", Some("f1"), "Levesek").unwrap(), ["folder", "create", "--share-id=s1", "--name=Levesek", "--parent-id=f1"]);
    }

    #[test]
    fn a_folder_moves_into_another_or_to_the_top() {
        assert_eq!(move_folder_args("s1", "f1", Some("f2")).unwrap(), ["folder", "move", "--share-id=s1", "--folder-id=f1", "--parent-folder-id=f2"]);
        assert_eq!(move_folder_args("s1", "f1", None).unwrap(), ["folder", "move", "--share-id=s1", "--folder-id=f1"]);
        assert!(move_folder_args("s1", "f1", Some("a b")).is_err());
    }

    #[test]
    fn a_vault_or_a_folder_needs_a_name() {
        assert!(create_vault_args("  ").is_err());
        assert!(rename_folder_args("s1", "f1", "").is_err());
    }

    #[test]
    fn a_file_is_attached_under_the_given_name() {
        let args = upload_args("s1", "i1", Path::new("C:/a/scan0001.pdf"), "Lease.pdf").unwrap();
        assert_eq!(args, ["item", "attachment", "upload", "--share-id=s1", "--item-id=i1", "--name=Lease.pdf", "--file=C:/a/scan0001.pdf"]);
        assert!(upload_args("s1", "i1", Path::new("a.pdf"), " ").is_err());
    }

    #[cfg(not(target_os = "android"))]
    #[test]
    fn the_own_cli_comes_before_the_packed_one() {
        let here = std::env::current_exe().unwrap();
        let missing = here.with_file_name("no-such-program");
        assert_eq!(first_there([Some(here.clone()), Some(missing.clone())]), Some(here.clone()));
        assert_eq!(first_there([Some(missing.clone()), Some(here.clone())]), Some(here));
        assert_eq!(first_there([None, Some(missing)]), None);
    }

    #[cfg(windows)]
    #[test]
    fn the_cli_runs_without_telemetry() {
        let command = program().unwrap();
        assert!(command.get_envs().any(|(name, value)| name == "PROTON_PASS_DISABLE_TELEMETRY" && value.is_some()));
    }

    #[test]
    fn a_program_that_does_not_end_is_stopped() {
        let (program, args): (_, &[_]) = if cfg!(windows) { ("ping", &["-n", "30", "127.0.0.1"]) } else { ("sleep", &["30"]) };
        let mut child = Command::new(program).args(args).stdout(Stdio::null()).spawn().unwrap();
        assert!(wait(&mut child, Duration::from_millis(50), || false).unwrap().is_none());
        assert!(child.try_wait().unwrap().is_some());
    }

    fn listed(stdout: &str, stderr: &str) -> CliResult {
        CliResult { ok: true, stdout: stdout.into(), stderr: stderr.into() }
    }

    #[test]
    fn a_folder_with_an_item_or_a_subfolder_is_not_empty() {
        let list = &listed(r#"{"items":[{"id":"i1","folder_id":"f1"},{"id":"i2"}],"folders":[{"folder_id":"f1","parent_id":null},{"folder_id":"f2","parent_id":null},{"folder_id":"f3","parent_id":"f2"}]}"#, "");
        assert!(!folder_is_empty(list, "f1").unwrap());
        assert!(!folder_is_empty(list, "f2").unwrap());
        assert!(folder_is_empty(list, "f3").unwrap());
    }

    #[test]
    fn a_folder_counts_as_not_checked_when_the_list_has_no_folders() {
        assert!(folder_is_empty(&listed(r#"{"items":[]}"#, ""), "f1").is_err());
    }

    #[test]
    fn a_folder_counts_as_not_checked_when_the_list_is_not_whole() {
        let list = listed(r#"{"items":[],"folders":[{"folder_id":"f1","parent_id":null}]}"#, "ERROR Error getting item key for item i1: no key");
        assert!(folder_is_empty(&list, "f1").is_err());
    }
}
