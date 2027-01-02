import { parseLines, parseMarks, plainText } from "./markdown";
import { isSection, type Note } from "./model";
import { fieldsOf } from "./waiting";

/** A reminder in a note that is not done. */
export interface Reminder {
  /** The same one has the same id as long as its note and its time stay. */
  id: string;
  noteId: string;
  /** Its time on the clock of the device, as "2027-01-05 14:30". */
  at: string;
  /** What the line says beside it. */
  words: string;
  title: string;
}

const two = (value: number): string => String(value).padStart(2, "0");

/** A moment as a reminder has it, on the clock of the device. */
export const clockTime = (at: Date): string => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;

export const fromClockTime = (at: string): Date => new Date(at.replace(" ", "T"));

export const reminderMark = (at: Date): string => `@${clockTime(at)}`;

const MAX_WORDS = 200;

/** The reminders of a text with the words beside them. One in a ticked task, or in code, is none. */
export function remindersIn(text: string): Pick<Reminder, "at" | "words">[] {
  if (!/@\d{4}-/.test(text)) return [];
  return parseLines(text).flatMap(({ kind, from, to, contentFrom, isDone }) => {
    if (isDone || kind === "code" || kind === "fence") return [];
    const marks = parseMarks(text, contentFrom, to).filter((mark) => mark.kind === "reminder");
    if (!marks.length) return [];
    const start = kind === "row" ? from : contentFrom;
    const others = marks.reduceRight((line, mark) => `${line.slice(0, mark.from - start)}${line.slice(mark.to - start)}`, text.slice(start, to));
    const words = plainText(kind === "row" ? others.replaceAll("|", " ") : others).replace(/\s+/g, " ").trim().slice(0, MAX_WORDS);
    return marks.map(({ target }) => ({ at: target!, words }));
  });
}

const known = new WeakMap<Note, Reminder[]>();

/** The reminders of a note, in its text and in its sections. */
export function remindersOf(note: Note): Reminder[] {
  const kept = known.get(note);
  if (kept) return kept;
  const texts = [note.text, ...fieldsOf(note).filter((field) => isSection(field, note)).map(({ value }) => value)];
  const times = new Map<string, number>();
  const found = texts.flatMap(remindersIn).map(({ at, words }): Reminder => {
    const twin = times.get(at) ?? 0;
    times.set(at, twin + 1);
    return { id: `${note.id} ${at}${twin ? ` ${twin}` : ""}`, noteId: note.id, at, words, title: note.title };
  });
  known.set(note, found);
  return found;
}

/** The system keeps no more than this many; the later ones come when it has room. */
const MAX_KEPT = 200;
/** A notification stays on the screen as long as its reminder is among them. */
const MAX_OVER = 50;
const OVER_MS = 30 * 86_400_000;

/** The reminders the system has to know, the next one first. Those of the last month are among them, since one can still be on the screen or have been put off. */
export function nextReminders(notes: readonly Note[], now: Date): Reminder[] {
  const from = clockTime(new Date(now.getTime() - OVER_MS));
  const all = notes
    .flatMap(remindersOf)
    .filter(({ at }) => at >= from)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const over = all.filter(({ at }) => at <= clockTime(now)).length;
  const first = Math.max(0, over - MAX_OVER);
  return all.slice(first, first + MAX_KEPT);
}
