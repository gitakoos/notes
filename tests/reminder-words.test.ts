import { describe, expect, it, vi } from "vitest";
import { forSystem } from "../src/reminders";
import { quickMoments } from "../src/ui/reminder-menu";
import { typedAt } from "../src/pass/typed";
import { clockTime, type Reminder } from "../src/pass/reminders";

vi.hoisted(() => vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined })));

const reminder: Reminder = { id: "a 2027-01-05 14:30", noteId: "a", at: "2027-01-05 14:30", words: "Call the dentist", title: "Health" };

describe("what the system gets of a reminder", () => {
  it("has nothing of the note until the user allows it", () => {
    expect(JSON.stringify(forSystem(reminder, false))).not.toMatch(/dentist|Health/);
  });

  it("has the line and the title of the note when that is allowed", () => {
    expect(forSystem(reminder, true)).toMatchObject({ title: "Call the dentist", text: "Health" });
  });

  it("has the title alone when the line says nothing else", () => {
    expect(forSystem({ ...reminder, words: "" }, true)).toMatchObject({ title: "Health", text: "" });
  });

  it("has the time in the zone of the device", () => {
    expect(forSystem(reminder, false).ms).toBe(new Date(2027, 0, 5, 14, 30).getTime());
  });
});

describe("the moments to choose from", () => {
  const moments = (now: Date): string[] => quickMoments(now).map(({ at }) => clockTime(at));

  it("are in an hour, this evening, tomorrow and next Monday", () => {
    expect(moments(new Date(2027, 0, 2, 14, 0))).toEqual(["2027-01-02 15:00", "2027-01-02 18:00", "2027-01-03 09:00", "2027-01-04 09:00"]);
  });

  it("leave this evening out when it is nearly there", () => {
    expect(moments(new Date(2027, 0, 2, 17, 30))).not.toContain("2027-01-02 18:00");
  });

  it("mean the Monday after on a Monday", () => {
    expect(moments(new Date(2027, 0, 4, 8, 0))).toContain("2027-01-11 09:00");
  });
});

describe("typing after a reminder", () => {
  it("does not open the list of the notes", () => {
    const text = "Call @2027-01-05 14:30 now";
    expect(typedAt(text, text.length)).toBeNull();
  });
});
