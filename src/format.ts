import { LOCALE, TEXT } from "./text";

const dateFormat = new Intl.DateTimeFormat(LOCALE, { year: "numeric", month: "short", day: "numeric" });
const dayFormat = new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric" });
const monthFormat = new Intl.DateTimeFormat(LOCALE, { month: "long" });

/** A time of day from a timestamp in milliseconds, as "18:42". */
export function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
}

/** A number as "25,000". */
export const formatNumber = (value: number): string => value.toLocaleString(LOCALE);

/** A size in bytes as "2,3 MB", "184 KB" or "812 B". */
export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value < 10 ? value.toLocaleString(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : Math.round(value)} ${units[unit]}`;
}

const pluralOf = new Intl.PluralRules(LOCALE);

/** A number with the word for its things: "1 folder", "5 folders". Polish has another one for 2 to 4, "foldery|folderów". */
export function counted(count: number, one: string, more: string, plural = pluralOf): string {
  const [few, many = few] = more.split("|") as [string, string?];
  return `${count} ${count === 1 ? one : plural.select(count) === "few" ? few : many}`;
}

/** A word that goes on in a sentence; nouns keep their capital in German. */
export const inSentence = (words: string): string => (LOCALE === "de-DE" ? words : words.toLocaleLowerCase(LOCALE));

/** A date from the CLI, "2026-12-08 09:30:00" or ISO, in UTC when it does not say where; null when it cannot be read. */
export function readDate(value: string): Date | null {
  const date = new Date(value.replace(/^(\d{4}-\d\d-\d\d)[ T]([\d:.]+)$/, "$1T$2Z"));
  return Number.isNaN(date.getTime()) ? null : date;
}

const utcDayFormat = new Intl.DateTimeFormat(LOCALE, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

/** The day of a date field, which has its seconds at midnight in UTC. */
export function formatDay(seconds: string): string {
  const date = new Date(Number(seconds) * 1000);
  return Number.isNaN(date.getTime()) ? seconds : utcDayFormat.format(date);
}

/** A length of time in whole hours or days, such as "7 days". */
export function formatDuration(seconds: number): string {
  const hours = seconds / 3_600;
  const [value, unit] = hours < 24 ? [hours, "hour"] : [hours / 24, "day"];
  return new Intl.NumberFormat(LOCALE, { style: "unit", unit, unitDisplay: "long" }).format(value);
}

const inYearOf = (date: Date, now: Date): string => (date.getFullYear() === now.getFullYear() ? dayFormat : dateFormat).format(date);

/** A date with its time, without the year in this year. */
export function formatMoment(value: string, now = new Date()): string {
  const date = readDate(value);
  return date ? `${inYearOf(date, now)} ${formatTime(date.getTime())}` : "";
}

/** A moment written out with the name of its day, such as "Tuesday, 5 Jan 14:30". */
export function formatLongMoment(date: Date, now = new Date()): string {
  const day = new Intl.DateTimeFormat(LOCALE, { weekday: "long", month: "short", day: "numeric", ...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }) }).format(date);
  return `${day} ${formatTime(date.getTime())}`;
}

/** When something was done: the time alone today, the date with it before. */
export const formatWhen = (ms: number, now = new Date()): string => (new Date(ms).toDateString() === now.toDateString() ? formatTime(ms) : formatMoment(new Date(ms).toISOString(), now));

/** How many calendar days a date is before another. */
const daysBetween = (date: Date, now: Date): number => Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) / 86_400_000);

/** How long ago a date is, as the name of a group: the last days, then the months of this year, then the years. */
export function formatAge(value: string, now = new Date()): string {
  const date = readDate(value);
  if (!date) return "";
  const days = daysBetween(date, now);
  if (days <= 0) return TEXT.sinceToday;
  if (days === 1) return TEXT.yesterday;
  if (days <= 7) return TEXT.lastWeek;
  if (days <= 30) return TEXT.lastMonth;
  if (date.getFullYear() !== now.getFullYear()) return String(date.getFullYear());
  const month = monthFormat.format(date);
  return month.charAt(0).toLocaleUpperCase(LOCALE) + month.slice(1);
}

/** The day of a timestamp in milliseconds: "Today", "Yesterday", or its date. */
export function formatDayOf(ms: number, now = new Date()): string {
  const date = new Date(ms);
  const days = daysBetween(date, now);
  return days <= 0 ? TEXT.sinceToday : days === 1 ? TEXT.yesterday : inYearOf(date, now);
}

/** The same as short as it can be: the time for today, no year in this year. */
export function formatShortDate(value: string, now = new Date()): string {
  const date = readDate(value);
  if (!date) return "";
  if (date.toDateString() === now.toDateString()) return formatTime(date.getTime());
  return inYearOf(date, now);
}
