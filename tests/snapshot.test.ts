import { describe, expect, it } from "vitest";
import type { Note } from "../src/pass/model";
import { packSnapshot, unpackSnapshot, type Snapshot } from "../src/pass/snapshot";

const note = (itemId: string | null, over: Partial<Note> = {}): Note => ({ id: itemId ?? "new-1", itemId, shareId: "s", folderId: null, title: "t", text: "x", fields: [], hasFiles: false, created: "", modified: "2026-01-01", ...over });
const snapshot = (notes: Note[]): Snapshot => ({ account: { id: "u", name: "n" }, vaults: [{ name: "V", shareId: "s" }], contents: { s: { folders: [], notes } }, uploads: [], recent: ["a"] });
const roundTrip = (notes: Note[]): Note[] | undefined => unpackSnapshot(packSnapshot(snapshot(notes)))?.contents.s?.notes;

describe("the kept snapshot", () => {
  it("comes back as it was", () => {
    expect(unpackSnapshot(packSnapshot(snapshot([note("a")])))).toEqual(snapshot([note("a")]));
  });

  it("never holds hidden values or one-time code secrets", () => {
    const packed = packSnapshot(snapshot([note("a", { fields: [{ name: "h", kind: "hidden", value: "SECRET-1" }, { name: "o", kind: "totp", value: "SECRET-2" }, { name: "p", kind: "text", value: "plain" }] })]));
    expect(packed).not.toContain("SECRET");
    expect(packed).toContain("plain");
  });

  it("keeps a note that was being saved as one still to save", () => {
    expect(roundTrip([note("a", { local: "pending" })])?.[0]?.local).toBe("dirty");
  });

  it("leaves out a note nothing was written in", () => {
    expect(roundTrip([note(null, { local: "draft" })])).toEqual([]);
  });

  it("opens a copy kept by an older version and drops its earlier versions", () => {
    const old = JSON.stringify({ format: 1, ...snapshot([note("a")]), history: { a: [{ title: "t", text: "old", seen: "" }] } });
    expect(unpackSnapshot(old)).toEqual(snapshot([note("a")]));
  });

  it("is null when there is none", () => {
    expect(unpackSnapshot(null)).toBeNull();
  });

  it("is an error when it is broken or from an unknown format, so it is not taken for empty", () => {
    expect(() => unpackSnapshot("{")).toThrow();
    expect(() => unpackSnapshot('{"format":99}')).toThrow("unknown format");
  });

  it("keeps what was sent of a note whose save had no answer", () => {
    const sent = { title: "t", text: "x", known: ["b"] };
    expect(roundTrip([note(null, { local: "failed", sent })])?.[0]?.sent).toEqual(sent);
  });
});
