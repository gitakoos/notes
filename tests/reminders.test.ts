import { describe, expect, it } from "vitest";
import { parseMarks, plainText } from "../src/pass/markdown";
import type { Note } from "../src/pass/model";
import { clockTime, nextReminders, reminderMark, remindersIn, remindersOf } from "../src/pass/reminders";

const note = (id: string, text: string, more: Partial<Note> = {}): Note => ({ id, itemId: id, shareId: "v", folderId: null, title: `Note ${id}`, text, fields: [], hasFiles: false, created: "", modified: "", ...more });

describe("the mark of a reminder", () => {
  it("is read with its time", () => {
    const text = "Dentist @2027-01-05 14:30 at noon";
    expect(parseMarks(text, 0, text.length)).toEqual([{ kind: "reminder", from: 8, to: 25, innerFrom: 9, innerTo: 25, target: "2027-01-05 14:30" }]);
  });

  it.each(["a@2027-01-05 14:30", "@2027-02-30 14:30", "@2027-01-05 24:00", "@2027-01-05 14:301", "@2027-01-05", "`@2027-01-05 14:30`"])("is not in %j", (text) => {
    expect(parseMarks(text, 0, text.length).filter(({ kind }) => kind === "reminder")).toEqual([]);
  });

  it("reads as a plain time without its sign", () => {
    expect(plainText("Dentist @2027-01-05 14:30")).toBe("Dentist 2027-01-05 14:30");
  });

  it("is written from a moment", () => {
    expect(reminderMark(new Date(2027, 0, 5, 9, 5))).toBe("@2027-01-05 09:05");
  });
});

describe("remindersIn", () => {
  it("takes the rest of the line as what it is about", () => {
    expect(remindersIn("first\n- [ ] Call **the plumber** @2027-01-05 14:30 today\nlast")).toEqual([{ at: "2027-01-05 14:30", words: "Call the plumber today" }]);
  });

  it("leaves out a ticked task and code", () => {
    expect(remindersIn("- [x] done @2027-01-05 14:30\n```\n@2027-01-05 14:30\n```")).toEqual([]);
  });

  it("finds two in one line", () => {
    expect(remindersIn("Pay @2027-01-05 14:30 @2027-01-06 08:00")).toEqual([
      { at: "2027-01-05 14:30", words: "Pay" },
      { at: "2027-01-06 08:00", words: "Pay" },
    ]);
  });

  it("finds one in a table", () => {
    expect(remindersIn("| a | b |\n| --- | --- |\n| Rent | @2027-01-05 14:30 |")).toEqual([{ at: "2027-01-05 14:30", words: "Rent" }]);
  });
});

describe("remindersOf", () => {
  it("looks into the sections of a note too", () => {
    const fields: Note["fields"] = [{ name: "Trip", kind: "text", value: "Pack @2027-01-05 14:30" }];
    expect(remindersOf(note("a", "", { fields })).map(({ words }) => words)).toEqual(["Pack"]);
  });

  it("does not look into a hidden field", () => {
    const fields: Note["fields"] = [{ name: "Code", kind: "hidden", value: "x @2027-01-05 14:30" }];
    expect(remindersOf(note("a", "", { fields }))).toEqual([]);
  });

  it("gives two at the same time ids of their own", () => {
    expect(remindersOf(note("a", "x @2027-01-05 14:30\ny @2027-01-05 14:30")).map(({ id }) => id)).toEqual(["a 2027-01-05 14:30", "a 2027-01-05 14:30 1"]);
  });
});

describe("nextReminders", () => {
  const now = new Date(2027, 0, 5, 12, 0);

  it("has the next one first, and none that is over for more than a month", () => {
    const notes = [note("a", "late @2027-01-09 08:00"), note("b", "old @2026-12-06 11:59"), note("c", "soon @2027-01-05 12:30\nput off @2027-01-05 11:50")];
    expect(nextReminders(notes, now).map(({ words }) => words)).toEqual(["put off", "soon", "late"]);
  });

  it("keeps the nearest 200", () => {
    const notes = Array.from({ length: 201 }, (_, at) => note(String(at), `n @${clockTime(new Date(2027, 1, 1 + at))}`));
    expect(nextReminders(notes, now)).toHaveLength(200);
  });

  it("leaves room for the ones to come after many that are over", () => {
    const old = Array.from({ length: 300 }, (_, at) => note(`o${at}`, `old @${clockTime(new Date(2027, 0, 5, 11, 0 - at))}`));
    const next = nextReminders([...old, note("n", "next @2027-01-06 08:00")], now);
    expect(next).toHaveLength(51);
    expect(next.at(-1)!.words).toBe("next");
  });
});
