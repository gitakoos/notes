import { describe, expect, it } from "vitest";
import { cleanTitle, dailyTitle, titleFrom } from "../src/pass/title";

describe("dailyTitle", () => {
  it("is the local date with two-digit month and day", () => {
    expect(dailyTitle(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

describe("cleanTitle", () => {
  it("makes a space of a tab or a new line", () => {
    expect(cleanTitle(" a\tb\nc ")).toBe("a b c");
  });

  it("cuts a title at 500 characters", () => {
    expect(cleanTitle("a".repeat(501))).toHaveLength(500);
  });
});

describe("titleFrom", () => {
  it("is the first line that has text", () => {
    expect(titleFrom("\n  Bevásárlás \ntej")).toBe("Bevásárlás");
  });

  it("is empty for an empty text", () => {
    expect(titleFrom(" \n ")).toBe("");
  });

  it("cuts a long line at a word", () => {
    expect(titleFrom(`${"szó ".repeat(19)}hosszúszó vége`)).toBe(`${"szó ".repeat(19).trim()}…`);
  });
});
