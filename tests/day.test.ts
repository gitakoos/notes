import { describe, expect, it } from "vitest";
import { daySeconds, isoDay } from "../src/pass/day";

describe("a date field", () => {
  it("is the same day in a date input and in Proton", () => {
    expect(isoDay("1830297600")).toBe("2028-01-01");
    expect(daySeconds("2028-01-01")).toBe("1830297600");
  });

  it("can be before 1970", () => {
    expect(daySeconds("1969-12-31")).toBe("-86400");
    expect(isoDay("-86400")).toBe("1969-12-31");
  });

  it("is nothing without a day", () => {
    expect(daySeconds("")).toBeNull();
    expect(daySeconds("2028-13-01")).toBeNull();
    expect(isoDay("x")).toBe("");
  });
});
