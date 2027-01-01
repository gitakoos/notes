//! What the app did lately, for a report the user can copy or save. A line has times, counts, states and kinds of errors,
//! never a name, a text, an address, an id or a path: words from outside get in only when they look like a code.

use std::collections::{BTreeMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::cli::CliResult;
use crate::store;

const MAX_LINES: usize = 1000;
const MAX_WORD_CHARS: usize = 40;
const MAX_HEADER_CHARS: usize = 200;
/// Lines that come close to each other are written to the disk together.
const WRITE_AFTER: Duration = Duration::from_secs(5);
const DAY_SECONDS: i64 = 86_400;

pub enum Value {
    Number(i64),
    Flag(bool),
    Word(String),
}

impl From<&str> for Value {
    fn from(word: &str) -> Self {
        Value::Word(word.into())
    }
}

impl From<usize> for Value {
    fn from(number: usize) -> Self {
        Value::Number(i64::try_from(number).unwrap_or(i64::MAX))
    }
}

impl From<serde_json::Value> for Value {
    fn from(value: serde_json::Value) -> Self {
        match value {
            serde_json::Value::Bool(flag) => Value::Flag(flag),
            serde_json::Value::Number(number) => Value::Number(number.as_f64().unwrap_or_default().round() as i64),
            serde_json::Value::String(word) => Value::Word(word),
            _ => Value::Word("-".into()),
        }
    }
}

#[derive(Default)]
struct Timing {
    count: u64,
    failed: u64,
    total_ms: u128,
    longest_ms: u128,
}

struct Log {
    lines: VecDeque<String>,
    timings: BTreeMap<String, Timing>,
    file: Option<PathBuf>,
    /// How far the clock of the user is from UTC. The page knows it, and tells it with its first line.
    offset_minutes: Option<i64>,
    /// When the lines before that were written.
    early: Vec<i64>,
    is_changed: bool,
}

static LOG: Mutex<Log> = Mutex::new(Log { lines: VecDeque::new(), timings: BTreeMap::new(), file: None, offset_minutes: None, early: Vec::new(), is_changed: false });
static CHANGED: Condvar = Condvar::new();

fn log() -> MutexGuard<'static, Log> {
    LOG.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A word as it may stand in a line: only one that looks like a code.
fn code(word: &str) -> &str {
    let is_code = !word.is_empty() && word.len() <= MAX_WORD_CHARS && word.chars().all(|c| c.is_ascii_alphanumeric() || "_.:+-".contains(c));
    if is_code { word } else { "[x]" }
}

fn shown(value: &Value) -> String {
    match value {
        Value::Number(number) => number.to_string(),
        Value::Flag(flag) => if *flag { "yes" } else { "no" }.into(),
        Value::Word(word) => code(word).into(),
    }
}

/// Seconds since 1970 as "2026-12-26 21:50:07".
fn clock(seconds: i64) -> String {
    let (days, second) = (seconds.div_euclid(DAY_SECONDS), seconds.rem_euclid(DAY_SECONDS));
    // (the days counted from 1 March of the year 0, so that a leap day is the last of its year)
    let shifted = days + 719_468;
    let era = shifted.div_euclid(146_097);
    let of_era = shifted.rem_euclid(146_097);
    let year_of_era = (of_era - of_era / 1460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_from_march = (5 * of_year + 2) / 153;
    let day = of_year - (153 * month_from_march + 2) / 5 + 1;
    let month = if month_from_march < 10 { month_from_march + 3 } else { month_from_march - 9 };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02} {:02}:{:02}:{:02}", second / 3600, second / 60 % 60, second % 60)
}

fn line(seconds: i64, area: &str, event: &str, fields: &[(&str, Value)]) -> String {
    let fields = fields.iter().map(|(name, value)| format!(" {}={}", code(name), shown(value)));
    format!("{} {} {}{}", clock(seconds), code(area), code(event), fields.collect::<String>())
}

/// Writes down what happened in one part of the app.
pub fn note(area: &str, event: &str, fields: &[(&str, Value)]) {
    let now = i64::try_from(SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()).unwrap_or_default();
    let mut log = log();
    if log.offset_minutes.is_none() {
        log.early.push(now);
    }
    let line = line(now + log.offset_minutes.unwrap_or(0) * 60, area, event, fields);
    log.lines.push_back(line);
    if log.lines.len() > MAX_LINES {
        log.lines.pop_front();
    }
    log.is_changed = true;
    CHANGED.notify_one();
}

/// The words a call of the CLI starts with, which are the app's own: "note edit".
pub fn call_name(args: &[String]) -> String {
    args.iter().take(3).take_while(|word| word.starts_with(|c: char| c.is_ascii_lowercase()) && word.chars().all(|c| c.is_ascii_lowercase() || c == '-')).cloned().collect::<Vec<_>>().join("_").replace('-', "_")
}

/// Why the CLI refused, as a code: its own words can name a vault or a folder.
pub fn reason(complaint: &str) -> String {
    const KNOWN: [(&str, &[&str]); 4] = [
        ("too_many_requests", &["too many requests", "reason: banned"]),
        ("signed_out", &["requires an authenticated client", "session has been invalidated", "local encryption key not found"]),
        ("timed_out", &["timed out", "timeout"]),
        ("offline", &["error sending request", "failed to connect", "dns error", "connection refused", "connection reset", "connection closed"]),
    ];
    let words = complaint.to_lowercase();
    if let Some((known, _)) = KNOWN.iter().find(|(_, signs)| signs.iter().any(|sign| words.contains(sign))) {
        return (*known).into();
    }
    // (Proton's own reason, "Reason: InvalidValue (400)"; a disk error ends in "(os error 28)")
    let proton = complaint.split("Reason: ").skip(1).find_map(|rest| {
        let (name, rest) = rest.split_once(" (")?;
        let number = rest.split(')').next()?;
        let is_reason = name.chars().all(|c| c.is_ascii_alphanumeric()) && !number.is_empty() && number.chars().all(|c| c.is_ascii_digit());
        is_reason.then(|| format!("{name}_{number}"))
    });
    let disk = || complaint.split("(os error ").nth(1).map(|rest| format!("disk_{}", rest.chars().take_while(char::is_ascii_digit).collect::<String>()));
    proton.or_else(disk).unwrap_or_else(|| "other".into())
}

fn count(name: &str, took: Duration, is_ok: bool) {
    let mut log = log();
    let timing = log.timings.entry(code(name).into()).or_default();
    timing.count += 1;
    timing.failed += u64::from(!is_ok);
    timing.total_ms += took.as_millis();
    timing.longest_ms = timing.longest_ms.max(took.as_millis());
}

/// Writes down a call that ended: how long it took, and the kind of its error.
pub fn ended<T>(area: &str, name: &str, started: Instant, result: &Result<T, String>) {
    let took = started.elapsed();
    count(name, took, result.is_ok());
    let ms = ("ms", Value::from(took.as_millis() as usize));
    match result {
        Ok(_) => note(area, name, &[ms]),
        Err(why) => note(area, name, &[ms, ("failed", reason(why).as_str().into())]),
    }
}

/// Writes down a call of the CLI.
pub fn called(args: &[String], started: Instant, result: &Result<CliResult, String>) {
    let name = call_name(args);
    let known = match result {
        Ok(answer) if answer.ok => {
            let took = started.elapsed();
            count(&name, took, true);
            let warnings = answer.stderr.lines().filter(|line| !line.trim().is_empty()).count();
            let mut fields = vec![("ms", Value::from(took.as_millis() as usize)), ("bytes", answer.stdout.len().into())];
            if warnings > 0 {
                fields.push(("warnings", warnings.into()));
            }
            return note("proton", &name, &fields);
        }
        Ok(answer) => Err::<(), _>(answer.stderr.clone()),
        Err(why) => Err(why.clone()),
    };
    ended("proton", &name, started, &known);
}

/// Text the page adds to a report, kept to plain words, numbers and marks.
fn plain(text: &str) -> String {
    text.chars().take(MAX_HEADER_CHARS).map(|c| if c.is_ascii_alphanumeric() || " .:,=_()/+-".contains(c) { c } else { '_' }).collect()
}

/// The report: what the page says of the app, the times of the calls, and the lines.
pub fn report(header: &[String]) -> String {
    let log = log();
    let mut out: Vec<String> = vec!["Notes log".into()];
    out.extend(header.iter().map(|line| plain(line)));
    out.extend([String::new(), "== Calls since the start: count, failed, average ms, longest ms".into()]);
    let mut timings: Vec<_> = log.timings.iter().collect();
    timings.sort_by_key(|(_, timing)| std::cmp::Reverse(timing.total_ms));
    out.extend(timings.into_iter().map(|(name, t)| format!("{name} {} {} {} {}", t.count, t.failed, t.total_ms / u128::from(t.count.max(1)), t.longest_ms)));
    out.extend([String::new(), "== Events".into()]);
    out.extend(log.lines.iter().cloned());
    out.join("\n") + "\n"
}

pub fn set_offset(minutes: i64) {
    let mut log = log();
    let minutes = minutes.clamp(-1440, 1440);
    log.offset_minutes = Some(minutes);
    let early = std::mem::take(&mut log.early);
    set_clock(&mut log.lines, &early, minutes);
}

/// Gives the last lines, written at these times, the clock of the user.
fn set_clock(lines: &mut VecDeque<String>, times: &[i64], minutes: i64) {
    for (line, seconds) in lines.iter_mut().rev().zip(times.iter().rev()) {
        let time = clock(seconds + minutes * 60);
        line.replace_range(..time.len(), &time);
    }
}

/// Writes the lines to the disk, encrypted like everything the app keeps.
pub fn save() {
    let (file, text) = {
        let mut log = log();
        let Some(file) = log.file.clone().filter(|_| log.is_changed) else { return };
        log.is_changed = false;
        (file, log.lines.iter().cloned().collect::<Vec<_>>().join("\n"))
    };
    let _ = store::write(&file, &text);
}

/// Forgets everything, on the disk too.
pub fn clear() -> Result<(), String> {
    let file = {
        let mut log = log();
        log.lines.clear();
        log.timings.clear();
        log.is_changed = false;
        log.file.clone()
    };
    file.map_or(Ok(()), |file| store::clear(&file))
}

fn take_over(file: &Path) {
    let earlier = store::read(file).ok().flatten().unwrap_or_default();
    let mut log = log();
    let free = MAX_LINES.saturating_sub(log.lines.len());
    let known: Vec<String> = earlier.lines().map(str::to_string).collect();
    for line in known.into_iter().rev().take(free) {
        log.lines.push_front(line);
    }
    log.file = Some(file.to_path_buf());
}

/// Goes on with the lines of the last time, and keeps the new ones on the disk from now on.
pub fn start(file: PathBuf) {
    std::panic::set_hook(Box::new(|panic| {
        let place = panic.location().map(|at| format!("{}:{}", at.file().rsplit(['/', '\\']).next().unwrap_or_default(), at.line()));
        note("app", "panic", &[("at", place.as_deref().unwrap_or("-").into())]);
        save();
    }));
    thread::spawn(move || {
        take_over(&file);
        loop {
            drop(CHANGED.wait_while(log(), |log| !log.is_changed).unwrap_or_else(PoisonError::into_inner));
            thread::sleep(WRITE_AFTER);
            save();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_has_the_time_the_part_and_the_numbers() {
        let fields = [("notes", Value::Number(12)), ("offline", Value::Flag(false))];
        assert_eq!(line(1_798_321_807, "sync", "vault_read", &fields), "2026-12-26 21:50:07 sync vault_read notes=12 offline=no");
    }

    #[test]
    fn the_clock_knows_leap_days() {
        assert_eq!(clock(0), "1970-01-01 00:00:00");
        assert_eq!(clock(1_709_164_800), "2024-02-29 00:00:00");
        assert_eq!(clock(1_735_689_599), "2024-12-31 23:59:59");
    }

    #[test]
    fn the_lines_from_before_the_window_get_the_clock_of_the_user() {
        let mut lines = VecDeque::from(["2026-12-25 10:00:00 app end".to_string(), line(0, "app", "start", &[]), line(60, "proton", "info", &[])]);
        set_clock(&mut lines, &[0, 60], 60);
        assert_eq!(lines, ["2026-12-25 10:00:00 app end", "1970-01-01 01:00:00 app start", "1970-01-01 01:01:00 proton info"]);
    }

    #[test]
    fn a_word_that_is_not_a_code_does_not_get_in() {
        for word in ["My diary", "anna@example.com", "C:\\Users\\Anna", "napló", "", "https://proton.me/x"] {
            assert_eq!(line(0, "sync", "read", &[("name", word.into())]), "1970-01-01 00:00:00 sync read name=[x]", "{word}");
        }
    }

    #[test]
    fn a_refusal_is_told_by_its_kind_only() {
        assert_eq!(reason("Error: Folder \"Anna's diary\"\nReason: InvalidValue (400)"), "InvalidValue_400");
        assert_eq!(reason("Error: x\nReason: Banned (2028)"), "too_many_requests");
        assert_eq!(reason("Error: Reason: Anna, diary"), "other");
        assert_eq!(reason("the file could not be written: C:\\Anna (os error 112)"), "disk_112");
        assert_eq!(reason("error sending request for url (https://pass-api.proton.me)"), "offline");
        assert_eq!(reason("Error: timed out"), "timed_out");
        assert_eq!(reason("Cannot find the vault Diary (secret)"), "other");
    }

    #[test]
    fn a_call_is_known_by_its_command_without_its_ids_and_names() {
        let args = |words: &[&str]| words.iter().map(|word| (*word).to_string()).collect::<Vec<_>>();
        assert_eq!(call_name(&args(&["vault", "create", "--name=Diary"])), "vault_create");
        assert_eq!(call_name(&args(&["note", "edit", "--share-id=abc", "--item-id=def"])), "note_edit");
        assert_eq!(call_name(&args(&["note", "attach-files", "--share-id=abc"])), "note_attach_files");
        assert_eq!(call_name(&args(&["item", "Diary"])), "item");
    }

    #[test]
    fn what_the_page_adds_is_only_plain_text() {
        assert_eq!(plain("App 0.1.0, language hu <b>"), "App 0.1.0, language hu _b_");
        assert_eq!(plain("anna@example.com"), "anna_example.com");
    }
}
