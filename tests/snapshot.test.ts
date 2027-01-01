import { describe, expect, it } from "vitest";
import type { Note } from "../src/pass/model";
import { packChanges, packSnapshot, unpackSnapshot, type Snapshot } from "../src/pass/snapshot";

const note = (itemId: string | null, over: Partial<Note> = {}): Note => ({ id: itemId ?? "new-1", itemId, shareId: "s", folderId: null, title: "t", text: "x", fields: [], hasFiles: false, created: "", modified: "2026-01-01", ...over });
const snapshot = (notes: Note[]): Snapshot => ({ account: { id: "u", name: "n" }, vaults: [{ name: "V", shareId: "s" }], contents: { s: { folders: [], notes } }, uploads: [], recent: ["a"], readAt: { s: 5 }, files: {}, assistantVaults: [] });
const roundTrip = (notes: Note[]): Note[] | undefined => unpackSnapshot(packSnapshot(snapshot(notes), "1"), null)?.snapshot.contents.s?.notes;

describe("the kept snapshot", () => {
  it("comes back as it was", () => {
    expect(unpackSnapshot(packSnapshot(snapshot([note("a")]), "1"), null)?.snapshot).toEqual(snapshot([note("a")]));
  });

  it("never holds hidden values or one-time code secrets", () => {
    const packed = packSnapshot(snapshot([note("a", { fields: [{ name: "h", kind: "hidden", value: "SECRET-1" }, { name: "o", kind: "totp", value: "SECRET-2" }, { name: "p", kind: "text", value: "plain" }] })]), "1");
    expect(packed).not.toContain("SECRET");
    expect(packed).toContain("plain");
  });

  it("holds a hidden value changed here until Proton has it, and what was on its way waits again", () => {
    const waiting = [{ id: "c", kind: "field" as const, from: null, to: { name: "h", kind: "hidden" as const, value: "NEW" }, mark: "pending" as const, tried: true }];
    expect(roundTrip([note("a", { waiting })])?.[0]?.waiting).toEqual([{ ...waiting[0], mark: undefined }]);
  });

  it("keeps a note that was being saved as one still to save", () => {
    expect(roundTrip([note("a", { local: "pending" })])?.[0]?.local).toBe("dirty");
  });

  it("leaves out a note nothing was written in", () => {
    expect(roundTrip([note(null, { local: "draft" })])).toEqual([]);
  });

  it("opens a copy kept by an older version and drops its earlier versions", () => {
    const old = JSON.stringify({ format: 1, ...snapshot([note("a")]), history: { a: [{ title: "t", text: "old", seen: "" }] } });
    expect(unpackSnapshot(old, null)?.snapshot).toEqual(snapshot([note("a")]));
  });

  it("is null when there is none", () => {
    expect(unpackSnapshot(null, null)).toBeNull();
  });

  it("is an error when it is broken or from an unknown format, so it is not taken for empty", () => {
    expect(() => unpackSnapshot("{", null)).toThrow();
    expect(() => unpackSnapshot('{"format":99}', null)).toThrow("unknown format");
  });

  it("keeps what was sent of a note whose save had no answer", () => {
    const sent = { title: "t", text: "x", known: ["b"] };
    expect(roundTrip([note(null, { local: "failed", sent })])?.[0]?.sent).toEqual(sent);
  });
});

describe("the changes beside the kept snapshot", () => {
  const [a, b] = [note("a"), note("b")];
  const before = snapshot([a, b]);
  const whole = packSnapshot(before, "1");
  const after = (notes: Note[]): Snapshot => ({ ...before, contents: { s: { folders: [], notes } } });
  const opened = (changes: string) => unpackSnapshot(whole, changes)!.snapshot;

  it("hold only the note that changed", () => {
    const changes = packChanges(after([{ ...a, text: "new words" }, b]), before.contents, "1");
    expect(changes).toContain("new words");
    expect(changes).not.toContain('"id":"b"');
    expect(opened(changes).contents.s!.notes.map(({ id, text }) => [id, text])).toEqual([["a", "new words"], ["b", "x"]]);
  });

  it("add a new note and take away one that is gone", () => {
    const changes = packChanges(after([note(null), b]), before.contents, "1");
    expect(opened(changes).contents.s!.notes.map(({ id }) => id)).toEqual(["new-1", "b"]);
  });

  it("add a new vault and take away one that is gone", () => {
    const changes = packChanges({ ...before, contents: { t: { folders: [], notes: [a] } } }, before.contents, "1");
    expect(Object.keys(opened(changes).contents)).toEqual(["t"]);
  });

  it("are left out when they belong to an earlier writing of everything", () => {
    const changes = packChanges(after([{ ...a, text: "old words" }, b]), before.contents, "0");
    expect(opened(changes).contents.s!.notes[0]?.text).toBe("x");
  });

  it("never hold hidden values", () => {
    const changes = packChanges(after([{ ...a, fields: [{ name: "h", kind: "hidden", value: "SECRET" }] }, b]), before.contents, "1");
    expect(changes).not.toContain("SECRET");
  });

  it("leave out the hidden value Proton has of a field that waits with a new one", () => {
    const from = { name: "h", kind: "hidden" as const, value: "OLD-1" };
    const waiting = [{ id: "c", kind: "field" as const, from, to: { ...from, value: "NEW-1" } }];
    const packed = packSnapshot(snapshot([note("a", { fields: [from], waiting })]), "1");
    expect(packed).not.toContain("OLD-1");
    expect(packed).toContain("NEW-1");
  });

  it("do not bring back when something was saved, which says nothing after a new start", () => {
    const changes = packChanges(after([{ ...a, savedAt: 9e15, movedAt: 9e15 }, b]), before.contents, "1");
    expect(opened(changes).contents.s!.notes[0]?.savedAt).toBeUndefined();
    expect(opened(changes).contents.s!.notes[0]?.movedAt).toBeUndefined();
  });
});

it("a copy from before the lists of files were kept opens without them", () => {
  const { files: _, ...old } = JSON.parse(packSnapshot(snapshot([]), "1")) as Snapshot;
  expect(unpackSnapshot(JSON.stringify(old), null)?.snapshot.files).toEqual({});
});
