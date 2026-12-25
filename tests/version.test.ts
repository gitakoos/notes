import { describe, expect, it } from "vitest";
import { isNewer } from "../src/pass/version";

describe("isNewer", () => {
  it("compares the numbers, not the letters", () => {
    expect(isNewer("0.10.0", "0.9.0")).toBe(true);
    expect(isNewer("0.9.0", "0.10.0")).toBe(false);
  });

  it("looks at the first number that differs", () => {
    expect(isNewer("1.0.0", "0.9.9")).toBe(true);
    expect(isNewer("0.9.9", "1.0.0")).toBe(false);
  });

  it("is false for the same version", () => {
    expect(isNewer("0.1.0", "0.1.0")).toBe(false);
  });
});
