import { describe, expect, it } from "vitest";
import { lookOf } from "../src/pass/look";

const note = (place: string) => ({ file: { id: 0, place, size: 1, created: null, modified: null }, title: place.slice(place.lastIndexOf("/") + 1), length: 1, fitsWhole: true, files: [] });
const shown = (places: string[], most = 12) => {
  const { rows, more } = lookOf(places.map(note), most);
  return { rows: rows.map(({ kind, name, depth, count }) => `${"-".repeat(depth)}${name}${kind === "folder" ? ` ${count}` : ""}`), more };
};

describe("lookOf", () => {
  it("opens the first folder and counts what is in the others", () => {
    expect(shown(["A/one", "A/In/two", "B/three", "B/four", "five"])).toEqual({ rows: ["A 2", "-In 1", "--two", "-one", "B 2", "five"], more: 0 });
  });

  it("shows a few notes of a folder, and its count for the rest", () => {
    expect(shown(["A/1", "A/2", "A/3", "A/4"])).toEqual({ rows: ["A 4", "-1", "-2"], more: 0 });
  });

  it("tells how much at the top is not shown", () => {
    expect(shown(["a", "b", "c", "d", "e"], 3)).toEqual({ rows: ["a", "b", "c"], more: 2 });
  });

  it("leaves room for the other folders when the first one is big", () => {
    expect(shown(["A/1/x", "A/2/x", "A/3/x", "A/4/x", "B/x", "C/x"], 4)).toEqual({ rows: ["A 4", "-1 1", "B 1", "C 1"], more: 0 });
  });

  it("is empty without notes", () => expect(shown([])).toEqual({ rows: [], more: 0 }));
});
