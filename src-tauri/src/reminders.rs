//! Hands the reminders of the notes to the system, which shows a notification when one is due. Windows and Android do that
//! while the app is closed too, on Linux the app itself counts the time. The page decides what a notification may say.

use serde::{Deserialize, Serialize};
#[cfg(not(target_os = "android"))]
use std::sync::{Mutex, PoisonError};
use tauri::AppHandle;
#[cfg(not(target_os = "android"))]
use tauri::{Emitter, Manager};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    id: String,
    note_id: String,
    /// On the clock of the device, as "2027-01-05 14:30".
    at: String,
    /// The same in milliseconds since 1970, in the zone the device is in now.
    ms: i64,
    title: String,
    text: String,
}

/// The words for what can be done with a notification, in the language of the app.
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Labels {
    open: String,
    later: String,
    soon: String,
    hour: String,
}

impl Labels {
    #[cfg(target_os = "android")]
    pub fn soon(&self) -> &str {
        &self.soon
    }
}

/// More than the page ever sends.
const MAX_REMINDERS: usize = 500;

/// Gives the system these reminders in the place of the ones it has.
pub fn set(app: &AppHandle, reminders: Vec<Reminder>, labels: Labels) -> Result<(), String> {
    if reminders.len() > MAX_REMINDERS || reminders.iter().any(|one| !crate::cli::valid_id(&one.note_id)) {
        return Err("invalid reminders".into());
    }
    #[cfg(target_os = "android")]
    {
        let _ = app;
        crate::phone::set_reminders(&reminders, &labels)
    }
    #[cfg(not(target_os = "android"))]
    system::set(app, reminders, labels)
}

/// The note of a notification that was clicked, until the page takes it.
#[cfg(not(target_os = "android"))]
static CLICKED: Mutex<Option<String>> = Mutex::new(None);

#[cfg(not(target_os = "android"))]
pub fn take_clicked() -> Option<String> {
    CLICKED.lock().unwrap_or_else(PoisonError::into_inner).take()
}

/// A notification was clicked: the window comes to the front, and the page opens the note.
#[cfg(not(target_os = "android"))]
fn clicked(app: &AppHandle, note_id: &str) {
    if crate::cli::valid_id(note_id) {
        *CLICKED.lock().unwrap_or_else(PoisonError::into_inner) = Some(note_id.to_string());
    }
    #[cfg(windows)]
    crate::tray::wake(app, false);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize().and_then(|()| window.set_focus());
    }
    let _ = app.emit("reminder-opened", ());
}

#[cfg(windows)]
pub use system::{allowed, listen};

#[cfg(windows)]
mod system {
    use super::{clicked, Labels, Reminder};
    use sha2::{Digest, Sha256};
    use std::collections::{HashMap, HashSet};
    use std::ffi::c_void;
    use std::path::Path;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tauri::AppHandle;
    use windows::core::{implement, IUnknown, Interface, Ref, Result as Done, BOOL, GUID, HSTRING, PCWSTR};
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::DateTime;
    use windows::Win32::Foundation::CLASS_E_NOAGGREGATION;
    use windows::Win32::System::Com::{CoRegisterClassObject, IClassFactory, IClassFactory_Impl, CLSCTX_LOCAL_SERVER, REGCLS_MULTIPLEUSE};
    use windows::Win32::UI::Notifications::{INotificationActivationCallback, INotificationActivationCallback_Impl, NOTIFICATION_USER_INPUT_DATA};
    use windows::UI::Notifications::{NotificationSetting, ScheduledToastNotification, ToastNotification, ToastNotificationManager, ToastNotifier};
    use windows_sys::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};

    /// The notifications have a name of their own, which is written only in the registry: the one of the program belongs to its shortcut.
    const SENDER: &str = "eu.akoos.notes.reminders";
    /// Windows starts the program by this when a notification is clicked. The uninstaller knows both (`pages.nsh`).
    const OPENER: GUID = GUID::from_u128(0x7c0b1e5d_3a52_4f0e_9d6b_52f4a1c8e730);
    const GROUP: &str = "reminders";
    const ICON_FILE: &str = "reminder.png";
    const ICON: &[u8] = include_bytes!("../icons/128x128.png");
    /// Between 1601, where Windows starts to count, and 1970.
    const EPOCH_MS: i64 = 11_644_473_600_000;
    const TICKS_PER_MS: i64 = 10_000;
    /// Windows has a shown notification in its list after this.
    const TAKEN_IN: Duration = Duration::from_millis(300);
    static INTRODUCED: AtomicBool = AtomicBool::new(false);

    fn write_key(path: &str, name: Option<&str>, value: &str) -> Result<(), String> {
        let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let (path, name, value) = (wide(path), name.map(wide), wide(value));
        let bytes = u32::try_from(value.len() * 2).map_err(|e| e.to_string())?;
        // SAFETY: every text ends with a zero and outlives the call, and the length is the one of the value.
        let code = unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, path.as_ptr(), name.as_ref().map_or(std::ptr::null(), |name| name.as_ptr()), REG_SZ, value.as_ptr().cast(), bytes) };
        if code == 0 { Ok(()) } else { Err(format!("the registry could not be written ({code})")) }
    }

    /// Tells Windows who sends the notifications, and what to start when one is clicked.
    fn register(folder: &Path) -> Result<(), String> {
        let icon = folder.join(ICON_FILE);
        if !icon.exists() {
            std::fs::create_dir_all(folder).and_then(|()| std::fs::write(&icon, ICON)).map_err(|e| e.to_string())?;
        }
        let program = std::env::current_exe().map_err(|e| e.to_string())?;
        let opener = format!("{{{OPENER:?}}}");
        let sender = format!("Software\\Classes\\AppUserModelId\\{SENDER}");
        write_key(&sender, Some("DisplayName"), "Notes")?;
        write_key(&sender, Some("IconUri"), &icon.display().to_string())?;
        write_key(&sender, Some("CustomActivator"), &opener)?;
        write_key(&format!("Software\\Classes\\CLSID\\{opener}\\LocalServer32"), None, &format!("\"{}\"", program.display()))
    }

    fn escaped(text: &str) -> String {
        let plain: String = text.chars().filter(|c| !c.is_control()).collect();
        plain.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
    }

    /// It stays on the screen until something is done with it. Windows itself puts it off.
    fn notification(Reminder { note_id, title, text, .. }: &Reminder, labels: &Labels) -> String {
        let [note_id, title, text, open, later, soon, hour] = [note_id, title, text, &labels.open, &labels.later, &labels.soon, &labels.hour].map(|words| escaped(words));
        format!(
            r#"<toast scenario="reminder" launch="{note_id}"><visual><binding template="ToastGeneric"><text>{title}</text><text>{text}</text></binding></visual><actions><input id="later" type="selection" defaultInput="10"><selection id="10" content="{soon}"/><selection id="60" content="{hour}"/></input><action activationType="foreground" arguments="{note_id}" content="{open}"/><action activationType="system" arguments="snooze" hint-inputId="later" content="{later}"/></actions></toast>"#
        )
    }

    fn hash(text: &str) -> String {
        Sha256::digest(text).iter().take(8).map(|byte| format!("{byte:02x}")).collect()
    }

    /// Names a notification by the reminder and then by what it says, so that one that is the same stays where it is.
    fn tag(reminder: &Reminder, words: &str) -> String {
        hash(&reminder.id) + &hash(&format!("{}\n{words}", reminder.ms))
    }

    /// The part of a tag that stays when the reminder says something else.
    fn whose(tag: &str) -> &str {
        tag.get(..16).unwrap_or(tag)
    }

    fn notifier() -> Result<ToastNotifier, String> {
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(SENDER)).map_err(|e| e.to_string())
    }

    /// Windows drops a scheduled notification of a sender that never showed one, so one goes to it without a sound or a window; `take_off` removes it.
    fn introduce() -> Done<()> {
        let content = XmlDocument::new()?;
        content.LoadXml(&HSTRING::from(r#"<toast><visual><binding template="ToastGeneric"><text>Notes</text></binding></visual></toast>"#))?;
        let toast = ToastNotification::CreateToastNotification(&content)?;
        toast.SetSuppressPopup(true)?;
        toast.SetTag(&HSTRING::from("introduction"))?;
        toast.SetGroup(&HSTRING::from(GROUP))?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(SENDER))?.Show(&toast)?;
        std::thread::sleep(TAKEN_IN);
        Ok(())
    }

    fn schedule(to: &ToastNotifier, ms: i64, words: &str, tag: &str) -> Done<()> {
        let content = XmlDocument::new()?;
        content.LoadXml(&HSTRING::from(words))?;
        let toast = ScheduledToastNotification::CreateScheduledToastNotification(&content, DateTime { UniversalTime: (ms + EPOCH_MS) * TICKS_PER_MS })?;
        toast.SetTag(&HSTRING::from(tag))?;
        toast.SetGroup(&HSTRING::from(GROUP))?;
        to.AddToSchedule(&toast)
    }

    /// Takes the shown ones off the screen that are deleted or done, or say something else now.
    fn take_off(wanted: &[String]) -> Done<()> {
        let (shown, sender) = (ToastNotificationManager::History()?, HSTRING::from(SENDER));
        for old in shown.GetHistoryWithId(&sender)? {
            let name = old.Tag()?;
            if !wanted.contains(&name.to_string()) {
                shown.RemoveGroupedTagWithId(&name, &HSTRING::from(GROUP), &sender)?;
            }
        }
        Ok(())
    }

    fn change(reminders: &[Reminder], labels: &Labels) -> Result<(), String> {
        let now = i64::try_from(SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis()).unwrap_or(i64::MAX);
        let wanted: Vec<_> = reminders.iter().map(|one| (one.ms, notification(one, labels))).collect();
        let tags: Vec<_> = reminders.iter().zip(&wanted).map(|(one, (_, words))| tag(one, words)).collect();
        take_off(&tags).map_err(|e| e.to_string())?;
        let to = notifier()?;
        let mut there = HashSet::new();
        let mut put_off = HashMap::new();
        for old in to.GetScheduledToastNotifications().map_err(|e| e.to_string())? {
            let name = old.Tag().unwrap_or_default().to_string();
            if tags.contains(&name) {
                there.insert(name);
            } else {
                put_off.insert(whose(&name).to_string(), old.DeliveryTime().map_or(0, |at| at.UniversalTime / TICKS_PER_MS - EPOCH_MS));
                to.RemoveFromSchedule(&old).map_err(|e| e.to_string())?;
            }
        }
        for ((ms, words), tag) in wanted.iter().zip(&tags) {
            // (one that is over and still waited was put off, and says something else now)
            let at = if *ms > now { *ms } else { put_off.get(whose(tag)).copied().unwrap_or(0) };
            if at > now && !there.contains(tag) {
                schedule(&to, at, words, tag).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    pub fn set(app: &AppHandle, reminders: Vec<Reminder>, labels: Labels) -> Result<(), String> {
        let folder = crate::storage::folder(app)?;
        if !reminders.is_empty() {
            register(&folder)?;
            if !INTRODUCED.swap(true, Ordering::Relaxed) {
                introduce().map_err(|e| e.to_string())?;
            }
        } else if !folder.join(ICON_FILE).exists() {
            // (there was never one, and Windows does not know the sender)
            return Ok(());
        }
        change(&reminders, &labels)
    }

    /// Whether the notifications of the app are turned on in Windows.
    pub fn allowed(app: &AppHandle) -> Result<bool, String> {
        register(&crate::storage::folder(app)?)?;
        // (Windows knows no setting of a sender that has not sent anything yet)
        Ok(notifier()?.Setting().map_or(true, |setting| setting == NotificationSetting::Enabled))
    }

    #[implement(INotificationActivationCallback)]
    struct Opener(AppHandle);

    impl INotificationActivationCallback_Impl for Opener_Impl {
        fn Activate(&self, _sender: &PCWSTR, launch: &PCWSTR, _input: *const NOTIFICATION_USER_INPUT_DATA, _count: u32) -> Done<()> {
            // SAFETY: Windows hands over a text that ends with a zero, or null.
            let note_id = if launch.is_null() { String::new() } else { unsafe { launch.to_string() }.unwrap_or_default() };
            clicked(&self.0, &note_id);
            Ok(())
        }
    }

    #[implement(IClassFactory)]
    struct Openers(AppHandle);

    impl IClassFactory_Impl for Openers_Impl {
        fn CreateInstance(&self, outer: Ref<IUnknown>, wanted: *const GUID, object: *mut *mut c_void) -> Done<()> {
            if outer.is_some() {
                return Err(CLASS_E_NOAGGREGATION.into());
            }
            let opener: INotificationActivationCallback = Opener(self.0.clone()).into();
            // SAFETY: COM gives the place for the interface it asks for.
            unsafe { opener.query(wanted, object) }.ok()
        }

        fn LockServer(&self, _lock: BOOL) -> Done<()> {
            Ok(())
        }
    }

    /// From now on a click on a notification comes to this process. Without it Windows would start another one.
    pub fn listen(app: &AppHandle) -> Result<(), String> {
        let openers: IClassFactory = Openers(app.clone()).into();
        // SAFETY: the class stays registered until the process ends, and COM holds the factory.
        unsafe { CoRegisterClassObject(&OPENER, &openers, CLSCTX_LOCAL_SERVER, REGCLS_MULTIPLEUSE) }.map(|_| ()).map_err(|e| e.to_string())
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn reminder() -> Reminder {
            Reminder { id: "a 1".into(), note_id: "a".into(), at: String::new(), ms: 1, title: "Tom & <Jerry>".into(), text: "say \"hi\"\u{1}".into() }
        }

        #[test]
        fn the_words_of_a_note_cannot_change_the_notification() {
            let words = notification(&reminder(), &Labels::default());
            assert!(words.contains("<text>Tom &amp; &lt;Jerry&gt;</text><text>say &quot;hi&quot;</text>"));
            XmlDocument::new().unwrap().LoadXml(&HSTRING::from(words)).unwrap();
        }

        #[test]
        fn a_changed_reminder_has_another_tag() {
            let one = reminder();
            let other = Reminder { ms: 2, ..reminder() };
            assert_eq!(tag(&one, "x"), tag(&one, "x"));
            assert_ne!(tag(&one, "x"), tag(&other, "x"));
            assert_ne!(tag(&one, "x"), tag(&one, "y"));
            assert_eq!(whose(&tag(&one, "x")), whose(&tag(&other, "y")));
        }

        #[test]
        fn the_opener_is_written_as_windows_writes_it() {
            assert_eq!(format!("{{{OPENER:?}}}"), "{7C0B1E5D-3A52-4F0E-9D6B-52F4A1C8E730}");
        }
    }
}

/// What a device that counts the time itself keeps: the reminders to come, and the ones that were shown last.
#[cfg(any(target_os = "linux", test))]
#[derive(Serialize, Deserialize, Default)]
struct Kept {
    labels: Labels,
    waiting: Vec<Reminder>,
    shown: Vec<Reminder>,
    /// The ids in `waiting` that were put off.
    put_off: Vec<String>,
}

#[cfg(any(target_os = "linux", test))]
impl Kept {
    /// Takes out what is due.
    fn ring(&mut self, now: i64) -> Vec<Reminder> {
        let (due, waiting) = std::mem::take(&mut self.waiting).into_iter().partition(|one: &Reminder| one.ms <= now);
        self.waiting = waiting;
        self.put_off.retain(|id| self.waiting.iter().any(|one| &one.id == id));
        if !due.is_empty() {
            self.shown.retain(|old| !due.iter().any(|one: &Reminder| one.id == old.id));
            self.shown.extend(due.iter().cloned());
        }
        due
    }

    /// Turns to other reminders. Gives back what was due until now, and what was shown and is deleted, done or says something else now.
    fn replace(&mut self, sent: Vec<Reminder>, labels: Labels, now: i64) -> (Vec<Reminder>, Vec<Reminder>) {
        self.waiting = std::mem::take(&mut self.waiting).into_iter().filter_map(|old| sent.iter().find(|one| one.id == old.id).map(|one| Reminder { ms: old.ms, ..one.clone() })).collect();
        let (shown, gone) = std::mem::take(&mut self.shown).into_iter().partition(|old: &Reminder| sent.iter().any(|one| one.id == old.id && one.title == old.title && one.text == old.text));
        self.shown = shown;
        let due = self.ring(now);
        let put_off: Vec<_> = self.waiting.drain(..).filter(|one| self.put_off.contains(&one.id)).collect();
        self.waiting = sent.into_iter().filter(|one| one.ms > now).chain(put_off).collect();
        self.labels = labels;
        (due, gone)
    }

    /// Shows one again later.
    fn put_off(&mut self, id: &str, until: i64) {
        if let Some(at) = self.shown.iter().position(|one| one.id == id) {
            let one = self.shown.remove(at);
            self.put_off.push(one.id.clone());
            self.waiting.push(Reminder { ms: until, ..one });
        }
    }
}

#[cfg(target_os = "linux")]
pub use system::allowed;

#[cfg(target_os = "linux")]
mod system {
    use super::{clicked, Kept, Labels, Reminder};
    use crate::{storage, store};
    use gio::prelude::*;
    use gio::{Notification, SimpleAction};
    use glib::variant::ToVariant;
    use std::path::PathBuf;
    use std::sync::{Mutex, MutexGuard, Once, PoisonError};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tauri::AppHandle;

    /// The computer can sleep meanwhile, so the clock is looked at this often.
    const LOOK_EVERY: Duration = Duration::from_secs(10);
    const SOON_MS: i64 = 10 * 60_000;

    static KEPT: Mutex<Option<Kept>> = Mutex::new(None);
    static STARTED: Once = Once::new();

    fn kept() -> MutexGuard<'static, Option<Kept>> {
        KEPT.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn now() -> i64 {
        i64::try_from(SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis()).unwrap_or(i64::MAX)
    }

    fn file(app: &AppHandle) -> Result<PathBuf, String> {
        Ok(storage::folder(app)?.join("reminders.bin"))
    }

    /// It is kept over a restart, so that one that was due meanwhile is not forgotten.
    fn keep(app: &AppHandle, kept: &Kept) -> Result<(), String> {
        let file = file(app)?;
        if kept.waiting.is_empty() && kept.shown.is_empty() {
            return if file.exists() { std::fs::remove_file(file).map_err(|e| e.to_string()) } else { Ok(()) };
        }
        store::write(&file, &serde_json::to_string(kept).map_err(|e| e.to_string())?)
    }

    fn show(app: &AppHandle, due: Vec<Reminder>, labels: &Labels) {
        if due.is_empty() {
            return;
        }
        let soon = labels.soon.clone();
        let _ = app.run_on_main_thread(move || {
            let Some(desktop) = gio::Application::default() else { return };
            for one in due {
                let notification = Notification::new(&one.title);
                notification.set_body(Some(&one.text));
                notification.set_default_action_and_target_value("app.open-reminder", Some(&one.note_id.to_variant()));
                notification.add_button_with_target_value(&soon, "app.later", Some(&one.id.to_variant()));
                desktop.send_notification(Some(&one.id), &notification);
            }
        });
    }

    fn act(app: &AppHandle, name: &str, run: impl Fn(&AppHandle, &str) + 'static) {
        let action = SimpleAction::new(name, Some(glib::VariantTy::STRING));
        let app = app.clone();
        action.connect_activate(move |_, word| run(&app, word.and_then(|word| word.str()).unwrap_or_default()));
        if let Some(desktop) = gio::Application::default() {
            desktop.add_action(&action);
        }
    }

    fn start(app: &AppHandle) {
        let desktop = app.clone();
        let _ = app.run_on_main_thread(move || {
            act(&desktop, "open-reminder", clicked);
            act(&desktop, "later", |app, id| {
                if let Some(all) = kept().as_mut() {
                    all.put_off(id, now() + SOON_MS);
                    let _ = keep(app, all);
                }
            });
        });
        let app = app.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(LOOK_EVERY);
            if let Some(all) = kept().as_mut() {
                let due = all.ring(now());
                if !due.is_empty() {
                    let _ = keep(&app, all);
                    show(&app, due, &all.labels);
                }
            }
        });
    }

    pub fn set(app: &AppHandle, reminders: Vec<Reminder>, labels: Labels) -> Result<(), String> {
        let mut place = kept();
        let old = match place.take() {
            Some(old) => old,
            // (a file that cannot be read only loses what was missed)
            None => store::read(&file(app)?).ok().flatten().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default(),
        };
        let all = place.insert(old);
        STARTED.call_once(|| start(app));
        let (due, gone) = all.replace(reminders, labels, now());
        let _ = app.run_on_main_thread(move || {
            if let Some(desktop) = gio::Application::default() {
                gone.iter().for_each(|one| desktop.withdraw_notification(&one.id));
            }
        });
        show(app, due, &all.labels);
        keep(app, all)
    }

    /// Linux has no question for it; the desktop can hide them.
    pub fn allowed(_app: &AppHandle) -> Result<bool, String> {
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(id: &str, ms: i64) -> Reminder {
        Reminder { id: id.into(), note_id: "n".into(), at: String::new(), ms, title: String::new(), text: String::new() }
    }

    fn ids(reminders: &[Reminder]) -> Vec<&str> {
        reminders.iter().map(|one| one.id.as_str()).collect()
    }

    fn keeping(reminders: Vec<Reminder>) -> Kept {
        Kept { waiting: reminders, ..Kept::default() }
    }

    #[test]
    fn what_is_due_rings_once() {
        let mut kept = keeping(vec![one("a", 10), one("b", 20)]);
        assert_eq!(ids(&kept.ring(10)), ["a"]);
        assert!(kept.ring(19).is_empty());
        assert_eq!(ids(&kept.ring(20)), ["b"]);
    }

    #[test]
    fn one_that_was_missed_rings_when_the_app_is_back() {
        let mut kept = keeping(vec![one("a", 10)]);
        assert_eq!(ids(&kept.replace(vec![one("a", 10), one("b", 90)], Labels::default(), 50).0), ["a"]);
        assert_eq!(ids(&kept.waiting), ["b"]);
    }

    #[test]
    fn one_that_was_deleted_or_done_does_not_ring() {
        let mut kept = keeping(vec![one("a", 10), one("b", 90)]);
        assert!(kept.replace(Vec::new(), Labels::default(), 50).0.is_empty());
        assert!(kept.waiting.is_empty());
    }

    #[test]
    fn one_that_was_over_before_it_was_known_does_not_ring() {
        let mut kept = Kept::default();
        assert!(kept.replace(vec![one("a", 10)], Labels::default(), 50).0.is_empty());
        assert!(kept.ring(60).is_empty());
    }

    #[test]
    fn one_put_off_rings_again_and_stays_when_the_notes_change() {
        let mut kept = keeping(vec![one("a", 10)]);
        kept.ring(10);
        kept.put_off("a", 30);
        assert!(kept.replace(vec![one("a", 10)], Labels::default(), 20).0.is_empty());
        assert_eq!(ids(&kept.ring(30)), ["a"]);
        assert!(kept.ring(40).is_empty());
    }

    #[test]
    fn one_put_off_says_what_it_may_say_now() {
        let told = |text: &str| Reminder { text: text.into(), ..one("a", 10) };
        let mut kept = keeping(vec![told("secret")]);
        kept.ring(10);
        kept.put_off("a", 30);
        kept.replace(vec![told("")], Labels::default(), 20);
        assert_eq!(kept.ring(30), [Reminder { ms: 30, ..told("") }]);
    }

    #[test]
    fn a_shown_one_goes_when_it_is_done_or_says_something_else() {
        let mut kept = keeping(vec![one("a", 10), one("b", 10), one("c", 10)]);
        kept.ring(10);
        let changed = Reminder { text: "new".into(), ..one("b", 10) };
        assert_eq!(ids(&kept.replace(vec![one("a", 10), changed], Labels::default(), 20).1), ["b", "c"]);
    }

    #[test]
    fn one_put_off_and_then_done_does_not_ring() {
        let mut kept = keeping(vec![one("a", 10)]);
        kept.ring(10);
        kept.put_off("a", 30);
        kept.replace(Vec::new(), Labels::default(), 20);
        assert!(kept.ring(30).is_empty());
    }
}
