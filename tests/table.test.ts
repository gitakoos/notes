import { describe, expect, it } from "vitest";
import { cellAt, cellStop, columnRight, dropColumn, dropRow, EMPTY_TABLE, enterCell, intoCell, nextCell, rowBelow, wordsBetween, type TableEdit } from "../src/pass/table";

const TABLE = "| a | b |\n| --- | --- |\n| c | d |";
const at = (src: string, words: string) => cellAt(src, src.indexOf(words))!;
const done = (src: string, { from, to, insert }: TableEdit): string => src.slice(0, from) + insert + src.slice(to);
const picked = (src: string, edit: TableEdit): string => done(src, edit).slice(...edit.select);

describe("cellAt", () => {
  it("knows the row and the column", () => {
    expect(at(TABLE, "d")).toMatchObject({ row: 2, column: 1 });
  });

  it("is null outside a table", () => {
    expect(cellAt("a | b", 1)).toBeNull();
  });

  it("does not take a second table for the first one", () => {
    const src = `${TABLE}\n\n${TABLE}`;
    expect(cellAt(src, src.lastIndexOf("d"))!.lines).toHaveLength(3);
  });
});

describe("moving in a table", () => {
  it("goes to the next cell, over the line of dashes", () => {
    expect(picked(TABLE, nextCell(at(TABLE, "a"), false))).toBe("b");
    expect(picked(TABLE, nextCell(at(TABLE, "b"), false))).toBe("c");
  });

  it("goes back", () => {
    expect(picked(TABLE, nextCell(at(TABLE, "c"), true))).toBe("b");
  });

  it("makes a row after the last cell", () => {
    const edit = nextCell(at(TABLE, "d"), false);
    expect(done(TABLE, edit)).toBe(`${TABLE}\n|  |  |`);
    expect(edit.select[0]).toBe(TABLE.length + 3);
  });

  it("goes down with Enter in the same column", () => {
    expect(picked(TABLE, enterCell(at(TABLE, "b")))).toBe("d");
  });

  it("ends the table with Enter in an empty last row", () => {
    const src = `${TABLE}\n|  |  |`;
    expect(done(src, enterCell(cellAt(src, src.length - 5)!))).toBe(`${TABLE}\n`);
  });
});

describe("rows and columns", () => {
  it("puts a row under the head", () => {
    expect(done(TABLE, rowBelow(at(TABLE, "a")))).toBe("| a | b |\n| --- | --- |\n|  |  |\n| c | d |");
  });

  it("deletes a row, and with the head the table", () => {
    expect(done(TABLE, dropRow(at(TABLE, "c")))).toBe("| a | b |\n| --- | --- |");
    expect(done(`x\n\n${TABLE}`, dropRow(at(`x\n\n${TABLE}`, "a")))).toBe("x\n\n");
  });

  it("puts a column at the right and keeps how the others stand", () => {
    const src = "a | b\n:-- | --:\nc | d";
    expect(done(src, columnRight(src, at(src, "a")))).toBe("| a |  | b |\n| :-- | --- | --: |\n| c |  | d |");
  });

  it("deletes a column", () => {
    expect(done(TABLE, dropColumn(TABLE, at(TABLE, "d")))).toBe("| a |\n| --- |\n| c |");
  });

  it("starts empty", () => {
    expect(cellAt(EMPTY_TABLE, 2)).toMatchObject({ row: 0, column: 0 });
  });
});

describe("cellStop", () => {
  const src = `x\n${TABLE}\ny`;
  const [a, b, c, d] = ["a", "b", "c", "d"].map((letter) => src.indexOf(letter)) as [number, number, number, number];

  it("stays where a cell is", () => {
    expect(cellStop(src, b, 0)).toBe(b);
  });

  it("steps over the signs between two cells", () => {
    expect(cellStop(src, a + 2, a + 1)).toBe(b);
    expect(cellStop(src, b - 1, b)).toBe(a + 1);
  });

  it("steps from row to row, over the line of dashes", () => {
    expect(cellStop(src, b + 2, b + 1)).toBe(c);
    expect(cellStop(src, c - 1, c)).toBe(b + 1);
  });

  it("steps into the table and out of it", () => {
    expect(cellStop(src, 2, 1)).toBe(a);
    expect(cellStop(src, a - 1, a)).toBe(1);
    expect(cellStop(src, d + 2, d + 1)).toBe(src.length - 1);
  });

  it("stays in the table when nothing is under it", () => {
    expect(cellStop(TABLE, TABLE.indexOf("d") + 2, TABLE.indexOf("d") + 1)).toBe(TABLE.indexOf("d") + 1);
  });

  it("goes to the nearest cell from a click", () => {
    expect(cellStop(src, d + 3, 0)).toBe(d + 1);
  });
});

describe("intoCell", () => {
  it("keeps what comes in on one line and its signs as letters", () => {
    expect(intoCell(TABLE, TABLE.indexOf("c"), TABLE.indexOf("c"), "x | y\nz\n")).toBe("x \\| y z");
  });

  it("lets a row be written by hand", () => {
    const src = `${TABLE}\n| e `;
    expect(intoCell(src, src.length, src.length, "|")).toBe("|");
  });

  it("changes nothing outside a table", () => {
    expect(intoCell("text", 4, 4, "a | b\nc")).toBe("a | b\nc");
  });
});

describe("wordsBetween", () => {
  it("takes the words of the cells and leaves the lines between them", () => {
    expect(wordsBetween(TABLE, TABLE.indexOf("b"), TABLE.indexOf("c") + 1)).toEqual([
      { from: TABLE.indexOf("b"), to: TABLE.indexOf("b") + 1 },
      { from: TABLE.indexOf("c"), to: TABLE.indexOf("c") + 1 },
    ]);
  });

  it("leaves a whole table and what is beside it to the usual deleting", () => {
    expect(wordsBetween(TABLE, 0, TABLE.length)).toBeNull();
    expect(wordsBetween(`${TABLE}\n\nx`, TABLE.indexOf("d"), TABLE.length + 3)).toBeNull();
  });
});
