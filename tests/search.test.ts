import { describe, expect, it } from "vitest";
import type { Note } from "../src/pass/model";
import { findInNote, findInTexts, findNotes, findRanges, fold, snippetOf } from "../src/pass/search";

const note = (id: string, title: string, text = "", fields: Note["fields"] = []): Note => ({ id, itemId: id, shareId: "s", folderId: null, title, text, fields, hasFiles: false, created: "", modified: "" });
const ids = (notes: Note[]): string[] => notes.map((n) => n.id);

const notes = [
  note("1", "Árvíztűrő tükörfúrógép", "teszt"),
  note("2", "Bevásárlás", "tej, kenyér", [{ name: "Bolt", kind: "text", value: "Spar" }]),
  note("3", "Tej", "film lista"),
  note("4", "Wifi", "", [{ name: "Jelszó", kind: "hidden", value: "titkos123" }]),
];

describe("fold", () => {
  it("drops accents and case", () => {
    expect(fold("ÁrvÍztűrő")).toBe("arvizturo");
  });
});

describe("findNotes", () => {
  it("finds nothing without a word", () => {
    expect(findNotes(notes, "   ")).toEqual({ inTitle: [], inText: [] });
  });

  it("keeps the notes with the word in the title apart from the ones with it in the text", () => {
    const { inTitle, inText } = findNotes(notes, "tej");
    expect(ids(inTitle)).toEqual(["3"]);
    expect(ids(inText)).toEqual(["2"]);
  });

  it("finds a title without the accents", () => {
    expect(ids(findNotes(notes, "arvizturo").inTitle)).toEqual(["1"]);
  });

  it("needs every word, in the title and the text together", () => {
    expect(ids(findNotes(notes, "bevasarlas kenyer").inText)).toEqual(["2"]);
    expect(findNotes(notes, "film kenyer").inText).toEqual([]);
  });

  it("finds the text of an extra field but never a hidden value", () => {
    expect(ids(findNotes(notes, "spar").inText)).toEqual(["2"]);
    expect(findNotes(notes, "titkos123")).toEqual({ inTitle: [], inText: [] });
  });
});

describe("findInTexts", () => {
  it("leaves out a note that has the word only in its title", () => {
    expect(ids(findInTexts(notes, "tej"))).toEqual(["2"]);
  });
});

describe("findRanges", () => {
  it("gives places in the original text, whatever the accents", () => {
    expect(findRanges("Túrós és turos", "turos")).toEqual([
      { from: 0, to: 5 },
      { from: 9, to: 14 },
    ]);
  });

  it("counts characters made of two units", () => {
    expect(findRanges("👍 alma", "alma")).toEqual([{ from: 3, to: 7 }]);
  });

  it("finds nothing for an empty phrase", () => {
    expect(findRanges("alma", " ")).toEqual([]);
  });
});

describe("snippetOf", () => {
  it("shows the line with the word, without the marks", () => {
    expect(snippetOf(note("9", "", "első sor\n**piros** alma"), "alma")).toEqual({ before: "piros ", hit: "alma", after: "" });
  });

  it("falls back to the first of the words that is there", () => {
    expect(snippetOf(note("9", "Bolt", "tej és vaj"), "bolt vaj")?.hit).toBe("vaj");
  });

  it("is null when the text does not have it", () => {
    expect(snippetOf(note("9", "alma"), "alma")).toBeNull();
  });
});

describe("findInNote", () => {
  it("gives every place with its line", () => {
    expect(findInNote("egy alma\nkét alma volt", "alma", 200)).toEqual([
      { from: 4, to: 8, snippet: { before: "egy ", hit: "alma", after: "" } },
      { from: 13, to: 17, snippet: { before: "két ", hit: "alma", after: " volt" } },
    ]);
  });
});
