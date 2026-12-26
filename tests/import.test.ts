import { describe, expect, it } from "vitest";
import { batches, Places, prepare, sorted, type Found } from "../src/pass/import";

const found = (id: number, place: string): Found => ({ id, place, size: 1, created: null, modified: null });
const files = [found(1, "Garden/Tomatoes.md"), found(2, "Garden/Watering.md"), found(3, "Pictures/bed.png"), found(4, "Garden/bed.png"), found(5, "Home.md"), found(6, "Pictures/plan [1].pdf")];
const places = new Places(files);
const text = (place: string, raw: string): string => prepare(place, raw, places).text;

describe("sorted", () => {
  it("finds the notes and the folders they need, the upper ones first", () => {
    const { notes, others, folders } = sorted([found(1, "a/b/c.md"), found(2, "d/x.png"), found(3, "e.MD")]);
    expect(notes.map(({ id }) => id)).toEqual([1, 3]);
    expect(others.map(({ id }) => id)).toEqual([2]);
    expect(folders).toEqual(["a", "a/b"]);
  });
});

describe("prepare", () => {
  it("takes the title and the folder from the place", () => {
    expect(prepare("Garden/Tomatoes.md", "x", places)).toMatchObject({ title: "Tomatoes", folder: "Garden" });
  });

  it("keeps a link to a note, and writes a link to a file of one the same way", () => {
    expect(text("Home.md", "[[Tomatoes]] and [red ones](Garden/Tomatoes.md#Red)")).toBe("[[Tomatoes]] and [[Tomatoes#Red|red ones]]");
    expect(text("Garden/Tomatoes.md", "[Watering](Watering.md)")).toBe("[[Watering]]");
  });

  it("links to a note at the top with a / when the folder has one with its title", () => {
    const all = new Places([found(1, "A/Page.md"), found(2, "A/Index.md"), found(3, "Index.md")]);
    expect(prepare("A/Page.md", "[up](../Index.md) [[/Index]] [[A/Index]]", all).text).toBe("[[/Index|up]] [[/Index]] [[Index]]");
  });

  it("takes a folder by the name Proton keeps for it", () => {
    const all = [found(1, " A/x.md"), found(2, "y.md")];
    expect(sorted(all).folders).toEqual(["A"]);
    expect(prepare(" A/x.md", "", new Places(all)).folder).toBe("A");
  });

  it("names the folder in a link when more notes have the title", () => {
    const days = new Places([found(1, "C/Day 1/Notes.md"), found(2, "C/Day 2/Notes.md"), found(3, "Plan.md")]);
    expect(prepare("Plan.md", "[[C/Day 1/Notes]], [[Day 2/Notes|second]], [first](C/Day%201/Notes.md#Loops)", days).text).toBe("[[Day 1/Notes]], [[Day 2/Notes|second]], [[Day 1/Notes#Loops|first]]");
    expect(prepare("C/Day 1/Notes.md", "[[Notes]] [[Plan]]", days).text).toBe("[[Notes]] [[Plan]]");
  });

  it("keeps a link and a picture in one cell of a table", () => {
    expect(text("Home.md", "| A | B |\n| - | - |\n| [[Garden/Tomatoes\\|red]] | ![[Garden/bed.png\\|300]] |")).toBe("| A | B |\n| - | - |\n| [[Tomatoes\\|red]] | ![[bed.png\\|300]] |");
  });

  it("takes the picture beside the note before another one with its name", () => {
    const { files: enclosed } = prepare("Garden/Tomatoes.md", "![[bed.png]]", places);
    expect(enclosed.map(({ file, name }) => [file.id, name])).toEqual([[4, "bed.png"]]);
  });

  it("gives two pictures with one name different names", () => {
    const note = prepare("Garden/Tomatoes.md", "![[bed.png]] ![](x) ![top](../Pictures/bed.png)", places);
    expect(note.files.map(({ name }) => name).sort()).toEqual(["bed 2.png", "bed.png"]);
    expect(new Set(note.text.match(/!\[\[[^\]]+\]\]/g)).size).toBe(2);
  });

  it("keeps the width of a picture and reads an encoded address", () => {
    expect(text("Home.md", "![[Pictures/bed.png|300]]")).toBe("![[bed.png|300]]");
    expect(text("Home.md", "[plan](Pictures/plan%20%5B1%5D.pdf)")).toBe("![[plan 1 .pdf]]");
  });

  it("leaves alone what is elsewhere, in code or not there", () => {
    const raw = "[a](https://a.b/Home.md) `[[Tomatoes|x]]` [[Nobody]] [b](gone.md)";
    expect(text("Home.md", raw)).toBe(raw);
  });

  it("keeps the properties at the start as a block of code", () => {
    expect(text("Home.md", "---\r\ntags: [a]\r\n---\r\nText")).toBe("```yaml\ntags: [a]\n```\nText");
    expect(text("Home.md", "---\n---\nText")).toBe("Text");
  });
});

describe("batches", () => {
  it("starts a new part at the count or the size", () => {
    expect(batches([1, 1, 1], (size) => size, 2, 10)).toEqual([[1, 1], [1]]);
    expect(batches([6, 6, 20], (size) => size, 5, 10)).toEqual([[6], [6], [20]]);
    expect(batches([], () => 1, 2, 2)).toEqual([]);
  });
});
