//! Ticks one task of a note for a widget on the home screen, also when the app is closed. `WidgetTicks.kt` calls it in
//! the process of the app, so it takes its turn with the other calls of the CLI.

use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Tick {
    /// The line of the task with an empty box, and where the sign in the box is.
    line: String,
    box_at: usize,
    /// Which one it is of the lines that say the same, from 0.
    nth: usize,
    is_done: bool,
}

/// The text with the box of this task ticked or emptied; `None` when the note has no such task.
fn turned(text: &str, tick: &Tick) -> Option<String> {
    let (before, after) = (tick.line.get(..tick.box_at)?, tick.line.get(tick.box_at + 1..)?);
    let is_it = |line: &str| {
        let line = line.strip_suffix('\r').unwrap_or(line);
        line.len() == tick.line.len() && line.starts_with(before) && line.ends_with(after) && matches!(line.as_bytes()[tick.box_at], b' ' | b'x' | b'X')
    };
    let mut from = 0;
    let starts = text.split('\n').filter_map(|line| {
        let start = from;
        from += line.len() + 1;
        is_it(line).then_some(start)
    });
    let at = starts.collect::<Vec<_>>().get(tick.nth)? + tick.box_at;
    Some(format!("{}{}{}", &text[..at], if tick.is_done { 'x' } else { ' ' }, &text[at + 1..]))
}

#[cfg(target_os = "android")]
mod android {
    use super::{turned, Tick};
    use crate::cli::{self, CliResult};
    use crate::phone;
    use jni::objects::{JObject, JString};
    use jni::sys::jint;
    use jni::JNIEnv;
    use serde::Deserialize;
    use std::time::Duration;

    const LIMIT: Duration = Duration::from_secs(60);

    const SAVED: jint = 0;
    const GONE: jint = 1;
    const FAILED: jint = 2;

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Item {
        share_id: String,
        item_id: String,
    }

    fn answer(result: CliResult) -> Result<String, String> {
        if result.ok { Ok(result.stdout) } else { Err("the call failed".into()) }
    }

    /// Reads the note anew and changes nothing of it but the one box. Nothing else is saved by the app between the two.
    fn save(Item { share_id, item_id }: &Item, tick: &Tick) -> Result<jint, String> {
        let mut view = cli::item_args(&["item", "view"], share_id, item_id)?;
        view.extend(cli::strings(&["--output", "json"]));
        let mut how = SAVED;
        let edited = cli::read_and_change(view, LIMIT, |read| {
            let read: serde_json::Value = serde_json::from_str(&answer(read)?).map_err(|e| e.to_string())?;
            let item = &read["item"];
            let (Some(title), Some(text)) = (item["content"]["title"].as_str(), item["content"]["note"].as_str()) else { return Err("unexpected answer".into()) };
            let is_trashed = item["state"].as_str().is_some_and(|state| state.eq_ignore_ascii_case("trashed"));
            let Some(changed) = turned(text, tick).filter(|_| !is_trashed) else {
                how = GONE;
                return Ok(None);
            };
            if changed == text {
                return Ok(None);
            }
            Ok(Some((cli::item_args(&["note", "edit"], share_id, item_id)?, cli::note_words(title, &changed)?)))
        })?;
        edited.map(answer).transpose()?;
        Ok(how)
    }

    fn tick(asked: &str) -> Result<jint, String> {
        phone::know(asked)?;
        save(&serde_json::from_str(asked).map_err(|e| e.to_string())?, &serde_json::from_str(asked).map_err(|e| e.to_string())?)
    }

    /// `TaskTicker.tick` in `WidgetTicks.kt`.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_eu_akoos_notes_TaskTicker_tick(mut env: JNIEnv<'_>, _: JObject<'_>, asked: JString<'_>) -> jint {
        let Ok(asked) = env.get_string(&asked).map(String::from) else { return FAILED };
        std::panic::catch_unwind(|| tick(&asked)).ok().and_then(Result::ok).unwrap_or(FAILED)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tick(line: &str, nth: usize, is_done: bool) -> Tick {
        Tick { line: line.into(), box_at: line.find("[ ]").unwrap() + 1, nth, is_done }
    }

    #[test]
    fn ticks_only_the_box_of_the_task() {
        assert_eq!(turned("Hétvége\n- [ ] tej\n- [ ] kenyér", &tick("- [ ] kenyér", 0, true)).unwrap(), "Hétvége\n- [ ] tej\n- [x] kenyér");
    }

    #[test]
    fn empties_a_box_again() {
        assert_eq!(turned("  - [X] tej\r\nvége", &tick("  - [ ] tej", 0, false)).unwrap(), "  - [ ] tej\r\nvége");
    }

    #[test]
    fn leaves_a_box_that_is_ticked_already() {
        assert_eq!(turned("- [x] tej", &tick("- [ ] tej", 0, true)).unwrap(), "- [x] tej");
    }

    #[test]
    fn finds_the_right_one_of_two_that_say_the_same() {
        assert_eq!(turned("- [x] tej\n- [ ] tej", &tick("- [ ] tej", 1, true)).unwrap(), "- [x] tej\n- [x] tej");
    }

    #[test]
    fn changes_nothing_when_the_task_was_rewritten() {
        assert!(turned("- [ ] tej, 2 liter", &tick("- [ ] tej", 0, true)).is_none());
        assert!(turned("- [ ] tej", &tick("- [ ] tej", 1, true)).is_none());
    }
}
