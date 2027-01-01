import { describe, expect, it } from "vitest";
import { linkName, NoteIndex, picturesIn, reroutedNotes, titleIn, typedLink, withoutPicture } from "../src/pass/links";
import type { Note } from "../src/pass/model";

const note = (id: string, title: string, text = "", over: Partial<Note> = {}): Note => ({ id, itemId: id, shareId: "v", folderId: null, title, text, fields: [], hasFiles: false, created: "2026-01-01", modified: "2026-01-01", ...over });

describe("withoutPicture", () => {
  it("takes the picture out with its line", () => {
    expect(withoutPicture("One\n![[a.png]]\nTwo", "a.png")).toBe("One\nTwo");
    expect(withoutPicture("![[a.png]]\nTwo", "a.png")).toBe("Two");
    expect(withoutPicture("One\n![[a.png|200]]", "A.png")).toBe("One");
    expect(withoutPicture("![[a.png]]", "a.png")).toBe("");
  });

  it("takes every one out and leaves the words around it", () => {
    expect(withoutPicture("See ![[a.png]] here\n![[a.png]]\n![[a.png]]", "a.png")).toBe("See  here");
  });

  it("leaves other pictures, links and code", () => {
    const text = "![[b.png]] [[a.png]]\n```\n![[a.png]]\n```";
    expect(withoutPicture(text, "a.png")).toBe(text);
  });
});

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

describe("reroutedNotes", () => {
  const folder = (id: string, name: string, parentId: string | null = null) => ({ id, name, parentId });
  const texts = (before: Note[], change: Partial<Note> & { id: string }) => {
    const now = before.map((one) => (one.id === change.id ? { ...one, ...change } : one));
    return Object.fromEntries(reroutedNotes({ notes: before, folders: [] }, { notes: now, folders: [] }).map(({ id, text }) => [id, text]));
  };

  it("writes the new title and keeps the heading and the words", () => {
    const notes = [note("a", "Old"), note("b", "Older"), note("c", "Links", "[[Old#Beds|my beds]], [[old]] and [[Older]]")];
    expect(texts(notes, { id: "a", title: "New" })).toEqual({ c: "[[New#Beds|my beds]], [[New]] and [[Older]]" });
  });

  it("leaves pictures and code alone", () => {
    expect(texts([note("a", "Old"), note("c", "Links", "![[Old]] `[[Old]]`")], { id: "a", title: "New" })).toEqual({});
  });

  it("leaves a link alone that means another note with a longer title", () => {
    const notes = [note("a", "DC"), note("b", "AC/DC"), note("c", "Issue"), note("d", "Issue #12"), note("e", "Links", "[[AC/DC]] [[DC]] [[Issue #12]] [[Issue#Way]]")];
    expect(texts(notes, { id: "a", title: "New" })).toEqual({ e: "[[AC/DC]] [[New]] [[Issue #12]] [[Issue#Way]]" });
    expect(texts(notes, { id: "c", title: "New" })).toEqual({ e: "[[AC/DC]] [[DC]] [[Issue #12]] [[New#Way]]" });
  });

  it("writes a title so that it can stand in a link", () => {
    expect(texts([note("a", "Old"), note("c", "Links", "[[Old]]")], { id: "a", title: "a [b] | c" })).toEqual({ c: "[[a b c]]" });
    expect(linkName(" a [b]")).toBe("a b");
  });

  it("leaves a link alone that could mean more notes", () => {
    const notes = [note("a", "Plan", "", { folderId: "x" }), note("b", "Plan", "", { folderId: "y", modified: "2026-02-01" }), note("c", "Links", "[[Plan]]")];
    expect(texts(notes, { id: "b", title: "New" })).toEqual({});
  });

  it("follows a folder that got another name and a note that was moved", () => {
    const notes = [note("a", "Notes", "", { folderId: "x" }), note("b", "Notes", "", { folderId: "y" }), note("c", "Links", "[[One/Notes#Top|first]] [[Two/Notes]]"), note("d", "Beside", "[[Notes]]", { folderId: "x" })];
    const folders = [folder("x", "One"), folder("y", "Two"), folder("z", "Three")];
    expect(reroutedNotes({ notes, folders }, { notes, folders: [folder("x", "First"), folder("y", "Two"), folder("z", "Three")] })).toEqual([{ id: "c", text: "[[First/Notes#Top|first]] [[Two/Notes]]" }]);
    const moved = notes.map((one) => (one.id === "a" ? { ...one, folderId: "z" } : one));
    expect(reroutedNotes({ notes, folders }, { notes: moved, folders })).toEqual([{ id: "c", text: "[[Three/Notes#Top|first]] [[Two/Notes]]" }, { id: "d", text: "[[Three/Notes]]" }]);
  });
});

describe("a note at the top of the vault", () => {
  const folders = [{ id: "x", name: "A", parentId: null }];
  const notes = [note("top", "Index"), note("in", "Index", "", { folderId: "x" }), note("by", "Page", "[[Index]]", { folderId: "x" })];
  const index = new NoteIndex(notes, folders);

  it("is meant by a / at the start, also from a folder with the same title", () => {
    expect(index.nameOf(notes[0]!, "x")).toBe("/Index");
    expect(index.look("/Index#Way", "x")).toMatchObject({ note: { id: "top" }, isSure: true, heading: "#Way" });
  });

  it("keeps its links when a note with its title comes beside them", () => {
    const before = notes.map((one) => (one.id === "in" ? { ...one, folderId: "y" } : one));
    const more = [...folders, { id: "y", name: "B", parentId: null }];
    const linked = before.map((one) => (one.id === "by" ? { ...one, text: "[[/Index]]" } : one));
    expect(reroutedNotes({ notes: linked, folders: more }, { notes: linked.map((one) => (one.id === "in" ? { ...one, folderId: "x" } : one)), folders: more })).toEqual([]);
  });
});

describe("two notes with one title in one folder", () => {
  it("keep the folder in the link when the second comes", () => {
    const folders = [{ id: "a", name: "A", parentId: null }, { id: "b", name: "B", parentId: null }];
    const notes = [note("1", "Rose", "", { folderId: "a" }), note("2", "Rose", "", { folderId: "b" }), note("3", "Home", "[[A/Rose]]")];
    expect(reroutedNotes({ notes, folders }, { notes: notes.map((one) => (one.id === "2" ? { ...one, folderId: "a" } : one)), folders })).toEqual([]);
  });
});

describe("notes with one title in more folders", () => {
  const folders = [{ id: "s", name: "C#", parentId: null }, { id: "x", name: "Day 1", parentId: "s" }, { id: "y", name: "Day 2", parentId: "s" }, { id: "t", name: "Java", parentId: null }, { id: "z", name: "Day 1", parentId: "t" }];
  const notes = [note("a", "Notes", "", { folderId: "x" }), note("b", "Notes", "", { folderId: "y" }), note("c", "Notes", "", { folderId: "z" }), note("d", "Plan")];
  const index = new NoteIndex(notes, folders);

  it("finds the one in the folders the link names", () => {
    expect(index.find("Day 2/Notes")?.id).toBe("b");
    expect(index.find("C#/Day 1/Notes.md#Loops")?.id).toBe("a");
    expect(index.find("java/day 1/notes")?.id).toBe("c");
  });

  it("is only sure when no other note is meant as well", () => {
    expect(index.look("Day 2/Notes")).toMatchObject({ isSure: true });
    expect(index.look("Day 1/Notes")).toMatchObject({ isSure: false });
    expect(index.look("Gone/Notes")).toMatchObject({ isSure: false });
    expect(index.look("Gone/Plan")).toMatchObject({ isSure: true });
  });

  it("names a note with as few folders as it takes", () => {
    expect(index.nameOf(notes[0]!, null)).toBe("C#/Day 1/Notes");
    expect(index.nameOf(notes[1]!, null)).toBe("Day 2/Notes");
    expect(index.nameOf(notes[1]!, "y")).toBe("Notes");
    expect(index.nameOf(notes[3]!, "y")).toBe("Plan");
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

it("names the pictures of a text once, without the ones in code", () => {
  expect(picturesIn("![[a.png]] [[Note]]\n![[sub/b.png]]\n![[a.png]]\n```\n![[c.png]]\n```")).toEqual(["a.png", "sub/b.png"]);
});
