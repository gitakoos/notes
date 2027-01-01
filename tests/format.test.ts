import { describe, expect, it } from "vitest";
import { counted, formatAge, formatMoment, formatShortDate, formatSize, formatTime, readDate } from "../src/format";
import { TEXT } from "../src/text";

/** A moment of the clock here, as the app keeps it. */
const here = (local: string): string => new Date(local).toISOString();

describe("counted", () => {
  it("has one word for one thing and another for more", () => {
    expect(counted(1, "folder", "folders")).toBe("1 folder");
    expect(counted(0, "folder", "folders")).toBe("0 folders");
    expect(counted(3, "folder", "folders")).toBe("3 folders");
  });

  it("knows the Polish word for 2 to 4", () => {
    const polish = new Intl.PluralRules("pl");
    expect(counted(1, "folder", "foldery|folderów", polish)).toBe("1 folder");
    expect(counted(3, "folder", "foldery|folderów", polish)).toBe("3 foldery");
    expect(counted(5, "folder", "foldery|folderów", polish)).toBe("5 folderów");
    expect(counted(13, "folder", "foldery|folderów", polish)).toBe("13 folderów");
  });
});

describe("formatShortDate", () => {
  const now = new Date(2026, 11, 23, 12, 0);

  it("writes the time of a note changed today", () => {
    expect(formatShortDate(here("2026-12-23T09:05:00"), now)).toBe("09:05");
  });

  it("leaves the year out in this year", () => {
    const short = formatShortDate(here("2026-12-22T23:59:00"), now);
    expect(short).toMatch(/22/);
    expect(short).not.toMatch(/2026/);
  });

  it("writes the year of an older note", () => {
    expect(formatShortDate(here("2025-12-23T09:05:00"), now)).toMatch(/2025/);
  });

  it("gives an empty string for something that is not a date", () => {
    expect(formatShortDate("nem dátum", now)).toBe("");
  });
});

describe("formatMoment", () => {
  const now = new Date(2026, 11, 23, 12, 0);

  it("writes the day and the time, without this year", () => {
    const moment = formatMoment(here("2026-12-20T18:05:00"), now);
    expect(moment).toMatch(/20.* 18:05$/);
    expect(moment).not.toMatch(/2026/);
  });

  it("gives an empty string for something that is not a date", () => {
    expect(formatMoment("nem dátum", now)).toBe("");
  });
});

describe("formatAge", () => {
  const now = new Date(2026, 11, 23, 0, 30);

  it("goes by calendar days, not by hours", () => {
    expect(formatAge(here("2026-12-23T00:05:00"), now)).toBe(TEXT.sinceToday);
    expect(formatAge(here("2026-12-22T23:59:00"), now)).toBe(TEXT.yesterday);
  });

  it("puts a week and a month together", () => {
    expect(formatAge(here("2026-12-21T10:00:00"), now)).toBe(TEXT.lastWeek);
    expect(formatAge(here("2026-12-16T10:00:00"), now)).toBe(TEXT.lastWeek);
    expect(formatAge(here("2026-12-15T10:00:00"), now)).toBe(TEXT.lastMonth);
    expect(formatAge(here("2026-11-23T10:00:00"), now)).toBe(TEXT.lastMonth);
  });

  it("names the months of this year and the years before", () => {
    expect(formatAge(here("2026-11-22T10:00:00"), now)).toBe("November");
    expect(formatAge(here("2025-12-23T10:00:00"), now)).toBe("2025");
  });

  it("takes a date a little ahead of this clock as today", () => {
    expect(formatAge(here("2026-12-24T08:00:00"), now)).toBe(TEXT.sinceToday);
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

it("takes a date from the CLI for UTC", () => {
  expect(readDate("2026-12-31T20:35:12")?.toISOString()).toBe("2026-12-31T20:35:12.000Z");
  expect(readDate("2026-12-31 20:35:12")?.toISOString()).toBe("2026-12-31T20:35:12.000Z");
  expect(readDate("2026-12-31T20:35:12.500+01:00")?.toISOString()).toBe("2026-12-31T19:35:12.500Z");
});
