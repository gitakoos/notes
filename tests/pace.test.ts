import { describe, expect, it } from "vitest";
import { Pace } from "../src/pace";

const files = (done: number, total = 100) => [
  { label: "notes", done: 3, total: 3 },
  { label: "files", done, total },
];

describe("Pace", () => {
  it("says nothing before enough is done", () => {
    const pace = new Pace();
    expect(pace.minutesLeft(files(0), 0)).toBeNull();
    expect(pace.minutesLeft(files(4), 60_000)).toBeNull();
  });

  it("goes by how fast it was so far", () => {
    const pace = new Pace();
    pace.minutesLeft(files(0), 0);
    expect(pace.minutesLeft(files(20), 60_000)).toBe(4);
  });

  it("does not count a rest", () => {
    const pace = new Pace();
    pace.minutesLeft(files(0), 0);
    pace.rests(true, 60_000);
    pace.rests(false, 360_000);
    expect(pace.minutesLeft(files(20), 360_000)).toBe(4);
  });

  it("starts again with the next part", () => {
    const pace = new Pace();
    pace.minutesLeft([{ label: "notes", done: 0, total: 50 }, { label: "files", done: 0, total: 100 }], 0);
    expect(pace.minutesLeft([{ label: "notes", done: 50, total: 50 }, { label: "files", done: 10, total: 100 }], 60_000)).toBeNull();
    expect(pace.minutesLeft(files(30), 120_000)).toBe(4);
  });

  it("says nothing when it is over", () => expect(new Pace().minutesLeft(files(100), 0)).toBeNull());
});
