import { describe, expect, it } from "vitest";
import { choicesFor, matching, typedAt } from "../src/pass/typed";

const typedIn = (text: string) => typedAt(text, text.length);

describe("typedAt", () => {
  it("finds a sign at the start of a line and after a space", () => {
    expect(typedIn("/")).toEqual({ sign: "/", from: 0, words: "" });
    expect(typedIn("first\nsee @lea")).toEqual({ sign: "@", from: 10, words: "lea" });
    expect(typedIn("(@Paint col")).toEqual({ sign: "@", from: 1, words: "Paint col" });
  });

  it("finds a link that is typed", () => {
    expect(typedIn("a\nsee [[Pai")).toEqual({ sign: "[[", from: 6, words: "Pai" });
  });

  it("leaves addresses, paths and lone signs alone", () => {
    expect(typedIn("sam@example")).toBeNull();
    expect(typedIn("and/or")).toBeNull();
    expect(typedIn("https://example.com/a")).toBeNull();
    expect(typedIn("/etc/hosts")).toBeNull();
    expect(typedIn("meet @ 5")).toBeNull();
    expect(typedIn("1 / 2")).toBeNull();
  });

  it("is quiet in a code block and after it was closed", () => {
    expect(typedIn("```\n/usr")).toBeNull();
    expect(typedIn("```\na\n```\n/ta")).toEqual({ sign: "/", from: 10, words: "ta" });
  });

  it("is quiet between backticks on a line", () => {
    expect(typedIn("run `ls /h")).toBeNull();
    expect(typedIn("ran `ls` /h")).toEqual({ sign: "/", from: 9, words: "h" });
  });

  it("looks only at what is before the cursor", () => {
    expect(typedAt("/table", 3)).toEqual({ sign: "/", from: 0, words: "ta" });
  });
});

describe("matching", () => {
  const choices = [{ label: "Checklist", words: "task todo" }, { label: "List" }, { label: "Táblázat", words: "table" }];
  const labels = (typed: string) => matching(choices, typed).map(({ label }) => label);

  it("has all of them before something is typed", () => {
    expect(labels("")).toEqual(["Checklist", "List", "Táblázat"]);
  });

  it("finds a name without its accents, and by another word", () => {
    expect(labels("tab")).toEqual(["Táblázat"]);
    expect(labels("todo")).toEqual(["Checklist"]);
  });

  it("does not find the inside of a word", () => {
    expect(labels("list")).toEqual(["List"]);
  });
});

describe("the notes offered for a link", () => {
  it("has those that start with what is typed first", () => {
    expect(choicesFor(["Old lease", "Lease", "Paint"], "le")).toEqual(["Lease", "Old lease"]);
  });

  it("offers every note before something is typed, each name once", () => {
    expect(choicesFor(["Lease", "Lease", "Paint", ""], "")).toEqual(["Lease", "Paint"]);
  });
});
