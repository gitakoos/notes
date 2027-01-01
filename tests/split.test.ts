import { describe, expect, it } from "vitest";
import { MAX_ITEM_BYTES, MAX_TEXT, weightOf } from "../src/pass/lengths";
import { splitNote, type Piece } from "../src/pass/split";

const words = (count: number): string => "word ".repeat(count).trimEnd();
const titles = (pieces: Piece[]): string[] => pieces.map(({ title }) => title);
const allFit = (pieces: Piece[]): boolean => pieces.every((piece) => piece.text.length <= MAX_TEXT && weightOf(piece) <= MAX_ITEM_BYTES);
const wordCount = (pieces: Piece[]): number => pieces.reduce((sum, { text }) => sum + (text.match(/\bword\b/g)?.length ?? 0), 0);

describe("a long note in as few parts as it takes", () => {
  it("is cut at headings, and the first part lists the others", () => {
    const text = `Intro\n\n## A\n${words(2000)}\n## B\n${words(1500)}\n## C\n${words(2500)}\n## D\nend`;
    const pieces = splitNote("Course", text, "parts");
    expect(titles(pieces)).toEqual(["Course", "Course (2): C"]);
    expect(pieces[0]!.text.endsWith("\n\n- [[Course (2): C]]")).toBe(true);
    expect(pieces[1]!.text).toBe(`## C\n${words(2500)}\n## D\nend`);
  });

  it("is cut at the headings under one that is too long itself", () => {
    const pieces = splitNote("N", `# One\n## A\n${words(3500)}\n## B\n${words(3500)}`, "parts");
    expect(titles(pieces)).toEqual(["N", "N (2): B"]);
  });

  it("is cut between paragraphs without a heading, and loses no word", () => {
    const pieces = splitNote("N", Array.from({ length: 30 }, () => words(400)).join("\n\n"), "parts");
    expect(allFit(pieces)).toBe(true);
    expect(wordCount(pieces)).toBe(12_000);
    expect(titles(pieces).slice(0, 2)).toEqual(["N", "N (2)"]);
  });

  it("does not take a # in code for a heading, and closes the code it cuts", () => {
    const code = Array.from({ length: 1500 }, (_, index) => `# step ${index} of the word`).join("\n");
    const pieces = splitNote("N", `\`\`\`bash\n${code}\n\`\`\`\nafter`, "parts");
    expect(allFit(pieces)).toBe(true);
    expect(wordCount(pieces)).toBe(1500);
    expect(pieces.map(({ text }) => text.match(/^```/gm)!.length % 2)).toEqual(pieces.map(() => 0));
    expect(pieces[1]!.text.startsWith("```bash\n# step")).toBe(true);
  });

  it("cuts one endless line, not in the middle of a sign", () => {
    const pieces = splitNote("N", "😀".repeat(30_000), "parts");
    expect(allFit(pieces)).toBe(true);
    expect(pieces.map(({ text }) => text.replace(/- \[\[.*\]\]|\n/g, "")).join("")).toBe("😀".repeat(30_000));
  });

  it("stays one note when it is short", () => {
    expect(splitNote("N", "# A\nx\n# B\ny", "parts")).toEqual([{ title: "N", text: "# A\nx\n# B\ny" }]);
  });
});

describe("a note for each heading", () => {
  it("keeps what stands before the first one in the first note", () => {
    expect(splitNote("N", "# Title\nintro\n## A\nx\n### deep\n## B [1]\ny", "headings")).toEqual([
      { title: "N", text: "# Title\nintro\n\n- [[N (2): A]]\n- [[N (3): B 1]]" },
      { title: "N (2): A", text: "## A\nx\n### deep" },
      { title: "N (3): B [1]", text: "## B [1]\ny" },
    ]);
  });

  it("leaves only the list in the first note when the text begins with one of them", () => {
    expect(splitNote("N", "## A\nx\n## B\ny", "headings")).toEqual([
      { title: "N", text: "- [[N (2): A]]\n- [[N (3): B]]" },
      { title: "N (2): A", text: "## A\nx" },
      { title: "N (3): B", text: "## B\ny" },
    ]);
  });

  it("keeps the parts of a note with the longest title apart", () => {
    const pieces = splitNote("t".repeat(200), "## A\nx\n## B\ny", "headings");
    expect(titles(pieces)).toEqual(["t".repeat(200), `${"t".repeat(193)} (2): A`, `${"t".repeat(193)} (3): B`]);
  });

  it("takes as few parts as it takes when the list of all headings would be too long itself", () => {
    const text = Array.from({ length: 900 }, (_, index) => `## Heading number ${index}\n${words(5)}`).join("\n");
    const pieces = splitNote("N", text, "headings");
    expect(allFit(pieces)).toBe(true);
    expect(pieces.length).toBeLessThan(5);
    expect(wordCount(pieces)).toBe(4500);
  });
});
