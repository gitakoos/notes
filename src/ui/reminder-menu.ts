import type { EditorView } from "@codemirror/view";
import { formatLongMoment } from "../format";
import { ICONS } from "../icons";
import { clockTime, fromClockTime, reminderMark } from "../pass/reminders";
import { isPhone } from "../phone";
import { whenFrom } from "../reminders";
import { TEXT } from "../text";
import { button, el, icon } from "./dom";
import type { ContextMenu } from "./popover";

const HOUR_MS = 3_600_000;
const EVENING = 18;
const MORNING = 9;

interface Choice {
  label: string;
  at: Date;
}

/** The moments that are asked for often. */
export function quickMoments(now: Date): Choice[] {
  const day = (ahead: number, hour: number): Date => new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead, hour);
  const toMonday = (8 - now.getDay()) % 7 || 7;
  const choices = [
    { label: TEXT.inOneHour, at: new Date(now.getTime() + HOUR_MS) },
    { label: TEXT.thisEvening, at: day(0, EVENING) },
    { label: TEXT.tomorrow, at: day(1, MORNING) },
    { label: TEXT.nextMonday, at: day(toMonday, MORNING) },
  ];
  return choices.filter(({ at }, index) => at > now && (index !== 1 || at.getTime() - now.getTime() > HOUR_MS));
}

/** Asks for the time of a reminder: typed in any way, or one of a few. Of one that is there it is changed, or taken out with null. */
export function openReminderMenu(menu: ContextMenu, x: number, y: number, choose: (at: Date | null) => void, known = ""): void {
  const input = el("input", "field-input");
  const rows = el("div", "remind-rows");
  let current = 0;
  let isChosen = false;
  const finish = (at: Date | null): void => {
    isChosen = true;
    menu.hide();
    choose(at);
  };
  const row = (label: string, glyph: string, hint: string, run: () => void): HTMLElement => button("context-item", [icon(glyph), el("span", "context-label", [label]), hint ? el("span", "context-hint", [hint]) : null], run);
  const pickDay = (): void => {
    input.type = "datetime-local";
    const inOneHour = new Date(Date.now() + HOUR_MS);
    input.value = clockTime(known && fromClockTime(known) > new Date() ? fromClockTime(known) : inOneHour).replace(" ", "T");
    draw();
    input.focus();
    input.showPicker?.();
  };
  const draw = (): void => {
    const now = new Date();
    const isCalendar = input.type === "datetime-local";
    const words = input.value.trim();
    const typed = words === "" || words === known ? null : isCalendar ? new Date(words) : whenFrom(words, now);
    const moments = typed && typed > now ? [{ label: formatLongMoment(typed, now), at: typed }] : words && words !== known ? [] : quickMoments(now);
    rows.replaceChildren(
      ...moments.map(({ label, at }) => row(label, ICONS.bell, typed ? "" : formatLongMoment(at, now), () => finish(at))),
      ...(moments.length ? [] : [el("p", "hint", [TEXT.notATime])]),
      ...(isCalendar ? [] : [row(TEXT.pickDay, ICONS.today, "", pickDay)]),
      ...(known ? [el("div", "context-sep"), row(TEXT.dropReminder, ICONS.trash, "", () => finish(null))] : []),
    );
    // (Enter in one that is there must not change it)
    current = known && words === known ? -1 : 0;
    mark();
  };
  const items = (): HTMLElement[] => [...rows.querySelectorAll<HTMLElement>(".context-item")];
  const mark = (): void => items().forEach((item, index) => item.classList.toggle("is-current", index === current && !isPhone));

  input.placeholder = TEXT.reminderHint;
  input.setAttribute("aria-label", TEXT.reminder);
  input.autocomplete = "off";
  input.spellcheck = false;
  input.value = known;
  input.addEventListener("mousedown", (event) => event.stopPropagation());
  input.addEventListener("input", draw);
  input.addEventListener("keydown", (event) => {
    const isStep = (event.key === "ArrowDown" || event.key === "ArrowUp") && input.type === "text";
    if (!isStep && event.key !== "Enter") return;
    event.preventDefault();
    if (event.key === "Enter") return current < 0 ? menu.hide() : items()[current]?.click();
    const { length } = items();
    current = event.key === "ArrowDown" ? (current + 1) % length : (Math.max(current, 0) + length - 1) % length;
    mark();
  });
  draw();
  menu.showContent(x, y, el("div", "remind-menu", [input, rows]), () => {
    if (!isChosen && !known) choose(null);
  });
  // (on a phone the keyboard would cover what can be tapped)
  if (isPhone && known) return;
  input.focus();
  input.select();
}

/** Writes another time into a reminder of a text, or takes it out with the space beside it. What was changed meanwhile stays. */
export function replaceReminder(view: EditorView, from: number, at: string, next: Date | null): void {
  const old = reminderMark(fromClockTime(at));
  const { doc } = view.state;
  if (doc.sliceString(from, from + old.length) !== old) return;
  const isBetween = /^\s?$/.test(doc.sliceString(from + old.length, from + old.length + 1));
  const start = !next && isBetween && doc.sliceString(Math.max(0, from - 1), from) === " " ? from - 1 : from;
  view.dispatch({ changes: { from: start, to: from + old.length, insert: next ? reminderMark(next) : "" }, userEvent: "input.paste" });
}
