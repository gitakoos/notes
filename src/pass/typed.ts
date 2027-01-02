import { linkName, typedLink } from "./links";
import { parseLines } from "./markdown";
import { fold } from "./search";

const MAX_NOTES = 8;

/** What was started in a text and opens a menu there: `[[` for a link, `@` for a note, `/` for something to put in. */
export interface Typed {
  sign: "[[" | "@" | "/";
  /** Where the sign starts. */
  from: number;
  /** What is typed after it. */
  words: string;
}

/** (only as a word of its own, so an address or "and/or" opens nothing) */
const REMINDER = /^\d{4}-\d\d-\d\d \d\d:\d\d/;
const CALL = /(?:^|[\s(])([@/])((?![\s@/])[^@/]*)$/;

/** What is being typed before the cursor in a text. In code nothing is. */
export function typedAt(text: string, at: number): Typed | null {
  const start = text.lastIndexOf("\n", at - 1) + 1;
  const before = text.slice(start, at);
  const link = typedLink(before, before.length);
  const called = CALL.exec(before);
  const call = called?.[1] === "@" && REMINDER.test(called[2]!) ? null : called;
  if (!link && !call) return null;
  const isInCode = call !== null && before.slice(0, call.index).split("`").length % 2 === 0;
  if (!link && isInCode) return null;
  const kind = parseLines(text).find(({ to }) => at <= to)?.kind;
  if (kind === "code" || kind === "fence") return null;
  if (link) return { sign: "[[", from: start + link.from - 2, words: link.typed };
  return { sign: call![1] as "@" | "/", from: at - call![2]!.length - 1, words: call![2]! };
}

/** The choices whose name or other words start with what is typed, those with the name first. */
export function matching<T extends { label: string; words?: string }>(choices: readonly T[], typed: string): T[] {
  const word = fold(typed.trim());
  if (!word) return [...choices];
  const byName = choices.filter(({ label }) => fold(label).startsWith(word));
  const hasWord = (text: string): boolean => ` ${fold(text)}`.includes(` ${word}`);
  return [...byName, ...choices.filter((choice) => !byName.includes(choice) && hasWord(`${choice.label} ${choice.words ?? ""}`))];
}

/** The names that fit what is typed, those that start with it first. */
export function choicesFor(titles: readonly string[], typed: string): string[] {
  const word = typed.trim().toLowerCase();
  const names = [...new Set(titles.map(linkName).filter(Boolean))];
  const starts = names.filter((name) => name.toLowerCase().startsWith(word));
  const has = word ? names.filter((name) => !starts.includes(name) && name.toLowerCase().includes(word)) : [];
  return [...starts, ...has].slice(0, MAX_NOTES);
}
