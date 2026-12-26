import { beforeEach, describe, expect, it, vi } from "vitest";
import { dropPicture, forgetPictures, holdPicture, pictureOf } from "../src/pictures";
import type { Note } from "../src/pass/model";

const NOTE = { id: "n1", shareId: "s1", itemId: null, waiting: [] } as unknown as Note;
const isKept = (): boolean => typeof pictureOf(NOTE, undefined, "a.png") === "object";

describe("the pictures kept in memory", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    dropPicture("n1", "a.png");
    holdPicture("n1", "a.png", new Uint8Array([1, 2, 3]));
  });

  it("stay while their note is open", () => {
    forgetPictures("n1", 3_600_000);
    expect(isKept()).toBe(true);
  });

  it("stay for a short look at another note", () => {
    forgetPictures("n2", 299_999);
    expect(isKept()).toBe(true);
  });

  it("go five minutes after their note was left", () => {
    forgetPictures("n1", 1_000_000);
    forgetPictures(null, 1_299_999);
    expect(isKept()).toBe(true);
    forgetPictures(null, 1_300_000);
    expect(isKept()).toBe(false);
  });
});
