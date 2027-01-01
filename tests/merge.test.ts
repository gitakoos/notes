import { describe, expect, it } from "vitest";
import { changedElsewhere, findSaved, mergeFolders, mergeNotes, mergeVaults } from "../src/pass/merge";
import type { Folder, Note } from "../src/pass/model";

const note = (itemId: string | null, over: Partial<Note> = {}): Note => ({ id: itemId ?? "new-1", itemId, shareId: "s", folderId: null, title: "t", text: "x", fields: [], hasFiles: false, created: "", modified: "", ...over });
const none = new Set<string>();
const untouched = new Map<string, number>();

describe("the items of a kind that was not asked for", () => {
  const isLeftOut = ({ kind }: Note): boolean => kind === "wifi";

  it("go, unless something of them is not in Proton yet", () => {
    const saved = note("a", { kind: "wifi" });
    const written = note("b", { kind: "wifi", local: "dirty" });
    expect(mergeNotes([], [saved, written], 100, untouched, none, isLeftOut)).toEqual([written]);
  });

  it("stay while a move or a deletion of something in them waits", () => {
    const moving = note("a", { kind: "wifi", moving: true });
    const without = note("b", { kind: "wifi", waiting: [{ id: "c", kind: "field", from: { name: "Pin", kind: "hidden", value: "" }, to: null }] });
    expect(mergeNotes([], [moving, without], 100, untouched, none, isLeftOut)).toEqual([moving, without]);
  });

  it("do not become new ones as if they were gone from Proton", () => {
    expect(mergeNotes([], [note("a", { local: "dirty" })], 100, untouched, none, isLeftOut)[0]?.itemId).toBeNull();
    expect(mergeNotes([], [note("a", { local: "dirty", kind: "wifi" })], 100, untouched, none, isLeftOut)[0]?.itemId).toBe("a");
  });
});

describe("findSaved", () => {
  it("finds the new note with the same title and text", () => {
    const saved = note("b", { text: "x\n" });
    expect(findSaved([note("a"), saved], { title: "t", text: "x" }, ["a"])).toBe(saved);
  });

  it("does not take an item of another kind", () => {
    expect(findSaved([note("b", { kind: "custom" })], { title: "t", text: "x" }, ["a"])).toBeUndefined();
  });

  it("does not take a note that was there before", () => {
    expect(findSaved([note("a")], { title: "t", text: "x" }, ["a"])).toBeUndefined();
  });
});

describe("changedElsewhere", () => {
  const known = [{ title: "t", text: "before" }];
  const mine = (over: Partial<Note> = {}): Note => note("a", { text: "mine", local: "dirty", known, ...over });

  it("finds a note written somewhere else while it waits here", () => {
    const theirs = note("a", { text: "theirs" });
    expect(changedElsewhere([theirs], [mine()], 100)).toEqual([theirs]);
  });

  it("leaves a note Proton has as it was before the change here", () => {
    expect(changedElsewhere([note("a", { text: "before\n" })], [mine()], 100)).toEqual([]);
  });

  it("leaves a note whose save arrived without an answer", () => {
    expect(changedElsewhere([note("a", { text: "sent" })], [mine({ known: [...known, { title: "t", text: "sent" }] })], 100)).toEqual([]);
  });

  it("leaves a note changed the same way in both places", () => {
    expect(changedElsewhere([note("a", { text: "mine" })], [mine()], 100)).toEqual([]);
  });

  it("leaves a note saved after the reading started", () => {
    expect(changedElsewhere([note("a", { text: "theirs" })], [mine({ savedAt: 150 })], 100)).toEqual([]);
  });

  it("does not find the same version twice", () => {
    const theirs = note("a", { text: "theirs" });
    expect(changedElsewhere([theirs], mergeNotes([theirs], [mine()], 100, untouched), 200)).toEqual([]);
  });
});

describe("mergeNotes", () => {
  it("takes Proton's version of a note that is saved", () => {
    expect(mergeNotes([note("a", { text: "new" })], [note("a", { text: "old" })], 100, untouched)[0]?.text).toBe("new");
  });

  it("keeps a changed note that is not saved yet", () => {
    expect(mergeNotes([note("a", { text: "old" })], [note("a", { text: "mine", local: "dirty" })], 100, untouched)[0]?.text).toBe("mine");
  });

  it("keeps a note saved after the reading started", () => {
    expect(mergeNotes([note("a", { text: "old" })], [note("a", { text: "mine", savedAt: 150 })], 100, untouched)[0]?.text).toBe("mine");
  });

  it("keeps a new note Proton does not have, first in the list", () => {
    expect(mergeNotes([note("a")], [note(null, { local: "failed" })], 100, untouched).map((n) => n.id)).toEqual(["new-1", "a"]);
  });

  it("keeps the app's id of a note made here", () => {
    expect(mergeNotes([note("a")], [note("a", { id: "new-1", savedAt: 50 })], 100, untouched).map((n) => n.id)).toEqual(["new-1"]);
  });

  it("gives back the same list when nothing changed, so nothing is drawn or written for it", () => {
    const current = [note("a", { id: "new-1", savedAt: 50 }), note("b")];
    expect(mergeNotes([note("a"), note("b")], current, 100, untouched)).toBe(current);
  });

  it("gives a note back from the trash another id when the one made of it goes on under its id", () => {
    const [made, old] = mergeNotes([note("b"), note("a")], [note("b", { id: "a" })], 100, untouched);
    expect([made?.id, made?.itemId, old?.itemId]).toEqual(["a", "b", "a"]);
    expect(old?.id).not.toBe("a");
  });

  it("keeps the notes the CLI could not open, with their ids", () => {
    const current = [note("a"), note("b", { local: "dirty" })];
    expect(mergeNotes([], current, 100, untouched, new Set(["a", "b"]))).toEqual(current);
  });

  it("drops a saved note Proton no longer has", () => {
    expect(mergeNotes([], [note("a", { savedAt: 50 })], 100, untouched)).toEqual([]);
  });

  it("makes a new note of one changed here and gone from Proton", () => {
    expect(mergeNotes([], [note("a", { text: "mine", local: "dirty" })], 100, untouched)).toEqual([note("a", { itemId: null, text: "mine", local: "dirty" })]);
  });

  it("takes the fields, files and folder of a changed note from Proton", () => {
    const fields = [{ name: "k", kind: "hidden" as const, value: "v" }];
    const fresh = note("a", { fields, hasFiles: true, folderId: "f" });
    expect(mergeNotes([fresh], [note("a", { text: "mine", local: "dirty" })], 100, untouched)).toEqual([note("a", { text: "mine", local: "dirty", fields, hasFiles: true, folderId: "f" })]);
  });

  it("keeps the field that waits here, in a note that is saved too", () => {
    const waiting = [{ id: "c", kind: "field" as const, from: null, to: { name: "k", kind: "hidden" as const, value: "v" } }];
    expect(mergeNotes([note("a", { text: "theirs" })], [note("a", { waiting })], 100, untouched)).toEqual([note("a", { text: "theirs", waiting })]);
  });

  it("does not undo a field saved after the reading started", () => {
    const fields = [{ name: "k", kind: "hidden" as const, value: "v" }];
    const here = [note("a", { fields, partsAt: 150 })];
    expect(mergeNotes([note("a")], here, 100, untouched)).toBe(here);
    expect(mergeNotes([note("a")], here, 200, untouched)[0]?.fields).toEqual([]);
  });

  it("makes a new note of one gone from Proton when a file waits in it, not when one is only to be deleted", () => {
    const attach = { id: "c", kind: "attach" as const, name: "a.png", size: 1 };
    const detach = { id: "c", kind: "detach" as const, file: { id: "f", name: "a.png", mime: "", size: 1 } };
    expect(mergeNotes([], [note("a", { waiting: [attach] })], 100, untouched)).toEqual([note("a", { itemId: null, local: "dirty", waiting: [attach] })]);
    expect(mergeNotes([], [note("a", { waiting: [detach] })], 100, untouched)).toEqual([]);
  });

  it("shows a trashed note that was put back somewhere else", () => {
    expect(mergeNotes([note("a")], [], 100, new Map([["a", 50]])).map((n) => n.id)).toEqual(["a"]);
  });

  it("does not bring back a note trashed while reading", () => {
    expect(mergeNotes([note("a"), note("b")], [note("b")], 100, new Map([["a", 150]])).map((n) => n.id)).toEqual(["b"]);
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
    expect(mergeNotes([note("a", { folderId: "old" })], [note("a", { folderId: "new", moving: true })], 100, untouched)[0]?.folderId).toBe("new");
  });

  it("stays there when the reading started before Proton took it", () => {
    expect(mergeNotes([note("a", { folderId: "old" })], [note("a", { folderId: "new", movedAt: 150 })], 100, untouched)[0]?.folderId).toBe("new");
  });

  it("follows Proton after that", () => {
    expect(mergeNotes([note("a", { folderId: "old" })], [note("a", { folderId: "new", movedAt: 50 })], 100, untouched)[0]?.folderId).toBe("old");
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
  it("follows a vault that may only be looked at from now on", () => {
    expect(mergeVaults([{ name: "A", shareId: "a", access: "view" }], [{ name: "A", shareId: "a", access: "edit" }], 100)).toEqual([{ name: "A", shareId: "a", access: "view" }]);
  });

  it("takes a new icon and colour of a vault it has already", () => {
    expect(mergeVaults([{ name: "A", shareId: "a", icon: 2, color: 5 }], [{ name: "A", shareId: "a" }], 100)).toEqual([{ name: "A", shareId: "a", icon: 2, color: 5 }]);
  });

  it("keeps a vault that is only here", () => {
    expect(mergeVaults([{ name: "B", shareId: "b" }], [{ name: "A", shareId: "new", local: "failed" }], 100).map((v) => v.shareId)).toEqual(["new", "b"]);
  });
});
