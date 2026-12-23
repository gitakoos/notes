import { describe, expect, it } from "vitest";
import { nextLineSign, parseLines, parseMarks, plainText, snapToMarks, toggleFormat } from "../src/pass/markdown";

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

describe("plainText", () => {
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
