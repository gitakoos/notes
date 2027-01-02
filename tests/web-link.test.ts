import { describe, expect, it } from "vitest";
import { webAddress } from "../src/pass/address";
import { parseMarks, plainText } from "../src/pass/markdown";
import { nextInLink, pasteLink, toggleWebLink } from "../src/pass/web-link";

const marks = (src: string) => parseMarks(src, 0, src.length);
const targets = (src: string) => marks(src).filter(({ kind }) => kind === "web").map(({ target }) => target);

describe("an address in a text", () => {
  it("is a link by itself", () => {
    expect(marks("see https://a.eu/b_c_d now")).toEqual([{ kind: "web", from: 4, to: 22, innerFrom: 4, innerTo: 22, target: "https://a.eu/b_c_d" }]);
  });

  it("gets https when it starts with www", () => {
    expect(targets("www.a.eu")).toEqual(["https://www.a.eu"]);
  });

  it("ends before the signs of the sentence", () => {
    expect(targets("(see https://a.eu/b).")).toEqual(["https://a.eu/b"]);
    expect(targets("https://a.eu/?q=1, https://a.eu!")).toEqual(["https://a.eu/?q=1", "https://a.eu"]);
  });

  it("keeps brackets of its own", () => {
    expect(targets("https://a.eu/b_(c)")).toEqual(["https://a.eu/b_(c)"]);
    expect(targets("[words](https://a.eu/b_(c))")).toEqual(["https://a.eu/b_(c)"]);
  });

  it("hides the signs of <address>", () => {
    expect(marks("<https://a.eu>")).toEqual([{ kind: "web", from: 0, to: 14, innerFrom: 1, innerTo: 13, target: "https://a.eu" }]);
  });

  it("stays in the mark around it", () => {
    expect(marks("**https://a.eu**").map(({ kind, innerTo }) => [kind, innerTo])).toEqual([["bold", 14], ["web", 14]]);
    expect(targets("==https://a.eu/?q==")).toEqual(["https://a.eu/?q"]);
    expect(targets("_www.a.eu_ __https://b.eu__")).toEqual(["https://www.a.eu", "https://b.eu"]);
  });

  it("is none without a place to go to, in code or in a word", () => {
    expect(marks("https:// http://. www. www.a xhttps://a.eu")).toEqual([]);
    expect(targets("`https://a.eu`")).toEqual([]);
  });

  it("can have a title, which is not a part of it", () => {
    expect(targets('[words](https://a.eu "A page")')).toEqual(["https://a.eu"]);
  });

  it("is never read from the words of another link", () => {
    expect(targets("[https://a.eu](https://b.eu)")).toEqual(["https://b.eu"]);
  });

  it("shows the marks in the words of a link", () => {
    expect(marks("[**a**](https://a.eu)").map(({ kind }) => kind)).toEqual(["web", "bold"]);
    expect(plainText("[**a**](https://a.eu) https://b.eu")).toBe("a https://b.eu");
  });
});

describe("where a link goes", () => {
  it("is a web page, with or without https", () => {
    expect(webAddress("http://localhost:8080/a")).toBe("http://localhost:8080/a");
    expect(webAddress("example.com")).toBe("https://example.com");
    expect(webAddress("example.com/plan.pdf")).toBe("https://example.com/plan.pdf");
  });

  it("is not a file, a heading or another program", () => {
    expect(webAddress("plan.pdf")).toBeNull();
    expect(webAddress("files/plan.pdf")).toBeNull();
    expect(webAddress("letter.docx")).toBeNull();
    expect(webAddress("setup.exe")).toBeNull();
    expect(webAddress("#beds")).toBeNull();
    expect(webAddress("file:///C:/a.exe")).toBeNull();
    expect(webAddress("javascript:alert(1)")).toBeNull();
  });
});

describe("making a link", () => {
  it("puts the cursor where the address of the selected words goes", () => {
    expect(toggleWebLink("see here now", 4, 9)).toEqual({ text: "see [here]() now", start: 11, end: 11 });
  });

  it("starts an empty one where nothing is selected", () => {
    expect(toggleWebLink("a ", 2, 2)).toEqual({ text: "a []()", start: 3, end: 3 });
  });

  it("gives an address words", () => {
    expect(toggleWebLink("a https://a.eu", 5, 5)).toEqual({ text: "a [](https://a.eu)", start: 3, end: 3 });
  });

  it("takes a link off and leaves its words", () => {
    expect(toggleWebLink("a [b](https://a.eu) c", 4, 4)).toEqual({ text: "a b c", start: 3, end: 3 });
  });

  it("leaves the sign of the line before it", () => {
    expect(toggleWebLink("- [ ] buy it", 0, 12).text).toBe("- [ ] [buy it]()");
    expect(toggleWebLink("- [ ] buy it", 2, 3).text).toBe("- [ ] []()buy it");
  });

  it("leaves a link alone that is only a part of what is selected", () => {
    expect(toggleWebLink("see [b](https://a.eu)", 0, 21).text).toBe("see [b](https://a.eu)");
    expect(toggleWebLink("[[Note]]", 0, 8).text).toBe("[[Note]]");
  });

  it("does nothing in code or over more lines", () => {
    expect(toggleWebLink("`a b`", 1, 4).text).toBe("`a b`");
    expect(toggleWebLink("```\na\n```", 4, 5).text).toBe("```\na\n```");
    expect(toggleWebLink("a\nb", 0, 3).text).toBe("a\nb");
  });
});

describe("pasting an address over words", () => {
  it("makes a link of them", () => {
    expect(pasteLink("see here now", 4, 9, " https://a.eu/b\n")).toEqual({ text: "see [here](https://a.eu/b) now", start: 26, end: 26 });
  });

  it("writes round brackets so that the link does not end at them", () => {
    expect(pasteLink("a", 0, 1, "https://a.eu/b_(c)")?.text).toBe("[a](https://a.eu/b_%28c%29)");
  });

  it("leaves the sign of the line before it", () => {
    expect(pasteLink("- item", 0, 6, "https://a.eu")?.text).toBe("- [item](https://a.eu)");
  });

  it("leaves everything else an ordinary paste", () => {
    expect(pasteLink("`here`", 1, 5, "https://a.eu")).toBeNull();
    expect(pasteLink("| a | b |", 2, 7, "https://a.eu")).toBeNull();
    expect(pasteLink("here", 0, 0, "https://a.eu")).toBeNull();
    expect(pasteLink("here", 0, 4, "https://a.eu and more")).toBeNull();
    expect(pasteLink("here", 0, 4, "words")).toBeNull();
    expect(pasteLink("https://b.eu", 0, 12, "https://a.eu")).toBeNull();
    expect(pasteLink("[[here]]", 2, 6, "https://a.eu")).toBeNull();
    expect(pasteLink("```\nhere\n```", 4, 8, "https://a.eu")).toBeNull();
  });
});

describe("Enter in a link", () => {
  it("goes from the words to the address and then out", () => {
    expect(nextInLink("a [b]() c", 4)).toBe(6);
    expect(nextInLink("a [b](https://a.eu) c", 4)).toBe(18);
    expect(nextInLink("a [b](https://a.eu) c", 18)).toBe(19);
  });

  it("is an ordinary one anywhere else", () => {
    expect(nextInLink("a [b](https://a.eu) c", 3)).toBe(null);
    expect(nextInLink("a (b)", 4)).toBe(null);
    expect(nextInLink("`fn[0](a)`", 8)).toBe(null);
    expect(nextInLink("```\nfn[0](a)\n```", 11)).toBe(null);
    expect(nextInLink("a [[b]] c", 5)).toBe(null);
  });
});
