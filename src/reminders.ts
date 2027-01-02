import { message, notify, store } from "./app-store";
import { formatLongMoment } from "./format";
import { whenLockChanges, whenUnlocked } from "./lock";
import { mayNotify, onReminder, setReminders, takeReminder, type SystemReminder } from "./pass/api";
import { fromClockTime, nextReminders, type Reminder } from "./pass/reminders";
import { readWhen } from "./pass/when";
import { isPhone } from "./phone";
import { settings } from "./settings";
import { allNotes } from "./state";
import { TEXT } from "./text";

/** After a change of the notes the system hears of the reminders this soon. */
const PAUSE_MS = 1_000;
/** English is written with the month first there. */
const MONTH_FIRST = /^en-(?:US|PH|CA)$/i;

/** The moment a few words mean, in the language of the app; null when they are not a time to come. */
export const whenFrom = (words: string, now = new Date()): Date | null => readWhen(words, settings().language, now, MONTH_FIRST.test(navigator.language));

/** What the system gets of a reminder: with the lock on, or while it is not allowed, nothing of the note. */
export function forSystem({ id, noteId, at, words, title }: Reminder, showsText: boolean): SystemReminder {
  const date = fromClockTime(at);
  const own = showsText ? { title: words || title || TEXT.untitled, text: words ? title : "" } : { title: TEXT.reminder, text: formatLongMoment(date) };
  return { id, noteId, at, ms: date.getTime(), ...own };
}

let told = "";
let isOver = false;
/** One list after the other, so that the last one stays. */
let sending: Promise<void> = Promise.resolve();
let wasAsked = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const send = (...list: Parameters<typeof setReminders>): Promise<void> => {
  const sent = sending.then(() => setReminders(...list));
  sending = sent.catch(() => undefined);
  return sent;
};

/** Hands the next reminders to the system when they are other ones than it knows. */
export async function tellReminders(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  const state = store.current;
  if (state.phase !== "ready" || isOver) return;
  const { reminderText, lock } = settings();
  const reminders = nextReminders(allNotes(state), new Date()).map((reminder) => forSystem(reminder, reminderText && !lock));
  const labels = { open: TEXT.open, later: TEXT.remindLater, soon: TEXT.inTenMinutes, hour: TEXT.inOneHour };
  const words = JSON.stringify([reminders, labels]);
  if (words === told) return;
  told = words;
  // (a system that refuses is asked again at the next change)
  await send(reminders, labels).catch(() => void (told = ""));
  // (one written on the computer: the phone was not asked for the right to show it yet)
  if (!isPhone || wasAsked || !reminders.length) return;
  wasAsked = true;
  whenUnlocked(() => void mayNotify().catch(() => undefined));
}

/** Asks the system for the right to show notifications, and tells when there is none. */
export const askToNotify = (): void =>
  void mayNotify().then(
    (may) => may || notify("error", TEXT.notificationsOff),
    (error) => notify("error", message(error)),
  );

/** Nothing of the account comes up any more (after signing out). */
export async function forgetReminders(): Promise<void> {
  clearTimeout(timer);
  isOver = true;
  await send([], { open: "", later: "", soon: "", hour: "" });
}

/** Keeps the system up to date, and opens the note of a notification that was clicked. */
export function watchReminders(open: (noteId: string) => void): void {
  let known = store.current.contents;
  store.subscribe(({ contents, phase }) => {
    if (phase !== "ready" || (contents === known && told)) return;
    known = contents;
    timer ??= setTimeout(() => void tellReminders(), PAUSE_MS);
  });
  whenLockChanges(() => void tellReminders());
  let asked: string | null = null;
  const go = (): void => {
    if (!asked || store.current.phase !== "ready" || store.current.locked) return;
    const noteId = asked;
    asked = null;
    if (allNotes(store.current).some(({ id }) => id === noteId)) open(noteId);
  };
  const take = async (): Promise<void> => {
    asked = (await takeReminder()) ?? asked;
    whenUnlocked(go);
  };
  store.subscribe(() => asked && queueMicrotask(go));
  onReminder(() => void take());
  void take();
}
