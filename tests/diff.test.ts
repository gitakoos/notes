import { describe, expect, it } from "vitest";
import { countChanges, aroundChanges, diffLines, type LineChange } from "../src/pass/diff";

/** Lines as "+new", "-gone", " same", and a changed one as "~" with [-gone-] and {+new+}. */
const shown = (lines: LineChange[]): string[] =>
  lines.map(({ kind, pieces }) => ({ same: " ", new: "+", gone: "-", changed: "~" })[kind] + pieces.map((piece) => (kind !== "changed" || piece.kind === "same" ? piece.text : piece.kind === "gone" ? `[-${piece.text}-]` : `{+${piece.text}+}`)).join(""));

describe("diffLines", () => {
  it("keeps equal lines", () => expect(shown(diffLines("a\nb", "a\nb"))).toEqual([" a", " b"]));

  it("shows a line that was added", () => expect(shown(diffLines("one\nthree", "one\ntwo\nthree"))).toEqual([" one", "+two", " three"]));

  it("shows a line that was deleted", () => expect(shown(diffLines("one\ntwo\nthree", "one\nthree"))).toEqual([" one", "-two", " three"]));

  it("marks the words of a changed line", () => expect(shown(diffLines("Notice period: 30 days.", "Notice period: 60 days."))).toEqual(["~Notice period: [-30-]{+60+} days."]));

  it("finds a changed line among new ones", () => expect(shown(diffLines("Notice period: 30 days.", "Notice period: 60 days.\n\nSee the plan."))).toEqual(["~Notice period: [-30-]{+60+} days.", "+", "+See the plan."]));

  it("shows two lines with nothing in common as one gone and one new", () => expect(shown(diffLines("milk", "call the plumber"))).toEqual(["-milk", "+call the plumber"]));

  it("shows every line of a first version as new", () => expect(shown(diffLines("", "a\nb"))).toEqual(["+a", "+b"]));

  it("shows every line of an emptied text as gone", () => expect(shown(diffLines("a", ""))).toEqual(["-a"]));

  it("has nothing to show for two empty texts", () => expect(diffLines("", "")).toEqual([]));

  it("does not count empty lines at the end", () => expect(shown(diffLines("a\n\n", "a"))).toEqual([" a"]));

  it("keeps empty lines between others", () => expect(shown(diffLines("a\n\nb", "a\n\nc d"))).toEqual([" a", " ", "-b", "+c d"]));

  it("takes texts that are too long to compare as wholly different", () => {
    const before = Array.from({ length: 2100 }, (_, at) => `old ${at}`).join("\n");
    const after = Array.from({ length: 2101 }, (_, at) => `new ${at}`).join("\n");
    expect(countChanges(diffLines(before, after))).toEqual({ added: 2101, gone: 2100 });
  });
});

describe("countChanges", () => {
  it("counts a changed line as one added and one gone", () => expect(countChanges(diffLines("Notice period: 30 days.\nx", "Notice period: 60 days.\nx\ny"))).toEqual({ added: 2, gone: 1 }));
});

it("shows only the lines beside a change", () => {
  const lines = diffLines("a\nb\nc\nd\ne\nf\ng", "a\nb\nC2\nd\ne\nf\ng");
  expect(aroundChanges(lines).map(({ pieces }) => pieces.map(({ text }) => text).join(""))).toEqual(["b", "c", "C2", "d"]);
});

it("marks what is left out between two changes", () => {
  const lines = diffLines("one\nb\nc\nd\ne\ntwo", "b\nc\nd\ne");
  expect(aroundChanges(lines).map(({ pieces }) => pieces[0]!.text)).toEqual(["one", "b", "…", "e", "two"]);
});
