import { describe, expect, it } from "vitest";
import { branchesOf, choose, EVERYTHING, sortOf, type Surveyed } from "../src/pass/choice";
import type { Found } from "../src/pass/import";

const found = (id: number, place: string, size = 10): Found => ({ id, place, size, created: null, modified: null });
const picture = found(1, "files/bed.png");
const film = found(2, "Garden/Beds/film.mkv");
const huge = found(3, "Garden/huge.mp4", 100_000_001);
const table = found(4, "table.sql");
const noteAt = (id: number, place: string, files: Found[] = [], over: Partial<Surveyed> = {}): Surveyed => ({ file: found(id, place), title: "t", length: 5, fitsWhole: true, files, ...over });
const notes = [noteAt(10, "Garden/Tomatoes.md", [picture, huge]), noteAt(11, "Garden/Beds/Old.md"), noteAt(12, "Welcome.md", [picture])];
const others = [picture, film, huge, table];

describe("the folders to choose from", () => {
  it("are a tree with how many notes are in each, those without a note in between too", () => {
    expect(branchesOf([found(1, "a/b/c.md"), found(2, "a/b/d.md"), found(3, "e.md")])).toEqual([{ path: "a", name: "a", notes: 0, branches: [{ path: "a/b", name: "b", notes: 2, branches: [] }] }]);
  });
});

describe("what a choice takes", () => {
  it("is all notes with the files in them, without the ones that are too big", () => {
    const all = choose(notes, others, EVERYTHING);
    expect(all.notes).toHaveLength(3);
    expect(all.linked).toEqual([picture]);
    expect(all.big).toEqual([{ name: huge.place, size: huge.size }]);
    expect(all.others).toEqual({ count: 2, size: 20 });
  });

  it("leaves out a folder but not the one in it, which is left out by itself", () => {
    const some = choose(notes, others, { ...EVERYTHING, without: new Set(["Garden", ""]) });
    expect(some.notes.map(({ place }) => place)).toEqual(["Garden/Beds/Old.md"]);
    expect(some.linked).toEqual([]);
  });

  it("takes only the chosen sorts of files, and still counts the others", () => {
    const some = choose(notes, others, { ...EVERYTHING, sorts: new Set(["pdfs"]) });
    expect(some.linked).toEqual([]);
    expect(some.sorts.pictures).toEqual({ count: 1, size: 10 });
  });

  it("puts a file no note has to the nearest folder with notes", () => {
    const { unlinked } = choose(notes, others, { ...EVERYTHING, unlinked: true });
    expect([...unlinked]).toEqual([["Garden/Beds", [film]], ["", [table]]]);
  });

  it("names the notes that are too long", () => {
    const long = [noteAt(1, "a.md", [], { length: 25_001 }), noteAt(2, "b.md", [], { length: 24_000, fitsWhole: false }), noteAt(3, "c.md")];
    expect(choose(long, [], EVERYTHING).long).toEqual([{ name: "a.md", length: 25_001, fitsWhole: true }, { name: "b.md", length: 24_000, fitsWhole: false }]);
  });
});

describe("the sort of a file", () => {
  it("is known for films the app cannot play too", () => {
    expect([sortOf("a.mkv"), sortOf("a.mp3"), sortOf("a.JPG"), sortOf("a.pdf"), sortOf("a.sql"), sortOf("a")]).toEqual(["media", "media", "pictures", "pdfs", "others", "others"]);
  });
});
