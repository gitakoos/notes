import { describe, expect, it } from "vitest";
import { linkName, NoteIndex, relinked, titleIn, typedLink } from "../src/pass/links";
import type { Note } from "../src/pass/model";

const note = (id: string, title: string, text = "", over: Partial<Note> = {}): Note => ({ id, itemId: id, shareId: "v", folderId: null, title, text, fields: [], hasFiles: false, created: "2026-01-01", modified: "2026-01-01", ...over });

describe("NoteIndex.find", () => {
  const index = new NoteIndex([note("a", "Garden"), note("b", "C# basics"), note("c", "In/out")]);

  it("does not care about upper case and spaces around", () => {
    expect(index.find(" garden ")?.id).toBe("a");
  });

  it("takes a heading, a folder and the ending of a file off", () => {
    expect(index.find("Plants/Garden.md#Beds")?.id).toBe("a");
  });

  it("finds a title that has such a sign in it", () => {
    expect(index.find("C# basics")?.id).toBe("b");
    expect(index.find("In/out")?.id).toBe("c");
  });

  it("finds nothing for a heading alone", () => {
    expect(index.find("#Beds")).toBeUndefined();
  });

  it("takes the one of the same folder, then the newest", () => {
    const same = new NoteIndex([note("a", "Plan"), note("b", "Plan", "", { folderId: "f" }), note("c", "Plan", "", { modified: "2026-02-01" })]);
    expect(same.find("Plan", "f")?.id).toBe("b");
    expect(same.find("Plan", "other")?.id).toBe("c");
  });

  it("leaves out a note nothing was written in", () => {
    expect(new NoteIndex([note("a", "Plan", "", { local: "draft" })]).find("Plan")).toBeUndefined();
  });
});

describe("linkingTo and pairs", () => {
  const notes = [note("a", "Garden", "[[Water]] [[Water|again]] [[Garden]]"), note("b", "Water", "back to [[garden]]"), note("c", "Code", "```\n[[Garden]]\n```\n`[[Garden]]`")];
  const index = new NoteIndex(notes);

  it("finds the notes with a link here, not the ones in code", () => {
    expect(index.linkingTo(notes[0]!).map(({ id }) => id)).toEqual(["b"]);
  });

  it("has every pair once and none with itself", () => {
    expect(index.pairs().map((pair) => pair.map(({ id }) => id))).toEqual([["b", "a"]]);
  });
});

describe("relinked", () => {
  it("changes the title and keeps the heading and the words", () => {
    const isOld = (target: string): boolean => target !== "Older";
    expect(relinked("[[Old#Beds|my beds]], [[old]] and [[Older]]", "Old", "New", isOld)).toBe("[[New#Beds|my beds]], [[New]] and [[Older]]");
  });

  it("leaves pictures and code alone", () => {
    expect(relinked("![[Old]] `[[Old]]`", "Old", "New", () => true)).toBe("![[Old]] `[[Old]]`");
  });

  it("leaves a link alone that means another note with a longer title", () => {
    const notes = [note("a", "DC"), note("b", "AC/DC"), note("c", "Issue"), note("d", "Issue #12")];
    const index = new NoteIndex(notes);
    const goesTo = (id: string) => (target: string): boolean => index.find(target)?.id === id;
    expect(relinked("[[AC/DC]] [[DC]]", "DC", "New", goesTo("a"))).toBe("[[AC/DC]] [[New]]");
    expect(relinked("[[Issue #12]] [[Issue#Way]]", "Issue", "New", goesTo("c"))).toBe("[[Issue #12]] [[New#Way]]");
  });

  it("writes a title so that it can stand in a link", () => {
    expect(relinked("[[Old]]", "Old", "a [b] | c", () => true)).toBe("[[a b c]]");
    expect(linkName(" a [b]")).toBe("a b");
  });
});

describe("titleIn", () => {
  it("is what a new note is called", () => {
    expect(titleIn("Plants/Roses.md#Red")).toBe("Roses");
  });
});

describe("typedLink", () => {
  it("is what stands after the last open link", () => {
    expect(typedLink("[[a]] and [[Gar", 15)).toEqual({ from: 12, typed: "Gar" });
    expect(typedLink("[[", 2)).toEqual({ from: 2, typed: "" });
  });

  it("is nothing after a link that is closed or outside of one", () => {
    expect(typedLink("[[a]] x", 7)).toBeNull();
    expect(typedLink("[[", 1)).toBeNull();
    expect(typedLink("abc", 3)).toBeNull();
  });
});
