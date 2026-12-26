import { describe, expect, it } from "vitest";
import { formatAtCursor, nextLineSign, parseLines, parseMarks, plainText, previewOf, snapToMarks, toggleFormat } from "../src/pass/markdown";

const marks = (text: string) => parseMarks(text, 0, text.length);

describe("parseMarks", () => {
  it("finds nothing in plain text", () => {
    expect(marks("szia")).toEqual([]);
  });

  it("reads bold, italic, strike, underline and highlight", () => {
    expect(marks("**a** *b* ~~c~~ <u>d</u> ==e==").map((m) => m.kind)).toEqual(["bold", "italic", "strike", "underline", "mark"]);
  });

  it("tells where the signs and the marked text are", () => {
    expect(marks("x **ab**")).toEqual([{ kind: "bold", from: 2, to: 8, innerFrom: 4, innerTo: 6 }]);
  });

  it("does not read marks inside code", () => {
    expect(marks("`**a**`").map((m) => m.kind)).toEqual(["code"]);
  });

  it("reads a mark inside another, the outer one first", () => {
    expect(marks("**a *b* c**").map((m) => m.kind)).toEqual(["bold", "italic"]);
  });

  it("leaves an unclosed mark as text", () => {
    expect(marks("**a")).toEqual([]);
  });

  it("does not take a lone star between spaces for italic", () => {
    expect(marks("2 * 3")).toEqual([]);
  });

  it("does not take comparisons for a highlight", () => {
    expect(marks("a == b and c == d")).toEqual([]);
  });

  it("does not read past the end it was given", () => {
    expect(parseMarks("**a\nb**", 0, 3)).toEqual([]);
  });
});

describe("parseLines", () => {
  it("makes a line of each line, with its place", () => {
    expect(parseLines("a\n\nbc").map((l) => [l.kind, l.from, l.to])).toEqual([["text", 0, 1], ["text", 2, 2], ["text", 3, 5]]);
  });

  it("reads fenced code and does not see lists in it", () => {
    expect(parseLines("```\n- x\n```\n- y").map((l) => l.kind)).toEqual(["fence", "code", "fence", "bullet"]);
  });

  it("tells quotes, bullets and numbers, and where their content starts", () => {
    expect(parseLines("> a\n- b\n1. c").map((l) => [l.kind, l.contentFrom - l.from])).toEqual([["quote", 2], ["bullet", 2], ["number", 3]]);
  });

  it("reads the depth of a list item in steps of two spaces", () => {
    expect(parseLines("    - x")[0]?.indent).toBe(2);
  });
});

describe("nextLineSign", () => {
  it("goes on with a bullet, a quote and the next number", () => {
    expect(nextLineSign("  - a")).toEqual({ sign: "  - ", ends: false });
    expect(nextLineSign("> a")).toEqual({ sign: "> ", ends: false });
    expect(nextLineSign("9. a")).toEqual({ sign: "10. ", ends: false });
  });

  it("ends the list on an empty item", () => {
    expect(nextLineSign("- ")).toEqual({ sign: "", ends: true });
  });

  it("adds nothing after plain text", () => {
    expect(nextLineSign("a")).toEqual({ sign: "", ends: false });
  });
});

describe("snapToMarks", () => {
  it("moves a selection with the hidden signs onto the marked text", () => {
    expect(snapToMarks("a **bc** d", 2, 8)).toEqual([4, 6]);
  });

  it("leaves a part of a mark as it is", () => {
    expect(snapToMarks("a **bc** d", 4, 5)).toEqual([4, 5]);
  });
});

describe("toggleFormat", () => {
  it("wraps the selection in bold", () => {
    expect(toggleFormat("egy kettő hár", 4, 9, "bold")).toEqual({ text: "egy **kettő** hár", start: 6, end: 11 });
  });

  it("takes the bold off when the selection sits inside it", () => {
    expect(toggleFormat("egy **kettő** hár", 6, 11, "bold")).toEqual({ text: "egy kettő hár", start: 4, end: 9 });
  });

  it("takes the bold off when the selection includes the marks", () => {
    expect(toggleFormat("egy **kettő** hár", 4, 13, "bold")).toEqual({ text: "egy kettő hár", start: 4, end: 9 });
  });

  it("does nothing for an empty selection", () => {
    expect(toggleFormat("abc", 1, 1, "bold")).toEqual({ text: "abc", start: 1, end: 1 });
  });

  it("wraps in italic, strike, underline and code", () => {
    expect(toggleFormat("ab", 0, 2, "italic").text).toBe("*ab*");
    expect(toggleFormat("ab", 0, 2, "strike").text).toBe("~~ab~~");
    expect(toggleFormat("ab", 0, 2, "underline").text).toBe("<u>ab</u>");
    expect(toggleFormat("ab", 0, 2, "code").text).toBe("`ab`");
  });

  it("quotes every line the selection touches", () => {
    expect(toggleFormat("a\nb\nc", 2, 5, "quote").text).toBe("a\n> b\n> c");
  });

  it("takes the quote off again", () => {
    expect(toggleFormat("> a\n> b", 0, 7, "quote").text).toBe("a\nb");
  });

  it("makes a list of the lines", () => {
    expect(toggleFormat("a\nb", 0, 3, "list").text).toBe("- a\n- b");
  });

  it("fences the lines as a code block and unfences them", () => {
    const fenced = toggleFormat("x\ny", 0, 3, "codeblock");
    expect(fenced.text).toBe("```\nx\ny\n```");
    expect(toggleFormat(fenced.text, fenced.start, fenced.end, "codeblock").text).toBe("x\ny");
  });
});

describe("toggleFormat on words and lines", () => {
  it("highlights a selection and takes it off again", () => {
    expect(toggleFormat("egy fontos szó", 4, 10, "mark")).toEqual({ text: "egy ==fontos== szó", start: 6, end: 12 });
    expect(toggleFormat("egy ==fontos== szó", 6, 12, "mark").text).toBe("egy fontos szó");
  });

  it("leaves the space a double click selects out of the mark", () => {
    expect(toggleFormat("egy fontos szó", 4, 11, "bold").text).toBe("egy **fontos** szó");
  });

  it("marks every line of a selection on its own, after the list mark", () => {
    expect(toggleFormat("első\n\n- második", 0, 15, "bold").text).toBe("**első**\n\n- **második**");
  });

  it("takes the mark off when every selected line has it", () => {
    expect(toggleFormat("**első**\n- **második**", 0, 22, "bold").text).toBe("első\n- második");
  });

  it("does nothing for a selection of spaces", () => {
    expect(toggleFormat("a   b", 1, 3, "bold").text).toBe("a   b");
  });
});

describe("formatAtCursor", () => {
  it("marks the word the cursor is in and leaves the cursor in it", () => {
    expect(formatAtCursor("egy fontos szó", 6, "bold")).toEqual({ text: "egy **fontos** szó", start: 8, end: 8 });
  });

  it("takes the mark off the word the cursor is in", () => {
    expect(formatAtCursor("egy **fontos** szó", 8, "bold")).toEqual({ text: "egy fontos szó", start: 6, end: 6 });
  });

  it("opens a mark for what is typed next", () => {
    expect(formatAtCursor("egy ", 4, "mark")).toEqual({ text: "egy ====", start: 6, end: 6 });
  });

  it("closes a mark that is still empty", () => {
    expect(formatAtCursor("egy ====", 6, "mark")).toEqual({ text: "egy ", start: 4, end: 4 });
  });

  it("makes a list of the line and back", () => {
    expect(formatAtCursor("a\ntej\nb", 4, "list")).toEqual({ text: "a\n- tej\nb", start: 6, end: 6 });
    expect(formatAtCursor("a\n- tej\nb", 6, "list")).toEqual({ text: "a\ntej\nb", start: 4, end: 4 });
  });

  it("starts a list in an empty note", () => {
    expect(formatAtCursor("", 0, "list")).toEqual({ text: "- ", start: 2, end: 2 });
  });

  it("keeps the cursor on its line when the sign before it goes", () => {
    expect(formatAtCursor("a\n> b", 2, "quote")).toEqual({ text: "a\nb", start: 2, end: 2 });
  });

  it("puts the sign on an empty first line", () => {
    expect(formatAtCursor("\na", 0, "list")).toEqual({ text: "- \na", start: 2, end: 2 });
  });

  it("takes the sign off an item that is indented or has a star", () => {
    expect(formatAtCursor("  - tej", 5, "list")).toEqual({ text: "  tej", start: 3, end: 3 });
    expect(formatAtCursor("* tej", 5, "list")).toEqual({ text: "tej", start: 3, end: 3 });
  });

  it("puts a sign in the place of another one", () => {
    expect(formatAtCursor("1. tej", 6, "list")).toEqual({ text: "- tej", start: 5, end: 5 });
    expect(formatAtCursor("- tej", 5, "quote")).toEqual({ text: "> tej", start: 5, end: 5 });
    expect(formatAtCursor("> tej", 5, "list")).toEqual({ text: "- tej", start: 5, end: 5 });
  });

  it("marks after the sign of a list, not before it", () => {
    expect(formatAtCursor("- tej", 0, "bold")).toEqual({ text: "- **tej**", start: 4, end: 4 });
  });

  it("opens italic in an empty bold and closes it again", () => {
    expect(formatAtCursor("****", 2, "italic")).toEqual({ text: "******", start: 3, end: 3 });
    expect(formatAtCursor("******", 3, "italic")).toEqual({ text: "****", start: 2, end: 2 });
  });

  it("leaves the text of a code block without marks", () => {
    expect(formatAtCursor("```\nls\n```", 5, "bold")).toEqual({ text: "```\nls\n```", start: 5, end: 5 });
  });

  it("takes the fences of the code block the cursor is in away", () => {
    expect(formatAtCursor("a\n```\nls\ncd\n```\nb", 10, "codeblock")).toEqual({ text: "a\nls\ncd\nb", start: 6, end: 6 });
    expect(formatAtCursor("```\n\n```", 4, "codeblock")).toEqual({ text: "", start: 0, end: 0 });
    expect(formatAtCursor("```\nls", 6, "codeblock")).toEqual({ text: "ls", start: 2, end: 2 });
  });

  it("puts the line in a code block", () => {
    expect(formatAtCursor("a\nls\nb", 4, "codeblock")).toEqual({ text: "a\n```\nls\n```\nb", start: 8, end: 8 });
  });
});

describe("plainText", () => {
  it("leaves the pictures out", () => {
    expect(plainText("see ![[a.png|300]] here\n![[b.png]]\nLeaky tap")).toBe("see  here\n\nLeaky tap");
  });

  it("takes the marks off", () => {
    expect(plainText("**egy** *kettő* ~~három~~ `négy` <u>öt</u>")).toBe("egy kettő három négy öt");
  });

  it("takes off the quote, list and fence marks", () => {
    expect(plainText("> idézet\n- elem\n```\nkód\n```")).toBe("idézet\nelem\nkód");
  });

  it("leaves plain text as it is", () => {
    expect(plainText("a\n\nb")).toBe("a\n\nb");
  });
});

describe("headings, tasks, lines and tables", () => {
  const kinds = (src: string): string[] => parseLines(src).map(({ kind }) => kind);

  it("knows a heading and its level, not a tag", () => {
    expect(parseLines("## Beds")[0]).toMatchObject({ kind: "heading", indent: 2, contentFrom: 3 });
    expect(kinds("#garden")).toEqual(["text"]);
  });

  it("knows an open and a done task", () => {
    expect(parseLines("- [ ] a")[0]).toMatchObject({ kind: "task", isDone: false, boxAt: 3, contentFrom: 6 });
    expect(parseLines("  1. [x] a")[0]).toMatchObject({ kind: "task", isDone: true, indent: 1 });
    expect(kinds("- [a] b")).toEqual(["bullet"]);
  });

  it("knows a line across, but not in a table", () => {
    expect(kinds("---")).toEqual(["rule"]);
    expect(kinds("a|b\n---|---")).toEqual(["row", "columns"]);
  });

  it("knows a table only when the head and the dashes fit", () => {
    expect(kinds("| a | b |\n| --- | --- |\n| c | d |\nend")).toEqual(["row", "columns", "row", "text"]);
    expect(kinds("| a | b |\n| --- |")).toEqual(["text", "text"]);
    expect(kinds("```\n| a |\n| --- |\n```")).toEqual(["fence", "code", "code", "fence"]);
  });

  it("does not end a cell at a line after a backslash", () => {
    expect(parseLines("| a \\| b | c |\n| --- | --- |")[0]!.row!.cells).toHaveLength(2);
  });

  it("goes on with an open task", () => {
    expect(nextLineSign("- [x] a")).toEqual({ sign: "- [ ] ", ends: false });
    expect(nextLineSign("- [ ] ")).toEqual({ sign: "", ends: true });
  });

  it("reads them as plain words", () => {
    expect(plainText("# Beds\n- [x] dig\n---\n| a | b |\n| --- | --- |\n| c | **d** |")).toBe("Beds\ndig\na\tb\nc\td");
  });
});

describe("links and marks of other editors", () => {
  const kinds = (src: string): string[] => parseMarks(src, 0, src.length).map(({ kind }) => kind);

  it("knows a link to a note, a picture and an address", () => {
    expect(parseMarks("[[Garden|beds]]", 0, 15)[0]).toMatchObject({ kind: "link", target: "Garden", innerFrom: 9, innerTo: 13 });
    expect(parseMarks("![[bed.png|300]]", 0, 16)[0]).toMatchObject({ kind: "image", target: "bed.png" });
    expect(parseMarks("[here](https://a.b)", 0, 19)[0]).toMatchObject({ kind: "web", target: "https://a.b", innerFrom: 1, innerTo: 5 });
  });

  it("knows bold and italic with low lines, not a name that has them", () => {
    expect(kinds("__a__ _b_")).toEqual(["bold", "italic"]);
    expect(kinds("snake_case_name and /_next/_x")).toEqual([]);
  });

  it("does not look for marks in a link", () => {
    expect(kinds("[[a*b*c]]")).toEqual(["link"]);
  });
});

describe("a sign for the line", () => {
  it("makes a list a checklist and takes it off", () => {
    expect(toggleFormat("- a\n- b", 0, 7, "task").text).toBe("- [ ] a\n- [ ] b");
    expect(toggleFormat("- [ ] a", 0, 7, "task").text).toBe("a");
  });

  it("makes a heading smaller each time, then text", () => {
    expect(formatAtCursor("a", 1, "heading").text).toBe("# a");
    expect(formatAtCursor("# a", 3, "heading").text).toBe("## a");
    expect(formatAtCursor("### a", 5, "heading").text).toBe("a");
  });
});

describe("previewOf", () => {
  const plain = (text: string) => ({ text, isMarked: false });

  it("has the first lines with words in them, without their signs", () => {
    expect(previewOf("# Rooms\n\n---\n**Study** is [[Paint|green]]\nHall", 2)).toEqual([{ words: [plain("Rooms")] }, { words: [plain("Study"), plain(" is "), plain("green")] }]);
  });

  it("tells what is highlighted, also inside another mark", () => {
    expect(previewOf("a ==b== **==c==**", 1)).toEqual([{ words: [plain("a "), { text: "b", isMarked: true }, plain(" "), { text: "c", isMarked: true }] }]);
  });

  it("gives a task its box", () => {
    expect(previewOf("- [ ] salt\n- [x] bulbs", 5)).toEqual([
      { words: [plain("salt")], box: "open" },
      { words: [plain("bulbs")], box: "done" },
    ]);
  });

  it("leaves out a picture and puts a space between the cells of a table", () => {
    expect(previewOf("![[plan.png]]\n| a | b |\n| --- | --- |", 5)).toEqual([{ words: [plain("a"), plain(" "), plain("b")] }]);
  });
});
