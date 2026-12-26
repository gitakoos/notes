import { describe, expect, it } from "vitest";
import { fieldSteps, filled, pastVersions, stepsBack } from "../src/pass/history";
import type { ExtraField, PastVersion } from "../src/pass/model";

const version = (revision: number, time: number, text: string, fields: ExtraField[] = []): PastVersion => ({ revision, time, title: "A", text, fields });
const revisions = (versions: PastVersion[], text = "now", fields: ExtraField[] = []): number[] => pastVersions({ versions, unopened: 0 }, { title: "A", text, fields }).map(({ revision }) => revision);
const field = (name: string, value: string, over: Partial<ExtraField> = {}): ExtraField => ({ name, kind: "text", value, ...over });

describe("pastVersions", () => {
  it("leaves out the one the note is now", () => {
    expect(revisions([version(3, 9000, "now\n"), version(2, 5000, "old"), version(1, 1000, "first")])).toEqual([2, 1]);
  });

  it("leaves out one that is the same as the next", () => {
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

  it("lists the version a field was deleted after", () => {
    expect(revisions([version(3, 9000, "now"), version(2, 5000, "now", [field("Code", "1")])])).toEqual([2]);
  });

  it("has every deleted field in a listed version, also within one round", () => {
    const [code, pin] = [field("Code", "1"), field("Pin", "2")];
    expect(revisions([version(5, 9040, "now"), version(4, 9030, "now", [pin]), version(3, 9020, "now", [code, pin]), version(2, 9010, "now", [code])])).toEqual([3]);
  });
});

describe("fields deleted one after the other", () => {
  const [code, pin, room] = [field("Code", "1"), field("Pin", "2"), field("Room", "3")];

  it("are one line, the version that had all of them", () => {
    expect(revisions([version(5, 9040, "now"), version(4, 9030, "now", [pin]), version(3, 9020, "now", [pin, room]), version(2, 9010, "now", [code, pin, room]), version(1, 1000, "a")])).toEqual([2, 1]);
  });

  it("are one line below a later round too", () => {
    expect(revisions([version(5, 9100, "b"), version(4, 9040, "a", [pin]), version(3, 9030, "a", [pin, room]), version(2, 5000, "a", [code])])).toEqual([5, 3, 2]);
  });

  it("are still found when the version was saved twice", () => {
    expect(revisions([version(4, 9040, "now"), version(3, 9020, "now", [code]), version(2, 9010, "now", [code]), version(1, 1000, "a")])).toEqual([3, 1]);
  });

  it("stay apart when time passed between them", () => {
    expect(revisions([version(4, 9000, "now", [pin]), version(3, 5000, "now", [pin, room])])).toEqual([4, 3]);
  });
});

describe("filled", () => {
  it("takes a hidden value that is not known here from the newest version", () => {
    const away = field("Code", "", { kind: "hidden" });
    const versions = [version(1, 1000, "a", [field("Code", "old", { kind: "hidden" })]), version(2, 5000, "a", [field("Code", "new", { kind: "hidden" })])];
    expect(filled([away], { versions, unopened: 0 })).toEqual([field("Code", "new", { kind: "hidden" })]);
  });
});

describe("fieldSteps", () => {
  it("tells what is new, changed and gone, what is gone first", () => {
    const [code, changed, pin, note] = [field("Code", "1"), field("Code", "2"), field("Pin", "3"), field("Note", "4")];
    expect(fieldSteps([code, pin], [changed, note])).toEqual([
      { from: pin, to: null },
      { from: code, to: changed },
      { from: null, to: note },
    ]);
  });
});

describe("a renamed field", () => {
  it("is one step, not a deletion and a new field", () => {
    expect(fieldSteps([field("Pin", "1")], [field("Door", "1")])).toEqual([{ from: field("Pin", "1"), to: field("Door", "1") }]);
  });
});

describe("stepsBack", () => {
  it("takes no step for fields that are the same", () => {
    expect(stepsBack([field("Code", "1")], [field("Code", "1")])).toEqual([]);
  });

  it("keeps the fixed fields and never writes the security of a network", () => {
    const now = [field("ssid", "Home", { place: "ssid" }), field("security", "WPA2", { place: "security" })];
    const then = [field("ssid", "Old", { place: "ssid" }), field("security", "WPA3", { place: "security" })];
    expect(stepsBack(now, then)).toEqual([{ from: now[0], to: then[0] }]);
  });

  it("does not bring back a TOTP field without a value", () => {
    expect(stepsBack([], [field("Login", "", { kind: "totp", isEmpty: true })])).toEqual([]);
  });
});
