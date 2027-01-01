import { describe, expect, it } from "vitest";
import type { Note } from "../src/pass/model";
import { besideTab, tabAfter, tabNotes, withNote } from "../src/tabs";

describe("opening a note", () => {
  it("takes the place of the open note", () => expect(withNote(["a", "b", "c"], "b", "x", false)).toEqual(["a", "x", "c"]));
  it("opens in a tab beside the open one when asked", () => expect(withNote(["a", "b"], "a", "x", true)).toEqual(["a", "x", "b"]));
  it("takes the empty tab at the end when no note is open", () => expect(withNote(["a", "b"], null, "x", false)).toEqual(["a", "b", "x"]));
  it("goes to the tab the note already has", () => expect(withNote(["a", "b"], "a", "b", false)).toEqual(["a", "b"]));
  it("starts the first tab", () => expect(withNote([], null, "x", false)).toEqual(["x"]));
});

describe("closing a tab", () => {
  it("opens the next one", () => expect(besideTab(["a", "b", "c"], "b")).toBe("c"));
  it("opens the one before after the last", () => expect(besideTab(["a", "b"], "b")).toBe("a"));
  it("opens the last note after the empty tab", () => expect(besideTab(["a", "b"], null)).toBe("b"));
  it("opens nothing after the only one", () => expect(besideTab(["a"], "a")).toBeNull());
});

describe("stepping through the tabs", () => {
  it("goes round at the end", () => expect(tabAfter(["a", "b"], "b", 1)).toBe("a"));
  it("goes round at the start", () => expect(tabAfter(["a", "b"], "a", -1)).toBe("b"));
  it("leaves the empty tab for the first one", () => expect(tabAfter(["a", "b"], null, 1)).toBe("a"));
  it("leaves the empty tab for the last one backwards", () => expect(tabAfter(["a", "b"], null, -1)).toBe("b"));
  it("has nowhere to go without tabs", () => expect(tabAfter([], null, 1)).toBeNull());
});

it("shows the tabs in their order, from every vault, without notes that are gone", () => {
  const note = (id: string): Note => ({ id }) as Note;
  const contents = { home: { notes: [note("a"), note("b")], folders: [] }, work: { notes: [note("c")], folders: [] } };
  expect(tabNotes({ tabs: ["c", "gone", "a"], contents }).map(({ id }) => id)).toEqual(["c", "a"]);
});
