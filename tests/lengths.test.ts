import { describe, expect, it } from "vitest";
import { fits, isNear, MAX_TEXT, weightOf } from "../src/pass/lengths";

describe("how much more fits", () => {
  it("is not told while there is room", () => {
    expect(isNear(179, 200)).toBe(false);
  });

  it("is told for the last tenth", () => {
    expect(isNear(180, 200)).toBe(true);
  });
});

describe("a longer text", () => {
  it("goes in up to the limit", () => {
    expect(fits(25_000, 24_999, MAX_TEXT)).toBe(true);
  });

  it("does not go in over the limit", () => {
    expect(fits(25_001, 25_000, MAX_TEXT)).toBe(false);
  });

  it("goes in when it is shorter than the one that is too long already", () => {
    expect(fits(30_000, 30_001, MAX_TEXT)).toBe(true);
  });
});

describe("what a note takes of the room of an item", () => {
  it("counts bytes, so a letter with an accent is two", () => {
    expect(weightOf({ title: "é", text: "abc" })).toBe(5);
  });

  it("has the fields in it", () => {
    expect(weightOf({ title: "", text: "", fields: [{ name: "a", value: "12" }] })).toBe(43);
  });
});
