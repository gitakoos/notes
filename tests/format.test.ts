import { describe, expect, it } from "vitest";
import { formatDate, formatSize, formatTime } from "../src/format";

describe("formatDate", () => {
  it("reads the CLI's space-separated date", () => {
    expect(formatDate("2026-12-08 09:30:00")).toMatch(/2026/);
  });

  it("reads an ISO date", () => {
    expect(formatDate("2026-12-08T09:30:00Z")).toMatch(/2026/);
  });

  it("gives an empty string for something that is not a date", () => {
    expect(formatDate("nem dátum")).toBe("");
  });
});

describe("formatSize", () => {
  it("writes small sizes in bytes", () => {
    expect(formatSize(812)).toBe("812 B");
  });

  it("writes kilobytes without a decimal from ten up", () => {
    expect(formatSize(184_320)).toBe("184 KB");
  });

  it("writes megabytes with one decimal under ten", () => {
    expect(formatSize(2_411_008)).toMatch(/^2[.,]4 MB$/);
  });
});

describe("formatTime", () => {
  it("writes hours and minutes with two digits", () => {
    expect(formatTime(new Date(2026, 11, 8, 9, 5).getTime())).toBe("09:05");
  });
});
