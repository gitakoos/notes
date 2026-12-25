import { describe, expect, it } from "vitest";
import { pastVersions } from "../src/pass/history";
import type { PastVersion } from "../src/pass/model";

const version = (revision: number, time: number, text: string): PastVersion => ({ revision, time, title: "A", text });
const revisions = (versions: PastVersion[], text = "now"): number[] => pastVersions({ versions, unopened: 0 }, { title: "A", text }).map(({ revision }) => revision);

describe("pastVersions", () => {
  it("leaves out the one the note is now", () => {
    expect(revisions([version(3, 9000, "now\n"), version(2, 5000, "old"), version(1, 1000, "first")])).toEqual([2, 1]);
  });

  it("leaves out those where only a field changed", () => {
    expect(revisions([version(3, 9000, "old"), version(2, 5000, "old"), version(1, 1000, "first")])).toEqual([3, 1]);
  });

  it("lists one round of writing once, by its last version", () => {
    expect(revisions([version(5, 9100, "d"), version(4, 9000, "c"), version(3, 8900, "b"), version(2, 5000, "a")])).toEqual([5, 2]);
  });

  it("always has the first one", () => {
    expect(revisions([version(2, 1010, "b"), version(1, 1000, "a")])).toEqual([2, 1]);
  });

  it("puts the newest first, in whatever order they come", () => {
    expect(revisions([version(1, 1000, "a"), version(2, 5000, "b")])).toEqual([2, 1]);
  });
});
