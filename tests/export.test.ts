import { describe, expect, it } from "vitest";
import { countSecrets, fileName, fileText, layOut } from "../src/pass/export";
import { NoteIndex } from "../src/pass/links";
import type { Attachment, Note } from "../src/pass/model";

const note = (id: string, title: string, text = "", over: Partial<Note> = {}): Note => ({ id, itemId: id, shareId: "v", folderId: null, title, text, fields: [], hasFiles: false, created: "", modified: "", ...over });

const written = (one: Note, all: Note[], files: (Attachment & { stored: string })[] = []): string => fileText(one, new NoteIndex(all), new Map(layOut({ notes: all, folders: [] }).map(({ note: { id }, names }) => [id, names])), files);

describe("fileName", () => {
  it("has nothing a system does not take", () => {
    expect(fileName("a/b: c?", ".md", new Set())).toBe("a_b_ c_.md");
    expect(fileName(" .hidden. ", ".md", new Set())).toBe("hidden.md");
    expect(fileName("CON", ".md", new Set())).toBe("file_CON.md");
    expect(fileName("", ".md", new Set())).toBe("file_.md");
  });

  it("is only given once, in any case", () => {
    const taken = new Set<string>();
    expect([fileName("Plan", ".md", taken), fileName("plan", ".md", taken)]).toEqual(["Plan.md", "plan 2.md"]);
  });
});

describe("layOut", () => {
  it("puts the notes into their folders and leaves out what was not written", () => {
    const folders = [{ id: "f", name: "Garden", parentId: null }, { id: "g", name: "Beds", parentId: "f" }];
    const notes = [note("a", "Red", "", { folderId: "g" }), note("b", "Top"), note("c", "", "", { local: "draft" })];
    expect(layOut({ notes, folders }).map(({ names }) => names)).toEqual([["Garden", "Beds", "Red.md"], ["Top.md"]]);
  });

  it("keeps the folder of the files for them", () => {
    const folders = [{ id: "f", name: "Attachments", parentId: null }];
    expect(layOut({ notes: [note("a", "A", "", { folderId: "f" })], folders })[0]!.names).toEqual(["Attachments 2", "A.md"]);
  });
});

describe("fileText", () => {
  it("keeps a link in one cell of a table", () => {
    const all = [note("a", "Home", "| A |\n| - |\n| [[In/out\\|x]] |"), note("b", "In/out")];
    expect(written(all[0]!, all)).toBe("| A |\n| - |\n| [[In_out\\|x]] |\n");
  });

  it("links to the name a file got", () => {
    const all = [note("a", "Home", "[[In/out]], [[In/out#Way|x]] and [[Plan]]"), note("b", "In/out"), note("c", "Plan")];
    expect(written(all[0]!, all)).toBe("[[In_out|In/out]], [[In_out#Way|x]] and [[Plan]]\n");
  });

  it("links with the whole path to a note whose name another file has too", () => {
    const folders = [{ id: "x", name: "Day 1", parentId: null }, { id: "y", name: "Day 2", parentId: null }];
    const notes = [note("a", "Home", "[[Day 1/Notes#Top|first]]"), note("b", "Notes", "", { folderId: "x" }), note("c", "Notes", "", { folderId: "y" })];
    const names = new Map(layOut({ notes, folders }).map((one) => [one.note.id, one.names]));
    expect(fileText(notes[0]!, new NoteIndex(notes, folders), names, [])).toBe("[[Day 1/Notes#Top|first]]\n");
  });

  it("tells names apart that only differ in case, and one at the top", () => {
    const folders = [{ id: "x", name: "Day", parentId: null }];
    const notes = [note("a", "Home", "[[/rose]] [[Day/Rose]]", { folderId: "x" }), note("b", "rose"), note("c", "Rose", "", { folderId: "x" })];
    const names = new Map(layOut({ notes, folders }).map((one) => [one.note.id, one.names]));
    expect(fileText(notes[0]!, new NoteIndex(notes, folders), names, [])).toBe("[[/rose]] [[Day/Rose]]\n");
  });

  it("shows a picture by its stored name, and the files the text does not have under it", () => {
    const one = note("a", "Home", "![[bed.png|300]]");
    const files = [{ id: "1", name: "bed.png", mime: "", size: 1, stored: "bed 2.png" }, { id: "2", name: "x.pdf", mime: "", size: 1, stored: "x.pdf" }];
    expect(written(one, [one], files)).toBe("![[bed 2.png|300]]\n\n![[x.pdf]]\n");
  });

  it("writes plain fields and never a secret", () => {
    const one = note("a", "Home", "t", { fields: [{ name: "Phone", kind: "text", value: "1" }, { name: "PIN", kind: "hidden", value: "4471" }, { name: "Code", kind: "totp", value: "JBSW" }] });
    expect(written(one, [one])).toBe("t\n\n**Phone:** 1\n");
    expect(countSecrets([one])).toBe(2);
  });

  it("gives properties their lines back", () => {
    const one = note("a", "Home", "```yaml\ntags: a\n```\nText");
    expect(written(one, [one])).toBe("---\ntags: a\n---\nText\n");
  });
});
