import { describe, expect, it } from "vitest";
import type { Language } from "../src/settings";
import { readWhen } from "../src/pass/when";

/** A Friday. */
const NOW = new Date(2027, 0, 1, 15, 36);
const two = (value: number): string => String(value).padStart(2, "0");
const read = (text: string, language: Language = "en", isMonthFirst = false): string | null => {
  const at = readWhen(text, language, NOW, isMonthFirst);
  return at && `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;
};

describe("readWhen", () => {
  it.each([
    ["2027-01-05 14:30", "2027-01-05 14:30"],
    ["2027.01.05 14:30", "2027-01-05 14:30"],
    ["2027. 01. 05. 14:30", "2027-01-05 14:30"],
    ["5 Jan 2027, 2:30 pm", "2027-01-05 14:30"],
    ["January 5th 14:30", "2027-01-05 14:30"],
    ["5 jan 14", "2027-01-05 14:00"],
    ["05.01.2027", "2027-01-05 09:00"],
    ["05/02/2027 8:15", "2027-02-05 08:15"],
    ["tomorrow", "2027-01-02 09:00"],
    ["tomorrow at 9", "2027-01-02 09:00"],
    ["tomorrow evening", "2027-01-02 18:00"],
    ["the day after tomorrow 10:00", "2027-01-03 10:00"],
    ["Monday 8am", "2027-01-04 08:00"],
    ["next Monday", "2027-01-04 09:00"],
    ["tue 14:00", "2027-01-05 14:00"],
    ["in 2 hours", "2027-01-01 17:36"],
    ["in an hour", "2027-01-01 16:36"],
    ["in 3 days", "2027-01-04 15:36"],
    ["next week", "2027-01-08 09:00"],
    ["tonight", "2027-01-01 20:00"],
  ])("reads %s", (text, at) => expect(read(text)).toBe(at));

  it.each<[Language, string, string]>([
    ["hu", "holnap 9", "2027-01-02 09:00"],
    ["hu", "holnap 9-kor", "2027-01-02 09:00"],
    ["hu", "holnapután este 8", "2027-01-03 20:00"],
    ["hu", "január 5-én 14:30-kor", "2027-01-05 14:30"],
    ["hu", "2027. jan. 5. 14:30", "2027-01-05 14:30"],
    ["hu", "01.05. 14:30", "2027-01-05 14:30"],
    ["hu", "hétfőn 10 órakor", "2027-01-04 10:00"],
    ["hu", "jövő kedden", "2027-01-05 09:00"],
    ["hu", "2 óra múlva", "2027-01-01 17:36"],
    ["hu", "egy hét múlva", "2027-01-08 15:36"],
    ["de", "morgen um 9 Uhr", "2027-01-02 09:00"],
    ["de", "5. Januar 14:30", "2027-01-05 14:30"],
    ["de", "in 20 Minuten", "2027-01-01 15:56"],
    ["es", "mañana por la mañana", "2027-01-02 09:00"],
    ["es", "5 de enero a las 14:30", "2027-01-05 14:30"],
    ["fr", "après-demain à 14h30", "2027-01-03 14:30"],
    ["fr", "lundi prochain", "2027-01-04 09:00"],
    ["nl", "overmorgen om 9 uur", "2027-01-03 09:00"],
    ["nl", "vanavond", "2027-01-01 18:00"],
    ["pl", "jutro o 9", "2027-01-02 09:00"],
    ["pl", "5 stycznia 14:30", "2027-01-05 14:30"],
    ["pl", "w środę 10:00", "2027-01-06 10:00"],
    ["pl", "za godzinę", "2027-01-01 16:36"],
  ])("reads the %s words %s", (language, text, at) => expect(read(text, language)).toBe(at));

  it("understands English in another language too", () => {
    expect(read("tomorrow 9", "pl")).toBe("2027-01-02 09:00");
  });

  it("takes a time that is over today for tomorrow", () => {
    expect(read("9:00")).toBe("2027-01-02 09:00");
    expect(read("18:00")).toBe("2027-01-01 18:00");
  });

  it("takes the day of today in the next week when its time is over", () => {
    expect(read("friday 9:00")).toBe("2027-01-08 09:00");
    expect(read("friday 18:00")).toBe("2027-01-01 18:00");
  });

  it("takes a day without a year for the next one", () => {
    expect(read("24 dec")).toBe("2027-12-24 09:00");
    expect(read("05/02 8:00")).toBe("2027-02-05 08:00");
  });

  it("reads the month first where that is usual", () => {
    expect(read("02/05/2027", "en", true)).toBe("2027-02-05 09:00");
  });

  it.each(["", "14", "1/2", "3.5", "sun", "may", "between 14 and 16", "call the plumber tomorrow", "2026-12-24 10:00", "2027-02-30", "25:00", "room 12", "2099-01-01", "v1.2.3"])("does not take %j for a moment", (text) => expect(read(text)).toBeNull());
});
