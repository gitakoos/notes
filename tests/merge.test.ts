import { describe, expect, it } from "vitest";
import { findSaved, mergeFolders, mergeNotes, mergeVaults } from "../src/pass/merge";
import type { Folder, Note } from "../src/pass/model";

const note = (itemId: string | null, over: Partial<Note> = {}): Note => ({ id: itemId ?? "new-1", itemId, shareId: "s", folderId: null, title: "t", text: "x", fields: [], hasFiles: false, created: "", modified: "", ...over });
const none = new Set<string>();

describe("findSaved", () => {
  it("finds the new note with the same title and text", () => {
    const saved = note("b", { text: "x\n" });
    expect(findSaved([note("a"), saved], { title: "t", text: "x" }, ["a"])).toBe(saved);
  });

  it("does not take a note that was there before", () => {
    expect(findSaved([note("a")], { title: "t", text: "x" }, ["a"])).toBeUndefined();
  });
});

describe("mergeNotes", () => {
  it("takes Proton's version of a note that is saved", () => {
    expect(mergeNotes([note("a", { text: "new" })], [note("a", { text: "old" })], 100, none)[0]?.text).toBe("new");
  });

  it("keeps a changed note that is not saved yet", () => {
    expect(mergeNotes([note("a", { text: "old" })], [note("a", { text: "mine", local: "dirty" })], 100, none)[0]?.text).toBe("mine");
  });

  it("keeps a note saved after the reading started", () => {
    expect(mergeNotes([note("a", { text: "old" })], [note("a", { text: "mine", savedAt: 150 })], 100, none)[0]?.text).toBe("mine");
  });

  it("keeps a new note Proton does not have, first in the list", () => {
    expect(mergeNotes([note("a")], [note(null, { local: "failed" })], 100, none).map((n) => n.id)).toEqual(["new-1", "a"]);
  });

  it("keeps the app's id of a note made here", () => {
    expect(mergeNotes([note("a")], [note("a", { id: "new-1", savedAt: 50 })], 100, none).map((n) => n.id)).toEqual(["new-1"]);
  });

  it("drops a saved note Proton no longer has", () => {
    expect(mergeNotes([], [note("a", { savedAt: 50 })], 100, none)).toEqual([]);
  });

  it("makes a new note of one changed here and gone from Proton", () => {
    expect(mergeNotes([], [note("a", { text: "mine", local: "dirty" })], 100, none)).toEqual([note("a", { itemId: null, text: "mine", local: "dirty" })]);
  });

  it("takes the fields, files and folder of a changed note from Proton", () => {
    const fields = [{ name: "k", kind: "hidden" as const, value: "v" }];
    const fresh = note("a", { fields, hasFiles: true, folderId: "f" });
    expect(mergeNotes([fresh], [note("a", { text: "mine", local: "dirty" })], 100, none)).toEqual([note("a", { text: "mine", local: "dirty", fields, hasFiles: true, folderId: "f" })]);
  });

  it("does not bring back a note trashed while reading", () => {
    expect(mergeNotes([note("a"), note("b")], [note("b")], 100, new Set(["a"])).map((n) => n.id)).toEqual(["b"]);
  });
});

describe("a folder with a change on its way", () => {
  it("is not undone by a reading", () => {
    const here: Folder = { id: "f", name: "New", parentId: "g" };
    expect(mergeFolders([{ id: "f", name: "Old", parentId: null }], [here], 100, none, new Set(["f"]))).toEqual([here]);
  });
});

describe("a note put in another folder here", () => {
  it("stays there until Proton took the move", () => {
    expect(mergeNotes([note("a", { folderId: "old" })], [note("a", { folderId: "new", moving: true })], 100, none)[0]?.folderId).toBe("new");
  });

  it("stays there when the reading started before Proton took it", () => {
    expect(mergeNotes([note("a", { folderId: "old" })], [note("a", { folderId: "new", movedAt: 150 })], 100, none)[0]?.folderId).toBe("new");
  });

  it("follows Proton after that", () => {
    expect(mergeNotes([note("a", { folderId: "old" })], [note("a", { folderId: "new", movedAt: 50 })], 100, none)[0]?.folderId).toBe("old");
  });
});

describe("mergeFolders", () => {
  const folder = (id: string, over: Partial<Folder> = {}): Folder => ({ id, name: id, parentId: null, ...over });

  it("keeps one that is only here, in the order of the names", () => {
    expect(mergeFolders([folder("c"), folder("a")], [folder("b", { local: "pending" })], 100, none).map((f) => f.id)).toEqual(["a", "b", "c"]);
  });

  it("keeps the name given since the reading started", () => {
    expect(mergeFolders([folder("a", { name: "old" })], [folder("a", { name: "new", savedAt: 150 })], 100, none)[0]?.name).toBe("new");
  });

  it("drops one Proton no longer has, and one deleted here", () => {
    expect(mergeFolders([folder("a")], [folder("a"), folder("b", { savedAt: 50 })], 100, new Set(["a"]))).toEqual([]);
  });
});

describe("mergeVaults", () => {
  it("keeps a vault that is only here", () => {
    expect(mergeVaults([{ name: "B", shareId: "b" }], [{ name: "A", shareId: "new", local: "failed" }], 100).map((v) => v.shareId)).toEqual(["new", "b"]);
  });
});
