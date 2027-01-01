import { beforeEach, expect, it, vi } from "vitest";
import type { Note } from "../src/pass/model";

vi.mock("../src/phone", () => ({ isPhone: false }));
const { store } = await import("../src/app-store");
const { answerForNote, shownAnswer, sourcesOf, withNames } = await import("../src/assistant/references");
const { nameIn, referIn } = await import("../src/references");
const { INITIAL_STATE } = await import("../src/state");

const note = (id: string, title: string, over: Partial<Note> = {}): Note => ({ id, itemId: id, shareId: "home", folderId: null, title, text: "", fields: [], hasFiles: false, created: "", modified: "", ...over });
const LEASE = note("a", "Lease", { folderId: "f2" });
const SOUP = note("b", "Soup [old]", { shareId: "work" });
const SOUP_2 = note("c", "Lease 2026");
const refer = referIn(new Map([["n1", "a"], ["n2", "b"], ["n3", "c"]]));
const ids = (sources: { note: Note }[]): string[] => sources.map((source) => source.note.id);

beforeEach(() => {
  store.set({
    ...INITIAL_STATE,
    vaults: [{ name: "Home", shareId: "home" }, { name: "Work", shareId: "work" }],
    assistantVaults: ["home"],
    contents: { home: { folders: [{ id: "f1", name: "Flat", parentId: null }, { id: "f2", name: "Papers", parentId: "f1" }], notes: [LEASE, SOUP_2] }, work: { folders: [], notes: [SOUP] } },
  });
});

it("shows a note by its title, or by the words it is linked with", () => {
  expect(shownAnswer("See [[n1]] and [[n2]].", refer)).toBe("See [[n1|Lease]] and [[n2|Soup old]].");
  expect(shownAnswer("Due on [[n1|the 5th]], see [[n1|lease]].", refer)).toBe("Due on [[n1#the 5th|the 5th]], see [[n1|lease]].");
});

it("takes a title for its note and a path for its folder", () => {
  expect(shownAnswer("[[lease]] in [[Home/Flat/Papers]], [[Home]]", refer)).toBe("[[n1|Lease]] in [[Home/Flat/Papers|Papers]], [[Home|Home]]");
  expect(refer("Home/Flat/Papers")).toMatchObject({ kind: "folder", shareId: "home", folderId: "f2" });
});

it("shows only the words of what is not there, or in a vault that was not chosen", () => {
  expect(shownAnswer("[[n9|the note]], [[Work]], [[Home/Nothing]]", refer)).toBe("the note, Work, Home/Nothing");
});

it("leaves code alone, and out what is still being written", () => {
  expect(shownAnswer("`[[n1]]` and [[n1", refer)).toBe("`[[n1]]` and ");
  expect(shownAnswer("| a |\n| --- |\n| [[n1]] |", refer)).toBe("| a |\n| --- |\n| [[n1\\|Lease]] |");
});

it("finds the words again in what a click gives", () => {
  expect(refer("n1#the 5th")).toMatchObject({ kind: "note", note: LEASE, words: "the 5th" });
});

it("links by title in a note of the same vault, and writes only words elsewhere", () => {
  const answer = "[[n1]], [[n1|the 5th]], [[n2]], [[Home/Flat]]";
  expect(answerForNote(answer, refer, nameIn("home"))).toBe("[[Lease]], [[Lease|the 5th]], Soup old, Flat");
  expect(answerForNote(answer, refer, nameIn(null))).toBe("Lease, the 5th, Soup old, Flat");
});

it("puts names for its own ids into a note, and keeps the links that were there", () => {
  expect(withNames("[[n1]] [[Lease 2026]] [[Other|x]] [[n2]]", refer, nameIn("home"))).toBe("[[Lease]] [[Lease 2026]] [[Other|x]] Soup old");
});

it("gives the linked and the read notes as sources, each once with its words", () => {
  const sources = sourcesOf("[[n1]], [[n1|the 5th]]", refer, [LEASE, SOUP], [LEASE, SOUP, SOUP_2]);
  expect(ids(sources)).toEqual(["a", "b"]);
  expect(sources[0]!.words).toBe("the 5th");
});

it("goes by the titles in the answer when nothing was linked or read", () => {
  expect(ids(sourcesOf("You have **Lease 2026**.", refer, [], [LEASE, SOUP, SOUP_2]))).toEqual(["c"]);
  expect(sourcesOf("Hello", refer, [], [LEASE])).toEqual([]);
});
