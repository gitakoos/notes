import { LOCALE } from "./text";

const dateFormat = new Intl.DateTimeFormat(LOCALE, { year: "numeric", month: "short", day: "numeric" });
const dayFormat = new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric" });

/** A time of day from a timestamp in milliseconds, as "18:42". */
export function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
}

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

/** A date from the CLI, "2026-12-08 09:30:00" or ISO; null when it cannot be read. */
function readDate(value: string): Date | null {
  const date = new Date(value.includes("T") ? value : value.replace(" ", "T"));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A date from the CLI as "2026. dec. 8."; empty when it cannot be read. */
export function formatDate(value: string): string {
  const date = readDate(value);
  return date ? dateFormat.format(date) : "";
}

/** The same as short as it can be: the time for today, no year in this year. */
export function formatShortDate(value: string, now = new Date()): string {
  const date = readDate(value);
  if (!date) return "";
  if (date.toDateString() === now.toDateString()) return formatTime(date.getTime());
  return (date.getFullYear() === now.getFullYear() ? dayFormat : dateFormat).format(date);
}
