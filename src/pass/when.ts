import type { Language } from "../settings";

/** The words a time is told with, folded, each a choice for a regular expression. */
interface Words {
  today: string;
  tomorrow: string;
  after: string;
  next: string;
  /** What stands before or after a length of time: "in 2 hours", "2 óra múlva". */
  lead: string;
  tail: string;
  one: string;
  minute: string;
  hour: string;
  day: string;
  week: string;
  /** The parts of a day, each with its hour. */
  parts: readonly (readonly [string, number])[];
  /** Words that say nothing by themselves. */
  fill: string;
}

const NEVER = "(?!)";

const WORDS: Record<Language, Words> = {
  en: {
    today: "today", tomorrow: "tomorrow|tmrw", after: "(?:the )?day after tomorrow", next: "next", lead: "in", tail: "from now|later", one: "an?|one",
    minute: "m|mins?|minutes?", hour: "h|hrs?|hours?", day: "days?", week: "weeks?",
    parts: [["(?:in the |this )?morning", 9], ["(?:at )?noon", 12], ["(?:in the |this )?afternoon", 15], ["(?:in the |this )?evening", 18], ["tonight|(?:at )?night", 20]], fill: "at|on|the|of|o'clock",
  },
  de: {
    today: "heute", tomorrow: "morgen", after: "ubermorgen", next: "nachste[nrs]?|kommende[nrs]?", lead: "in", tail: NEVER, one: "eine[mnr]?|ein",
    minute: "min|minuten?", hour: "h|std|stunden?", day: "tag|tagen?", week: "wochen?",
    parts: [["fruh|(?:am )?vormittags?", 9], ["nachmittags?", 15], ["mittags?", 12], ["abends?", 18], ["nachts?", 22]], fill: "um|uhr|am|den|der",
  },
  es: {
    today: "hoy", tomorrow: "manana", after: "pasado manana", next: "proxim[oa]|que viene", lead: "en|dentro de", tail: NEVER, one: "una?",
    minute: "min|minutos?", hour: "h|horas?", day: "dias?", week: "semanas?",
    parts: [["(?:por|de|en) la manana", 9], ["(?:al )?mediodia", 12], ["(?:(?:por|de|en) la |esta )?tarde", 17], ["(?:(?:por|de|en) la |esta )?noche", 20]], fill: "a|las?|el|de|del|h",
  },
  fr: {
    today: "aujourd'hui", tomorrow: "demain", after: "apres[- ]demain", next: "prochaine?", lead: "dans", tail: NEVER, one: "une?",
    minute: "min|minutes?", hour: "h|heures?", day: "jours?", week: "semaines?",
    parts: [["(?:cet )?apres[- ]midi", 15], ["matin", 9], ["midi", 12], ["soir", 18], ["nuit", 22]], fill: "a|le|la|ce|de|du|h|heures?",
  },
  hu: {
    today: "ma", tomorrow: "holnap", after: "holnaputan", next: "jovo|kovetkezo", lead: NEVER, tail: "mulva", one: "egy",
    minute: "p|perc", hour: "o|ora", day: "nap", week: "het",
    parts: [["reggel", 9], ["delelott", 10], ["delutan", 15], ["delben|del", 12], ["este", 18], ["ejjel", 22]], fill: "ora|orakor|a|az",
  },
  nl: {
    today: "vandaag", tomorrow: "morgen", after: "overmorgen", next: "volgende|komende", lead: "over", tail: NEVER, one: "een",
    minute: "min|minuut|minuten", hour: "u|uur", day: "dag|dagen", week: "week|weken",
    parts: [["(?:van|'s |in de )?ochtends?", 9], ["(?:van|'s |in de )?middags?", 15], ["(?:van|'s |in de )?avonds?", 18], ["(?:van|'s )?nachts?", 22]], fill: "om|op|uur|de",
  },
  pl: {
    today: "dzis|dzisiaj", tomorrow: "jutro", after: "pojutrze", next: "nastepn[yaei]|przyszl[yaeai]", lead: "za", tail: NEVER, one: "jeden|jedna",
    minute: "min|minute|minuty|minut", hour: "h|godz|godzine|godziny|godzin", day: "dzien|dni", week: "tydzien|tygodnie|tygodni",
    parts: [["rano", 9], ["po poludniu", 15], ["(?:w )?poludnie", 12], ["wieczorem|wieczor", 18], ["(?:w )?nocy", 22]], fill: "o|w|we|godz|godzin[aey]|dnia",
  },
};

/** When a reminder comes that has a day but no time. */
const MORNING = 9;
const WEEK_DAYS = 7;
const MINUTE_MS = 60_000;
const MAX_CHARS = 60;
/** A reminder further away than this is a mistake. */
const MAX_YEARS = 20;

const folded = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ł", "l").replaceAll("’", "'").replace(/\s+/g, " ").trim();

interface Names {
  months: string[][];
  days: string[];
}

const knownNames = new Map<Language, Names>();

/** The names of the months, and of the days from Sunday, in a language. A month can have another form beside a day. */
function namesOf(language: Language): Names {
  const known = knownNames.get(language);
  if (known) return known;
  const name = (date: Date, options: Intl.DateTimeFormatOptions, type: "month" | "weekday"): string => folded(new Intl.DateTimeFormat(language, { ...options, timeZone: "UTC" }).formatToParts(date).find((part) => part.type === type)?.value ?? "");
  const months = Array.from({ length: 12 }, (_, month) => {
    const date = new Date(Date.UTC(2026, month, 1));
    return [name(date, { month: "long" }, "month"), name(date, { month: "long", day: "numeric" }, "month"), name(date, { month: "short" }, "month").replace(".", "")];
  });
  // (2026-02-01 was a Sunday)
  const names = { months, days: Array.from({ length: WEEK_DAYS }, (_, day) => name(new Date(Date.UTC(2026, 1, 1 + day)), { weekday: "long" }, "weekday")) };
  knownNames.set(language, names);
  return names;
}

interface Clock {
  hour: number;
  minute: number;
}

/** What is left of a text while its parts are understood one after the other. */
class Rest {
  constructor(private text: string) {}

  /** Takes the first place that fits and is accepted out of the text. */
  take<T>(pattern: string, read: (match: RegExpExecArray) => T | null): T | null {
    const match = new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "u").exec(this.text);
    const value = match && read(match);
    if (!match || value === null) return null;
    this.text = `${this.text.slice(0, match.index)} ${this.text.slice(match.index + match[0].length)}`;
    return value;
  }

  has(pattern: string): boolean {
    return this.take(pattern, () => true) !== null;
  }

  get isEmpty(): boolean {
    return !/[^\s.,;]/.test(this.text);
  }
}

/** A day that exists, without its time. */
function dayOf(year: number, month: number, day: number): Date | null {
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

const clockOf = (hour: number, minute: number): Clock | null => (hour < 24 && minute < 60 ? { hour, minute } : null);

/** A day without a year is the next one. */
const nextOf = (month: number, day: number, now: Date): Date | null => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thisYear = dayOf(now.getFullYear(), month, day);
  return thisYear && thisYear >= today ? thisYear : (dayOf(now.getFullYear() + 1, month, day) ?? thisYear);
};

interface Found {
  day: Date | null;
  clock: Clock | null;
  /** It could be something else too, like "1/2" or "sun": alone it says nothing. */
  isWeak: boolean;
}

function readDay(rest: Rest, language: Language, isMonthFirst: boolean, now: Date): Found | null {
  const { months } = namesOf(language);
  const monthOf = (word: string): number => months.findIndex((names) => word.length >= 3 && names.some((name) => name.startsWith(word))) + 1;
  const sure = (day: Date | null): Found | null => day && { day, clock: null, isWeak: false };
  const dated = (month: number, day: string, year?: string): Found | null => (month ? sure(year ? dayOf(Number(year), month, Number(day)) : nextOf(month, Number(day), now)) : null);
  const TH = "(?:st|nd|rd|th)?\\.?";
  return (
    rest.take("(\\d{4})(?:[-/]|\\. ?)(\\d{1,2})(?:[-/]|\\. ?)(\\d{1,2})", ([, year, month, day]) => dated(Number(month), day!, year)) ??
    rest.take("(\\d{4})\\.? (\\p{L}+)\\.? (\\d{1,2})(?!:)", ([, year, month, day]) => dated(monthOf(month!), day!, year)) ??
    rest.take(`(\\d{1,2})${TH} (?:de )?(\\p{L}+)\\.?(?:,? (?:de )?(\\d{4}))?`, ([, day, month, year]) => dated(monthOf(month!), day!, year)) ??
    rest.take(`(\\p{L}+)\\.? (\\d{1,2})(?!:)${TH}(?:,? (\\d{4}))?`, ([, month, day, year]) => dated(monthOf(month!), day!, year)) ??
    rest.take("(\\d{1,2})([./]) ?(\\d{1,2})(?:\\2 ?(\\d{4}))?", ([, first, sign, second, year]) => {
      const isFirst = year ? isMonthFirst && sign === "/" : language === "hu" || (isMonthFirst && sign === "/");
      const [month, day] = isFirst ? [first!, second!] : [second!, first!];
      const date = dated(Number(month), day, year) ?? dated(Number(day), month, year);
      if (date) return { ...date, isWeak: !year && (first!.length < 2 || second!.length < 2) };
      const clock = !year && second!.length === 2 ? clockOf(Number(first), Number(second)) : null;
      return clock && { day: null, clock, isWeak: true };
    })
  );
}

/** The next day with a name; "next" means the one of the week after this. */
function readWeekday(rest: Rest, words: Words, language: Language, now: Date): Found | null {
  const { days } = namesOf(language);
  return rest.take(`(?:(${words.next}) )?(\\p{L}{3,})(?: (${words.next}))?`, ([, before, word, after]) => {
    const isWhole = (name: string): boolean => word!.startsWith(name.slice(0, -1)) && word!.length <= name.length + 2;
    const at = days.findIndex((name) => isWhole(name) || (word!.length <= 4 && name.startsWith(word!)));
    if (at < 0) return null;
    const ahead = (at - now.getDay() + WEEK_DAYS) % WEEK_DAYS;
    const isNextWeek = Boolean(before ?? after) && ((at + 6) % WEEK_DAYS) >= ((now.getDay() + 6) % WEEK_DAYS);
    return { day: new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead + (isNextWeek ? WEEK_DAYS : 0)), clock: null, isWeak: !isWhole(days[at]!) };
  });
}

/** A length of time from now: "in 2 hours". */
function readAhead(rest: Rest, words: Words, now: Date): Date | null {
  const units: [string, (count: number) => Date][] = [
    [words.minute, (count) => new Date(now.getTime() + count * MINUTE_MS)],
    [words.hour, (count) => new Date(now.getTime() + count * 60 * MINUTE_MS)],
    [words.day, (count) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + count, now.getHours(), now.getMinutes())],
    [words.week, (count) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + count * WEEK_DAYS, now.getHours(), now.getMinutes())],
  ];
  for (const [unit, after] of units) {
    const count = `(?:(\\d{1,3}) ?|(?:${words.one}) )?(?:${unit})`;
    const at = rest.take(`(?:${words.lead}) ${count}|${count} (?:${words.tail})`, ([, before, behind]) => after(Number(before ?? behind ?? 1)));
    if (at) return at;
  }
  return null;
}

function readClock(rest: Rest, hasDay: boolean): Clock | null {
  const half = (hour: string, minute: string | undefined, sign: string): Clock | null => (Number(hour) > 12 || Number(hour) < 1 ? null : clockOf((Number(hour) % 12) + (sign === "p" ? 12 : 0), Number(minute ?? 0)));
  return (
    rest.take("(\\d{1,2})(?:[:.](\\d{2}))? ?([ap])\\.?m\\.?", ([, hour, minute, sign]) => half(hour!, minute, sign!)) ??
    rest.take("(\\d{1,2}) ?[:h] ?(\\d{2})", ([, hour, minute]) => clockOf(Number(hour), Number(minute))) ??
    rest.take("(\\d{1,2}) ?h", ([, hour]) => clockOf(Number(hour), 0)) ??
    (hasDay ? rest.take("(\\d{1,2})(?:\\.(\\d{2}))?", ([, hour, minute]) => clockOf(Number(hour), Number(minute ?? 0))) : null)
  );
}

function readIn(text: string, language: Language, now: Date, isMonthFirst: boolean): Date | null {
  const words = WORDS[language];
  // (9-kor, 5-én: the ending of a number says nothing more)
  const plain = language === "hu" ? text.replace(/(\d)\.?-(?:kor|t?[aeo]n|j[ae]n|i[ae]n|r[ae]|i)(?!\p{L})/gu, "$1 ") : text;
  const rest = new Rest(plain);
  const ahead = readAhead(rest, words, now);
  if (ahead && rest.isEmpty) return ahead;
  const part = words.parts.map(([pattern, hour]) => (rest.has(pattern) ? hour : null)).find((hour) => hour !== null) ?? null;
  const inDays = (count: number): Found => ({ day: new Date(now.getFullYear(), now.getMonth(), now.getDate() + count), clock: null, isWeak: false });
  const named = rest.has(words.after) ? inDays(2) : rest.has(words.tomorrow) ? inDays(1) : rest.has(words.today) ? inDays(0) : rest.has(`(?:${words.next}) (?:${words.week})|(?:${words.week}) (?:${words.next})`) ? inDays(WEEK_DAYS) : null;
  const told = named ?? (ahead ? { day: ahead, clock: null, isWeak: false } : null) ?? readDay(rest, language, isMonthFirst, now);
  const weekday = readWeekday(rest, words, language, now);
  const found = told?.day ? told : (weekday ?? told);
  const clock = found?.clock ?? readClock(rest, Boolean(found) || part !== null || plain !== text);
  while (rest.has(words.fill));
  if (!rest.isEmpty || (!found && !clock && part === null)) return null;
  if (found?.isWeak && (!clock || clock === found.clock) && part === null) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = found?.day ?? today;
  const isToday = day.getTime() === today.getTime();
  const { hour, minute } = clock ?? { hour: part ?? (isToday && now.getHours() >= MORNING ? now.getHours() + 1 : MORNING), minute: 0 };
  const isLater = clock !== null && part !== null && part >= 15 && hour < 12;
  const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour + (isLater ? 12 : 0), minute);
  if (at > now) return at;
  // (a time without a day is the next one, and so is a day of the week)
  if (!found?.day) at.setDate(at.getDate() + 1);
  else if (found === weekday) at.setDate(at.getDate() + WEEK_DAYS);
  return at;
}

/** The moment a few words mean, like "tomorrow 9", "2027.01.05 14:30" or "in 2 hours", in the language of the app or in English. Null when any of them is not understood, or when it is over. */
export function readWhen(text: string, language: Language, now = new Date(), isMonthFirst = false): Date | null {
  const words = folded(text);
  if (!words || words.length > MAX_CHARS) return null;
  for (const one of new Set<Language>([language, "en"])) {
    const at = readIn(words, one, now, isMonthFirst);
    if (at && at > now && at.getFullYear() <= now.getFullYear() + MAX_YEARS) return at;
  }
  return null;
}
