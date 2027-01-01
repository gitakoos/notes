const MAX_TITLE = 80;
/** The longest title Proton gets from here (`check_title` in the Rust host). */
const MAX_SENT = 500;

const two = (value: number): string => String(value).padStart(2, "0");

/** The title of the daily note: the local date as "2026-12-22". */
export function dailyTitle(date: Date): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** A title as Proton can take it: one line without control characters, not too long. */
export const cleanTitle = (title: string): string => title.replace(/\p{Cc}+/gu, " ").trim().slice(0, MAX_SENT).trim();

/** A title for a note that got none: its first line with text, cut at a word. `plain` is the text without its marks. */
export function titleFrom(plain: string): string {
  const line = plain.split("\n").find((l) => l.trim())?.trim() ?? "";
  if (line.length <= MAX_TITLE) return line;
  const cut = line.slice(0, MAX_TITLE);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > 0 ? space : MAX_TITLE)}…`;
}
