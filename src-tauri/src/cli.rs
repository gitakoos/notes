//! The Proton Pass CLI: where it is, the fixed argument lists it is called with, and running it.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::{Read, Write};
#[cfg(not(target_os = "android"))]
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Mutex, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

#[cfg(not(target_os = "android"))]
use crate::pages::open_sign_in;
#[cfg(target_os = "linux")]
use crate::linux::cli_settings;
#[cfg(target_os = "android")]
use crate::phone::{cli_settings, open_sign_in};

const MAX_TITLE_CHARS: usize = 500;
const MAX_NOTE_BYTES: usize = 1_000_000;
const MAX_FIELD_BYTES: usize = 100_000;
/// How many notes one import may make (`MAX_IMPORTED_NOTES` in the CLI).
const MAX_IMPORTED_NOTES: usize = 100;
const MAX_ID_CHARS: usize = 200;
const MAX_NEW_FIELDS: usize = 200;
const POLL: Duration = Duration::from_millis(15);

/// The CLI asks for no newer version and sends no usage events. Its warnings tell what it left out of a list.
const SETTINGS: [(&str, &str); 3] = [("PROTON_PASS_NO_UPDATE_CHECK", "1"), ("PROTON_PASS_DISABLE_TELEMETRY", "1"), ("PASS_LOG_LEVEL", "warn")];
/// What the user may have set for scripts: a sign-in with a token instead of the browser, another server, another place for the key of the session, and the log of every request.
const NOT_FOR_THE_APP: [&str; 5] = ["PROTON_PASS_PERSONAL_ACCESS_TOKEN", "PROTON_PASS_ENVIRONMENT", "PROTON_PASS_KEY_PROVIDER", "PROTON_PASS_ENCRYPTION_KEY", "MUON_LOG_LEVEL"];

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

/// `PASS_CLI_PATH`, or the one that comes with the app. It has commands Proton's own does not know, so no other one is looked for.
#[cfg(not(target_os = "android"))]
fn cli_path() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("PASS_CLI_PATH") {
        return Ok(path.into());
    }
    let app = std::env::current_exe().map_err(|e| e.to_string())?;
    let folder = app.parent().ok_or("invalid path")?;
    Ok(if cfg!(windows) { folder.join("pass-cli").join("notes-pass.exe") } else { folder.join("notes-pass") })
}

/// A session of its own, so signing out here leaves the user's own `pass-cli` signed in. The CLI keeps the key of it in Windows' credential store.
#[cfg(windows)]
fn cli_settings() -> Result<Vec<(&'static str, String)>, String> {
    let session = crate::storage::own_folder()?.join("session");
    std::fs::create_dir_all(&session).map_err(|e| e.to_string())?;
    Ok(vec![("PROTON_PASS_SESSION_DIR", session.to_str().ok_or("invalid path")?.to_string())])
}

/// The CLI, ready to be given its arguments.
#[cfg(not(target_os = "android"))]
fn program() -> Result<Command, String> {
    let mut command = Command::new(cli_path()?);
    prepare(&mut command);
    command.envs(cli_settings()?);
    Ok(command)
}

/// The CLI that comes with the app; what it keeps is encrypted with a key of the phone.
#[cfg(target_os = "android")]
fn program() -> Result<Command, String> {
    let mut command = Command::new(crate::phone::cli_path()?);
    prepare(&mut command);
    command.envs(cli_settings()?);
    Ok(command)
}

/// Where the CLI keeps the session of the app.
pub fn session_folder() -> Option<std::path::PathBuf> {
    cli_settings().ok()?.into_iter().find(|(name, _)| *name == "PROTON_PASS_SESSION_DIR").map(|(_, folder)| folder.into())
}

/// Deletes what is left of the session after a sign-out: on Windows the CLI cannot delete the database it has open itself.
pub fn forget_session() -> Result<(), String> {
    for (name, folder) in cli_settings()? {
        if name == "PROTON_PASS_SESSION_DIR" {
            // (the key of it is gone, so what cannot be deleted cannot be read either)
            let _ = std::fs::remove_dir_all(folder);
        }
    }
    Ok(())
}

#[cfg(windows)]
pub fn quiet(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
}

#[cfg(not(windows))]
pub fn quiet(_command: &mut Command) {}

/// Reads all of a pipe beside the program, so a long output cannot block it.
fn read_all(pipe: impl Read + Send + 'static) -> JoinHandle<Vec<u8>> {
    thread::spawn(move || read_bytes(pipe))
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
    let started = Instant::now();
    let result = run_quietly(&args, stdin, limit);
    crate::log::called(&args, started, &result);
    result
}

/// What goes to the standard input of the CLI, written beside it so that one that hangs still meets its limit.
pub type Feed = Box<dyn FnOnce(&mut dyn Write) -> Result<(), String> + Send>;

/// Runs the CLI with a file on its standard input, which is never on the disk as it is.
pub fn send_file(args: Vec<String>, feed: Feed, limit: Duration) -> Result<CliResult, String> {
    let started = Instant::now();
    let result = talk(&args, Some(feed), read_bytes, limit).map(|end| end.told(|bytes| String::from_utf8_lossy(&bytes).into_owned()));
    crate::log::called(&args, started, &result);
    result
}

/// Runs a call that answers with a file, and writes that where it is wanted as it comes.
pub fn fetch_file<W: Write + Send + 'static>(args: Vec<String>, mut to: W, limit: Duration) -> Result<W, String> {
    let started = Instant::now();
    let take = move |mut out: ChildStdout| std::io::copy(&mut out, &mut to).map(|_| to).map_err(|e| format!("the file could not be written: {e}"));
    let result = talk(&args, None, take, limit).and_then(|end| match end.out {
        Some(Ok(to)) if end.ok => Ok(to),
        Some(Err(why)) => Err(why),
        _ => Err(end.complaint),
    });
    crate::log::ended("proton", &crate::log::call_name(&args), started, &result);
    result
}

/// Something about the files of a note, as `note files` tells it.
#[derive(Debug, PartialEq)]
pub enum NoteFile {
    /// The line of JSON with all files of the note.
    List(String),
    Read { id: String, bytes: Vec<u8> },
    Failed { id: String, why: String },
}

#[derive(Deserialize)]
struct FileHead {
    id: String,
    size: Option<u64>,
    error: Option<String>,
}

/// Takes the answer of `note files` apart, and hands every part on as it comes.
fn take_files(out: impl Read, most: u64, mut each: impl FnMut(NoteFile) -> Result<(), String>) -> Result<(), String> {
    use std::io::{BufRead, BufReader};
    let mut out = BufReader::new(out);
    let mut line = String::new();
    let mut is_first = true;
    while out.read_line(&mut line).map_err(|e| e.to_string())? > 0 {
        let text = std::mem::take(&mut line);
        if std::mem::take(&mut is_first) {
            each(NoteFile::List(text))?;
            continue;
        }
        let head: FileHead = serde_json::from_str(&text).map_err(|_| "unexpected answer")?;
        each(match head {
            FileHead { id, size: Some(size), .. } if size > most => {
                std::io::copy(&mut (&mut out).take(size), &mut std::io::sink()).map_err(|e| e.to_string())?;
                NoteFile::Failed { id, why: "the file is too big to show".into() }
            }
            FileHead { id, size: Some(size), .. } => {
                let mut bytes = Vec::new();
                (&mut out).take(size).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
                if bytes.len() as u64 != size {
                    return Err("the file did not come whole".into());
                }
                NoteFile::Read { id, bytes }
            }
            FileHead { id, error, .. } => NoteFile::Failed { id, why: error.unwrap_or_default() },
        })?;
    }
    Ok(())
}

/// Lists the files of a note and reads the wanted ones of them with one call.
pub fn read_files(share_id: &str, item_id: &str, wanted: &WantedFiles, most: u64, limit: Duration, each: impl FnMut(NoteFile) -> Result<(), String> + Send + 'static) -> Result<(), String> {
    let args = item_args(&["note", "files"], share_id, item_id)?;
    let line = wanted.line()?;
    let started = Instant::now();
    let feed: Feed = Box::new(move |pipe| pipe.write_all(line.as_bytes()).map_err(|e| e.to_string()));
    let result = talk(&args, Some(feed), move |out| take_files(out, most, each), limit).and_then(|end| match end.out {
        Some(Ok(())) if end.ok => Ok(()),
        Some(Err(why)) if end.ok => Err(why),
        _ => Err(end.complaint),
    });
    crate::log::ended("proton", &crate::log::call_name(&args), started, &result);
    result
}

/// How a call ended: what was made of its output, unless it was stopped, and what it complained of.
struct End<T> {
    ok: bool,
    out: Option<T>,
    complaint: String,
}

impl<T> End<T> {
    fn told(self, words: impl FnOnce(T) -> String) -> CliResult {
        CliResult { ok: self.ok, stdout: self.out.map(words).unwrap_or_default(), stderr: self.complaint }
    }
}

fn read_bytes(mut out: impl Read) -> Vec<u8> {
    let mut bytes = Vec::new();
    let _ = out.read_to_end(&mut bytes);
    bytes
}

/// Reads an item and sends what `change` makes of it, with no other call of the app between the two. Without a change only the first runs.
#[cfg(target_os = "android")]
pub fn read_and_change(view: Vec<String>, limit: Duration, change: impl FnOnce(CliResult) -> Result<Option<(Vec<String>, String)>, String>) -> Result<Option<CliResult>, String> {
    let _turn = ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner);
    let told = |args: Vec<String>, feed: Option<Feed>| {
        let started = Instant::now();
        let result = talk_in_turn(&args, feed, read_bytes, limit).map(|end| end.told(|bytes| String::from_utf8_lossy(&bytes).into_owned()));
        crate::log::called(&args, started, &result);
        result
    };
    let Some((args, words)) = change(told(view, None)?)? else { return Ok(None) };
    told(args, Some(Box::new(move |pipe| pipe.write_all(words.as_bytes()).map_err(|e| e.to_string())))).map(Some)
}

fn run_quietly(args: &[String], stdin: Option<String>, limit: Duration) -> Result<CliResult, String> {
    let feed = stdin.map(|text| -> Feed { Box::new(move |pipe| pipe.write_all(text.as_bytes()).map_err(|e| e.to_string())) });
    Ok(talk(args, feed, read_bytes, limit)?.told(|bytes| String::from_utf8_lossy(&bytes).into_owned()))
}

fn talk<T: Send + 'static>(args: &[String], feed: Option<Feed>, take: impl FnOnce(ChildStdout) -> T + Send + 'static, limit: Duration) -> Result<End<T>, String> {
    #[cfg(target_os = "android")]
    let _turn = ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner);
    talk_in_turn(args, feed, take, limit)
}

fn talk_in_turn<T: Send + 'static>(args: &[String], feed: Option<Feed>, take: impl FnOnce(ChildStdout) -> T + Send + 'static, limit: Duration) -> Result<End<T>, String> {
    let _call = Call::start()?;
    let mut command = program()?;
    command.args(args);
    converse(command, feed, take, limit)
}

fn converse<T: Send + 'static>(mut command: Command, feed: Option<Feed>, take: impl FnOnce(ChildStdout) -> T + Send + 'static, limit: Duration) -> Result<End<T>, String> {
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    command.stdin(if feed.is_some() { Stdio::piped() } else { Stdio::null() });
    quiet(&mut command);
    let mut child = command.spawn().map_err(|e| format!("pass-cli did not start: {e}"))?;
    if let (Some(feed), Some(mut pipe)) = (feed, child.stdin.take()) {
        thread::spawn(move || feed(&mut pipe)); // (what the program did not take shows in how it ends)
    }
    let stdout = child.stdout.take().ok_or("no output")?;
    let out = thread::spawn(move || take(stdout));
    let stderr = read_all(child.stderr.take().ok_or("no output")?);
    let Some(status) = wait(&mut child, limit, || false)? else {
        return Ok(End { ok: false, out: None, complaint: "Error: timed out".into() });
    };
    Ok(End { ok: status.success(), out: out.join().ok(), complaint: String::from_utf8_lossy(&stderr.join().unwrap_or_default()).into_owned() })
}

/// What the CLI says of a session whose sign-in never ended. It leaves it there, and refuses the next sign-in because of it.
fn is_half_signed_in(complaint: &str) -> bool {
    complaint.contains("If no login is in progress")
}

/// Who is signed in; a sign-in that never ended is cleaned away. No other sign-in can be on its way during a call.
pub fn account(limit: Duration) -> Result<CliResult, String> {
    let result = run(strings(&["info", "--output", "json"]), None, limit)?;
    if is_half_signed_in(&result.stderr) {
        run(strings(&["logout"]), None, limit)?;
    }
    Ok(result)
}

/// The address of the sign-in page in a line the CLI prints, if it is there.
fn sign_in_page(line: &str) -> Option<&str> {
    line.split_whitespace().find(|word| word.starts_with("https://account.proton.me/"))
}

/// The line with which the CLI asks for the extra password of Proton Pass, each time anew after a wrong one.
const EXTRA_PASSWORD_WANTED: &str = "Extra password needed";
const MAX_PASSWORD_BYTES: usize = 10_000;

/// Where the sign-in that waits for the extra password takes it.
static EXTRA_PASSWORD: Mutex<Option<ChildStdin>> = Mutex::new(None);

fn put_extra_password(pipe: Option<ChildStdin>) {
    *EXTRA_PASSWORD.lock().unwrap_or_else(PoisonError::into_inner) = pipe;
}

fn password_line(password: &str) -> Result<String, String> {
    if password.is_empty() || password.len() > MAX_PASSWORD_BYTES || password.contains(['\r', '\n']) {
        return Err("invalid password".into());
    }
    Ok(format!("{password}\n"))
}

/// Gives the extra password to the sign-in that asked for it, through its standard input. It is kept and logged nowhere.
pub fn give_extra_password(password: &str) -> Result<(), String> {
    let line = password_line(password)?;
    let mut pipe = EXTRA_PASSWORD.lock().unwrap_or_else(PoisonError::into_inner);
    let pipe = pipe.as_mut().ok_or("the sign-in stopped")?;
    pipe.write_all(line.as_bytes()).and_then(|()| pipe.flush()).map_err(|_| "the sign-in stopped".into())
}

/// Ends the sign-in that is waiting for the browser or for the extra password.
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

/// The web sign-in: the CLI only prints the address of the page, which is opened for it here, and waits. `on_extra_password` is called when it asks for the extra password.
pub fn sign_in(limit: Duration, on_extra_password: impl Fn() + Send + 'static) -> Result<bool, String> {
    SIGN_IN_GIVEN_UP.store(false, Ordering::Relaxed);
    let Some(_turn) = SignIn::start()? else {
        return Ok(false);
    };
    let mut command = program()?;
    command.arg("login");
    let result = sign_in_with(command, limit, on_extra_password);
    #[cfg(target_os = "android")]
    crate::phone::sign_in_over()?;
    result
}

fn sign_in_with(mut command: Command, limit: Duration, on_extra_password: impl Fn() + Send + 'static) -> Result<bool, String> {
    use std::io::{BufRead, BufReader};
    command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    quiet(&mut command);
    let mut child = command.spawn().map_err(|e| format!("pass-cli did not start: {e}"))?;
    put_extra_password(child.stdin.take());
    let lines = BufReader::new(child.stdout.take().ok_or("no output")?).lines();
    let reader = thread::spawn(move || {
        let mut opened = Ok(());
        for line in lines.map_while(Result::ok) {
            if line == EXTRA_PASSWORD_WANTED {
                on_extra_password();
            }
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
    put_extra_password(None);
    reader.join().map_err(|_| "the sign-in stopped")??;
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

fn check_note(note: &str) -> Result<&str, String> {
    if note.len() > MAX_NOTE_BYTES { Err("the note is too long".into()) } else { Ok(note) }
}

/// The title and the text of a note, as a new note and a changed one take them through the standard input.
pub fn note_words(title: &str, note: &str) -> Result<String, String> {
    Ok(json!({ "title": check_title(title)?, "note": check_note(note)? }).to_string())
}

/// The items beside notes that the page can ask for.
#[derive(Deserialize, Serialize, Clone, Copy)]
#[serde(rename_all = "kebab-case")]
pub enum ItemKind {
    Custom,
    SshKey,
    Wifi,
}

impl ItemKind {
    const fn word(self) -> &'static str {
        match self {
            Self::Custom => "custom",
            Self::SshKey => "ssh-key",
            Self::Wifi => "wifi",
        }
    }
}

/// Every active note of a vault with its text, and the items of these kinds. No other item is asked for.
pub fn list_args(share_id: &str, kinds: &[ItemKind]) -> Args {
    let types: Vec<&str> = std::iter::once("note").chain(kinds.iter().map(|kind| kind.word())).collect();
    let mut args = vault_args(&["item", "list"], share_id)?;
    args.push(format!("--filter-type={}", types.join(",")));
    args.extend(strings(&["--filter-state", "active", "--show-secrets", "--output", "json"]));
    Ok(args)
}

/// One field of an item as the page knows it.
#[derive(Deserialize, Serialize)]
pub struct Field {
    kind: String,
    name: String,
    value: String,
    /// Where it stands when it is not an extra field: `s0` is the first section.
    #[serde(default, skip_serializing)]
    place: Option<String>,
}

fn valid_place(place: &str) -> bool {
    ["ssid", "password", "public-key", "private-key"].contains(&place) || place.strip_prefix('s').is_some_and(|number| number.len() <= 3 && number.parse::<u16>().is_ok())
}

fn check_field(field: &Field) -> Result<(), String> {
    check_title(&field.name)?;
    let is_known = match field.kind.as_str() {
        "text" | "hidden" | "totp" => true,
        "timestamp" => field.value.parse::<i64>().is_ok(),
        _ => false,
    };
    if is_known && field.value.len() <= MAX_FIELD_BYTES && field.place.as_deref().is_none_or(valid_place) { Ok(()) } else { Err("invalid field type".into()) }
}

/// The change of one field: a new one without `from`, a deleted one without `to`. It stays in its place.
pub fn field_words(from: Option<&Field>, to: Option<&Field>) -> Result<String, String> {
    let place = from.or(to).ok_or("no field")?.place.as_deref();
    if let Some(to) = to {
        check_field(to)?;
        if to.place.as_deref() != place {
            return Err("invalid place of a field".into());
        }
    }
    if place.is_some_and(|place| !valid_place(place)) {
        return Err("invalid place of a field".into());
    }
    Ok(json!({ "place": place, "from": from, "to": to }).to_string())
}

/// A new item of another kind than a note, with the fields it starts with.
pub fn item_words(kind: ItemKind, folder_id: Option<&str>, title: &str, note: &str, fields: &[Field]) -> Result<String, String> {
    fields.iter().try_for_each(check_field)?;
    if fields.len() > MAX_NEW_FIELDS || fields.iter().any(|field| field.place.is_some()) {
        return Err("invalid fields".into());
    }
    if folder_id.is_some_and(|id| !valid_id(id)) {
        return Err("invalid folder-id".into());
    }
    Ok(json!([{ "kind": kind, "folder_id": folder_id, "title": check_title(title)?, "note": check_note(note)?, "fields": fields }]).to_string())
}

/// A note that comes from a file, with the dates of the file in Unix seconds.
#[derive(Deserialize, Serialize)]
pub struct ImportedNote {
    title: String,
    note: String,
    #[serde(rename(deserialize = "folderId"))]
    folder_id: Option<String>,
    created: Option<u64>,
    modified: Option<u64>,
}

pub fn import_words(notes: &[ImportedNote]) -> Result<String, String> {
    if notes.is_empty() || notes.len() > MAX_IMPORTED_NOTES {
        return Err("invalid number of notes".into());
    }
    for note in notes {
        check_title(&note.title)?;
        check_note(&note.note)?;
        if note.folder_id.as_deref().is_some_and(|id| !valid_id(id)) {
            return Err("invalid folder-id".into());
        }
    }
    serde_json::to_string(notes).map_err(|e| e.to_string())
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

/// A new name, icon or colour of a vault; the icon and the colour are Proton's numbers for them.
pub fn change_vault_args(share_id: &str, name: Option<&str>, icon: Option<u8>, color: Option<u8>) -> Args {
    let mut args = vault_args(&["vault", "update"], share_id)?;
    if let Some(name) = name {
        args.push(name_arg(name)?);
    }
    for (flag, number, most) in [("icon", icon, 30), ("color", color, 10)] {
        match number {
            Some(number) if (1..=most).contains(&number) => args.push(format!("--{flag}={number}")),
            Some(_) => return Err(format!("no such {flag}")),
            None => {}
        }
    }
    if args.len() == 3 {
        return Err("nothing to change".into());
    }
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

pub fn file_args(share_id: &str, item_id: &str, attachment_id: &str) -> Args {
    let mut args = item_args(&["note", "file"], share_id, item_id)?;
    args.push(id_arg("attachment-id", attachment_id)?);
    Ok(args)
}

pub fn detach_args(share_id: &str, item_id: &str, attachment_id: &str) -> Args {
    let mut args = item_args(&["note", "detach"], share_id, item_id)?;
    args.push(id_arg("attachment-id", attachment_id)?);
    Ok(args)
}

/// How long a link to an item may live, in seconds: Proton takes an hour to 30 days.
const LINK_SECONDS: std::ops::RangeInclusive<u64> = 3_600..=2_592_000;
const MAX_LINK_READS: u32 = 1_000;
const MAX_EMAIL_CHARS: usize = 254;

#[derive(serde::Deserialize, serde::Serialize, Clone, Copy)]
#[serde(rename_all = "kebab-case")]
pub enum Role {
    Viewer,
    Editor,
}

/// A new link, as `note link` reads it.
pub fn link_words(expires_in: u64, max_reads: Option<u32>) -> Result<String, String> {
    if !LINK_SECONDS.contains(&expires_in) || max_reads.is_some_and(|reads| reads == 0 || reads > MAX_LINK_READS) {
        return Err("invalid link".into());
    }
    Ok(json!({ "expires_in": expires_in, "max_reads": max_reads }).to_string())
}

/// Somebody to share an item with, as `note invite` reads it.
pub fn invite_words(email: &str, role: Role) -> Result<String, String> {
    let is_plain = !email.chars().any(|c| c.is_whitespace() || c.is_control());
    let has_parts = email.split_once('@').is_some_and(|(name, host)| !name.is_empty() && !host.is_empty() && !host.contains('@'));
    if !is_plain || !has_parts || email.chars().count() > MAX_EMAIL_CHARS {
        return Err("invalid email address".into());
    }
    Ok(json!({ "email": email, "role": role }).to_string())
}

pub fn unlink_args(share_id: &str, item_id: &str, link_id: &str) -> Args {
    let mut args = item_args(&["note", "unlink"], share_id, item_id)?;
    args.push(id_arg("link-id", link_id)?);
    Ok(args)
}

/// `is_new` for somebody who has no Proton account yet.
pub fn uninvite_args(share_id: &str, item_id: &str, invite_id: &str, is_new: bool) -> Args {
    let mut args = item_args(&["note", "uninvite"], share_id, item_id)?;
    args.push(id_arg("invite-id", invite_id)?);
    if is_new {
        args.push("--new-user".into());
    }
    Ok(args)
}

pub fn expel_args(share_id: &str, member_share_id: &str) -> Args {
    let mut args = vault_args(&["item", "member", "remove"], share_id)?;
    args.push(id_arg("member-share-id", member_share_id)?);
    Ok(args)
}

/// Attaches a file under a name of its own.
pub fn attach_args(share_id: &str, item_id: &str, name: &str, size: u64) -> Args {
    let mut args = item_args(&["note", "attach"], share_id, item_id)?;
    args.push(name_arg(name)?);
    args.push(format!("--size={size}"));
    Ok(args)
}

const MAX_FILES_AT_ONCE: usize = 50;
const MAX_WANTED_FILES: usize = 1_000;
/// A picture a text names is read without asking for it only up to this size.
const MAX_NAMED_BYTES: u64 = 30_000_000;

/// The files of a note the window wants: by their ids, or by the names a text has.
pub struct WantedFiles {
    pub ids: Vec<String>,
    pub names: Vec<String>,
}

impl WantedFiles {
    fn line(&self) -> Result<String, String> {
        if self.ids.len() + self.names.len() > MAX_WANTED_FILES {
            return Err("invalid number of files".into());
        }
        if !self.ids.iter().all(|id| valid_id(id)) {
            return Err("invalid attachment-id".into());
        }
        Ok(json!({ "ids": self.ids, "names": self.names, "max_named_size": MAX_NAMED_BYTES }).to_string())
    }
}

/// A file that is attached together with others: the note it goes to, its name there and its size.
pub struct FileToAttach {
    pub item_id: String,
    pub name: String,
    pub size: u64,
}

/// The line that tells the CLI which files follow; the ones of a note that stand together go to it in one go.
pub fn files_words(files: &[FileToAttach]) -> Result<String, String> {
    #[derive(Serialize)]
    struct File<'a> {
        name: &'a str,
        size: u64,
    }
    #[derive(Serialize)]
    struct Note<'a> {
        item_id: &'a str,
        files: Vec<File<'a>>,
    }
    if files.is_empty() || files.len() > MAX_FILES_AT_ONCE {
        return Err("invalid number of files".into());
    }
    let mut notes: Vec<Note> = Vec::new();
    for FileToAttach { item_id, name, size } in files {
        if !valid_id(item_id) {
            return Err("invalid item-id".into());
        }
        name_arg(name)?;
        let file = File { name: name.trim(), size: *size };
        match notes.last_mut() {
            Some(note) if note.item_id == item_id => note.files.push(file),
            _ => notes.push(Note { item_id, files: vec![file] }),
        }
    }
    serde_json::to_string(&notes).map(|line| line + "\n").map_err(|e| e.to_string())
}

const NOT_EMPTY: &str = "the folder is not empty";

/// The items of a folder that are in the trash, from the answer of `item list --output json`; an error when anything else is in it,
/// of any item type. When the CLI complains beside a list it left out what it could not open, so nobody knows.
pub fn trashed_in(list: &CliResult, folder_id: &str) -> Result<Vec<String>, String> {
    if !list.stderr.trim().is_empty() {
        return Err("the folder could not be checked".into());
    }
    let data: Value = serde_json::from_str(&list.stdout).map_err(|e| e.to_string())?;
    let items = data["items"].as_array().ok_or("unexpected answer")?;
    let folders = data["folders"].as_array().ok_or("unexpected answer")?;
    if folders.iter().any(|folder| folder["parent_id"] == folder_id) {
        return Err(NOT_EMPTY.into());
    }
    let here = items.iter().filter(|item| item["folder_id"] == folder_id);
    here.map(|item| if item["state"] == "Trashed" { Ok(item["id"].as_str().ok_or("unexpected answer")?.to_string()) } else { Err(NOT_EMPTY.into()) }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A program that answers with what it is given.
    fn echo() -> Command {
        if cfg!(windows) {
            let mut command = Command::new("powershell");
            command.args(["-NoProfile", "-Command", "[Console]::OpenStandardInput().CopyTo([Console]::OpenStandardOutput())"]);
            command
        } else {
            Command::new("cat")
        }
    }

    #[test]
    fn the_files_of_a_note_come_one_after_the_other() {
        let answer = b"{\"attachments\":[]}\n{\"id\":\"f1\",\"size\":3}\na\nb{\"id\":\"f2\",\"error\":\"gone\"}\n{\"id\":\"f3\",\"size\":5}\n12345{\"id\":\"f4\",\"size\":0}\n";
        let mut found = Vec::new();
        take_files(answer.as_slice(), 4, |file| { found.push(file); Ok(()) }).unwrap();
        assert_eq!(
            found,
            [
                NoteFile::List("{\"attachments\":[]}\n".into()),
                NoteFile::Read { id: "f1".into(), bytes: b"a\nb".to_vec() },
                NoteFile::Failed { id: "f2".into(), why: "gone".into() },
                NoteFile::Failed { id: "f3".into(), why: "the file is too big to show".into() },
                NoteFile::Read { id: "f4".into(), bytes: vec![] },
            ]
        );
    }

    #[test]
    fn a_file_that_breaks_off_is_no_file() {
        let answer = b"{}\n{\"id\":\"f1\",\"size\":3}\nab";
        let mut count = 0;
        assert!(take_files(answer.as_slice(), 10, |_| { count += 1; Ok(()) }).is_err());
        assert_eq!(count, 1);
    }

    #[test]
    fn wanted_files_are_named_by_valid_ids() {
        let wanted = |id: &str| WantedFiles { ids: vec![id.into()], names: vec!["a b.png".into()] }.line();
        assert_eq!(wanted("f1").unwrap(), r#"{"ids":["f1"],"max_named_size":30000000,"names":["a b.png"]}"#);
        assert!(wanted("--x y").is_err());
    }

    #[test]
    fn a_big_file_goes_through_the_pipes_as_it_is() {
        let bytes: Vec<u8> = (0..5_000_000_u32).map(|at| (at % 251) as u8).collect();
        let sent = bytes.clone();
        let feed: Feed = Box::new(move |pipe| pipe.write_all(&sent).map_err(|e| e.to_string()));
        let end = converse(echo(), Some(feed), read_bytes, Duration::from_secs(60)).unwrap();
        assert!(end.ok);
        assert!(end.out.unwrap() == bytes);
    }

    #[test]
    fn a_program_that_never_ends_is_stopped() {
        let feed: Feed = Box::new(|_| {
            thread::sleep(Duration::from_secs(5));
            Ok(())
        });
        let started = Instant::now();
        let end = converse(echo(), Some(feed), read_bytes, Duration::from_secs(1)).unwrap();
        assert!(!end.ok && started.elapsed() < Duration::from_secs(4));
    }

    /// The tests that touch the state of the one sign-in take turns.
    static ONE_SIGN_IN: Mutex<()> = Mutex::new(());

    #[test]
    fn no_call_runs_during_a_sign_in_and_a_sign_in_waits_for_the_calls() {
        let _turn = ONE_SIGN_IN.lock().unwrap_or_else(PoisonError::into_inner);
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
    fn a_link_lives_from_an_hour_to_thirty_days() {
        assert_eq!(link_words(3_600, None).unwrap(), r#"{"expires_in":3600,"max_reads":null}"#);
        assert!(link_words(2_592_000, Some(1)).is_ok());
        assert!(link_words(3_599, None).is_err());
        assert!(link_words(2_592_001, None).is_err());
        assert!(link_words(3_600, Some(0)).is_err());
    }

    #[test]
    fn only_an_email_address_can_be_invited() {
        assert_eq!(invite_words("a@example.com", Role::Viewer).unwrap(), r#"{"email":"a@example.com","role":"viewer"}"#);
        for wrong in ["", "a", "@example.com", "a@", "a@b@c", "a b@example.com", "a@example.com\n"] {
            assert!(invite_words(wrong, Role::Editor).is_err(), "{wrong}");
        }
    }

    #[test]
    fn the_ids_of_a_share_cannot_be_options() {
        assert_eq!(uninvite_args("s", "i", "-n", true).unwrap().last().unwrap(), "--new-user");
        assert!(unlink_args("s", "i", "a b").is_err());
        assert!(expel_args("s", "--help me").is_err());
        assert_eq!(expel_args("s", "m").unwrap(), ["item", "member", "remove", "--share-id=s", "--member-share-id=m"]);
    }

    #[test]
    fn only_protons_own_address_counts_as_the_sign_in_page() {
        assert_eq!(sign_in_page("Open https://account.proton.me/desktop/login#payload=x now"), Some("https://account.proton.me/desktop/login#payload=x"));
        assert_eq!(sign_in_page("https://account.proton.me.example.com/login"), None);
        assert_eq!(sign_in_page("Waiting for authentication to complete..."), None);
    }

    #[test]
    fn a_sign_in_that_never_ended_is_known_from_having_none() {
        assert!(is_half_signed_in("Error: This operation requires an authenticated client. If no login is in progress, run 'pass-cli logout' and log in again"));
        assert!(!is_half_signed_in("Error: This operation requires an authenticated client"));
    }

    #[test]
    fn an_extra_password_is_one_line() {
        assert_eq!(password_line(" a b ").unwrap(), " a b \n");
        assert!(password_line("").is_err());
        assert!(password_line("a\nb").is_err());
        assert!(password_line(&"a".repeat(MAX_PASSWORD_BYTES + 1)).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn a_sign_in_asks_for_the_extra_password_until_it_is_right() {
        let _turn = ONE_SIGN_IN.lock().unwrap_or_else(PoisonError::into_inner);
        let mut command = Command::new("sh");
        command.args(["-c", "for n in 1 2 3; do echo 'Extra password needed'; IFS= read -r given; [ \"$given\" = ' a b ' ] && exit 0; echo 'Incorrect extra password'; done; exit 1"]);
        let (asked, asks) = std::sync::mpsc::channel();
        let answers = thread::spawn(move || {
            asks.recv().unwrap();
            give_extra_password("wrong").unwrap();
            asks.recv().unwrap();
            give_extra_password(" a b ").unwrap();
        });
        assert_eq!(sign_in_with(command, Duration::from_secs(10), move || asked.send(()).unwrap()), Ok(true));
        answers.join().unwrap();
        assert!(give_extra_password("late").is_err());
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
    fn a_note_goes_in_as_json_with_its_text_as_it_is() {
        let value: Value = serde_json::from_str(&note_words("  Cím ", "egy \"sor\"\nmásik").unwrap()).unwrap();
        assert_eq!(value, json!({ "title": "Cím", "note": "egy \"sor\"\nmásik" }));
    }

    #[test]
    fn a_note_needs_a_title_and_a_bearable_length() {
        assert!(note_words("   ", "x").is_err());
        assert!(note_words("t", &"x".repeat(MAX_NOTE_BYTES)).is_ok());
        assert!(note_words("t", &"x".repeat(MAX_NOTE_BYTES + 1)).is_err());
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

    fn field(kind: &str, name: &str, value: &str) -> Field {
        Field { kind: kind.into(), name: name.into(), value: value.into(), place: None }
    }

    #[test]
    fn a_changed_field_goes_in_with_what_it_was() {
        let words = field_words(Some(&field("hidden", "Pin", "12")), Some(&field("hidden", "Door", "34"))).unwrap();
        let value: Value = serde_json::from_str(&words).unwrap();
        assert_eq!(value, json!({ "place": null, "from": { "kind": "hidden", "name": "Pin", "value": "12" }, "to": { "kind": "hidden", "name": "Door", "value": "34" } }));
    }

    #[test]
    fn a_field_of_any_kind_can_be_deleted() {
        let value: Value = serde_json::from_str(&field_words(Some(&field("timestamp", "Day", "5")), None).unwrap()).unwrap();
        assert_eq!(value["to"], Value::Null);
        assert_eq!(value["from"]["kind"], "timestamp");
    }

    #[test]
    fn a_new_field_needs_a_name_and_a_known_kind() {
        assert!(field_words(None, Some(&field("text", " ", "x"))).is_err());
        assert!(field_words(None, Some(&field("timestamp", "a", "x"))).is_err());
        assert!(field_words(None, None).is_err());
    }

    #[test]
    fn a_field_stays_in_its_place() {
        let at = |place: &str| Field { place: Some(place.into()), ..field("hidden", "Key", "1") };
        let value: Value = serde_json::from_str(&field_words(Some(&at("s1")), Some(&at("s1"))).unwrap()).unwrap();
        assert_eq!(value["place"], "s1");
        assert!(field_words(Some(&at("s1")), Some(&at("s2"))).is_err());
        assert!(field_words(Some(&at("title")), None).is_err());
        assert!(field_words(None, Some(&field("timestamp", "Day", "1700000000"))).is_ok());
    }

    #[test]
    fn a_list_has_only_notes_unless_more_is_asked_for() {
        assert_eq!(list_args("s1", &[]).unwrap()[3], "--filter-type=note");
        assert_eq!(list_args("s1", &[ItemKind::Custom, ItemKind::SshKey]).unwrap()[3], "--filter-type=note,custom,ssh-key");
        assert!(serde_json::from_str::<ItemKind>("\"login\"").is_err());
    }

    #[test]
    fn a_new_item_goes_in_with_its_empty_fields() {
        let value: Value = serde_json::from_str(&item_words(ItemKind::Custom, Some("f1"), "Shop", "", &[field("hidden", "API Key", "")]).unwrap()).unwrap();
        assert_eq!(value, json!([{ "kind": "custom", "folder_id": "f1", "title": "Shop", "note": "", "fields": [{ "kind": "hidden", "name": "API Key", "value": "" }] }]));
        assert!(item_words(ItemKind::Wifi, Some("a b"), "Shop", "", &[]).is_err());
    }

    fn imported(title: &str, folder_id: Option<&str>) -> ImportedNote {
        ImportedNote { title: title.into(), note: "n".into(), folder_id: folder_id.map(Into::into), created: Some(1), modified: None }
    }

    #[test]
    fn imported_notes_keep_their_dates_and_folders() {
        let value: Value = serde_json::from_str(&import_words(&[imported("A", Some("f1"))]).unwrap()).unwrap();
        assert_eq!(value, json!([{ "title": "A", "note": "n", "folder_id": "f1", "created": 1, "modified": null }]));
    }

    #[test]
    fn an_import_with_a_bad_note_or_too_many_is_refused() {
        assert!(import_words(&[]).is_err());
        assert!(import_words(&[imported("", None)]).is_err());
        assert!(import_words(&[imported("A", Some("a b"))]).is_err());
        assert!(import_words(&(0..=MAX_IMPORTED_NOTES).map(|_| imported("A", None)).collect::<Vec<_>>()).is_err());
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
    fn a_vault_changes_only_what_is_given() {
        assert_eq!(change_vault_args("s1", Some("Flat"), None, None).unwrap(), ["vault", "update", "--share-id=s1", "--name=Flat"]);
        assert_eq!(change_vault_args("s1", None, Some(30), Some(1)).unwrap(), ["vault", "update", "--share-id=s1", "--icon=30", "--color=1"]);
        assert!(change_vault_args("s1", None, None, None).is_err());
        assert!(change_vault_args("s1", Some(" "), Some(1), None).is_err());
        assert!(change_vault_args("s1", None, Some(31), None).is_err());
        assert!(change_vault_args("s1", None, None, Some(0)).is_err());
    }

    #[test]
    fn the_files_of_a_note_stand_together() {
        let file = |item_id: &str, name: &str| FileToAttach { item_id: item_id.into(), name: name.into(), size: 3 };
        let line = files_words(&[file("i1", "a.png"), file("i1", "b.png"), file("i2", "c.png")]).unwrap();
        assert_eq!(line, "[{\"item_id\":\"i1\",\"files\":[{\"name\":\"a.png\",\"size\":3},{\"name\":\"b.png\",\"size\":3}]},{\"item_id\":\"i2\",\"files\":[{\"name\":\"c.png\",\"size\":3}]}]\n");
        assert!(files_words(&[]).is_err());
        assert!(files_words(&[file("i 1", "a.png")]).is_err());
        assert!(files_words(&[file("i1", " ")]).is_err());
    }

    #[test]
    fn a_file_is_attached_under_the_given_name() {
        let args = attach_args("s1", "i1", "Lease.pdf", 25).unwrap();
        assert_eq!(args, ["note", "attach", "--share-id=s1", "--item-id=i1", "--name=Lease.pdf", "--size=25"]);
        assert!(attach_args("s1", "i1", " ", 25).is_err());
        assert_eq!(file_args("s1", "i1", "a1").unwrap(), ["note", "file", "--share-id=s1", "--item-id=i1", "--attachment-id=a1"]);
    }

    #[cfg(windows)]
    #[test]
    fn the_cli_runs_without_telemetry_and_on_a_session_of_its_own() {
        let command = program().unwrap();
        let is_set = |wanted: &str| command.get_envs().any(|(name, value)| name == wanted && value.is_some());
        assert!(is_set("PROTON_PASS_DISABLE_TELEMETRY"));
        assert!(is_set("PROTON_PASS_SESSION_DIR"));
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
        let list = &listed(r#"{"items":[{"id":"i1","folder_id":"f1","state":"Active"},{"id":"i2","state":"Active"}],"folders":[{"folder_id":"f1","parent_id":null},{"folder_id":"f2","parent_id":null},{"folder_id":"f3","parent_id":"f2"}]}"#, "");
        assert_eq!(trashed_in(list, "f1").unwrap_err(), NOT_EMPTY);
        assert_eq!(trashed_in(list, "f2").unwrap_err(), NOT_EMPTY);
        assert!(trashed_in(list, "f3").unwrap().is_empty());
    }

    #[test]
    fn a_folder_with_only_trashed_items_names_them() {
        let list = &listed(r#"{"items":[{"id":"i1","folder_id":"f1","state":"Trashed"},{"id":"i2","folder_id":"f2","state":"Trashed"}],"folders":[]}"#, "");
        assert_eq!(trashed_in(list, "f1").unwrap(), ["i1"]);
    }

    #[test]
    fn a_folder_with_a_trashed_and_another_item_is_not_empty() {
        let list = &listed(r#"{"items":[{"id":"i1","folder_id":"f1","state":"Trashed"},{"id":"i2","folder_id":"f1","state":"Active"}],"folders":[]}"#, "");
        assert_eq!(trashed_in(list, "f1").unwrap_err(), NOT_EMPTY);
    }

    #[test]
    fn a_folder_counts_as_not_checked_when_the_list_has_no_folders() {
        assert!(trashed_in(&listed(r#"{"items":[]}"#, ""), "f1").is_err());
    }

    #[test]
    fn a_folder_counts_as_not_checked_when_the_list_is_not_whole() {
        let list = listed(r#"{"items":[],"folders":[{"folder_id":"f1","parent_id":null}]}"#, "ERROR Error getting item key for item i1: no key");
        assert!(trashed_in(&list, "f1").is_err());
    }
}
