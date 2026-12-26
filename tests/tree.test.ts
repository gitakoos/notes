import { describe, expect, it } from "vitest";
import type { Folder, Note } from "../src/pass/model";
import { canMoveFolder, childFolders, countNotes, folderPath, notesIn, notesUnder } from "../src/pass/tree";

const folders: Folder[] = [
  { id: "linux", name: "Linux", parentId: null },
  { id: "systemd", name: "Systemd", parentId: "linux" },
  { id: "lost", name: "Lost", parentId: "gone" },
];
const note = (id: string, folderId: string | null): Note => ({ id, itemId: id, shareId: "s", folderId, title: id, text: "", fields: [], hasFiles: false, created: "", modified: "" });
const notes = [note("top", null), note("a", "linux"), note("b", "systemd"), note("orphan", "gone")];

describe("folderPath", () => {
  it("goes from the top of the vault down to the folder", () => {
    expect(folderPath(folders, "systemd").map((f) => f.name)).toEqual(["Linux", "Systemd"]);
  });

  it("is empty at the top of the vault and for a folder that is gone", () => {
    expect(folderPath(folders, null)).toEqual([]);
    expect(folderPath(folders, "gone")).toEqual([]);
  });

  it("ends when folders point at each other", () => {
    const loop: Folder[] = [
      { id: "a", name: "A", parentId: "b" },
      { id: "b", name: "B", parentId: "a" },
    ];
    expect(folderPath(loop, "a").map((f) => f.id)).toEqual(["b", "a"]);
  });
});

describe("childFolders", () => {
  it("lists the folders directly in a folder", () => {
    expect(childFolders(folders, "linux").map((f) => f.id)).toEqual(["systemd"]);
  });

  it("puts a folder whose parent is unknown at the top", () => {
    expect(childFolders(folders, null).map((f) => f.id)).toEqual(["linux", "lost"]);
  });
});

describe("notesIn", () => {
  it("lists the notes directly in a folder", () => {
    expect(notesIn(notes, folders, "linux").map((n) => n.id)).toEqual(["a"]);
  });

  it("puts a note whose folder is unknown at the top, so it is never hidden", () => {
    expect(notesIn(notes, folders, null).map((n) => n.id)).toEqual(["top", "orphan"]);
  });
});

describe("canMoveFolder", () => {
  const deep: Folder[] = [...folders, { id: "units", name: "Units", parentId: "systemd" }, { id: "work", name: "Work", parentId: null }];

  it("lets a folder go into another one, also a deep one, and to the top", () => {
    expect(canMoveFolder(deep, "work", "units")).toBe(true);
    expect(canMoveFolder(deep, "units", null)).toBe(true);
  });

  it("refuses the folder itself and every folder inside it", () => {
    expect(canMoveFolder(deep, "linux", "linux")).toBe(false);
    expect(canMoveFolder(deep, "linux", "systemd")).toBe(false);
    expect(canMoveFolder(deep, "linux", "units")).toBe(false);
  });

  it("refuses the place where it is already", () => {
    expect(canMoveFolder(deep, "systemd", "linux")).toBe(false);
    expect(canMoveFolder(deep, "work", null)).toBe(false);
  });
});

describe("countNotes", () => {
  it("counts the notes of the subfolders too", () => {
    expect(countNotes(notes, folders, "linux")).toBe(2);
  });
});

describe("notesUnder", () => {
  it("has the notes of a folder and its subfolders", () => {
    expect(notesUnder(notes, folders, "linux").map((n) => n.id)).toEqual(["a", "b"]);
    expect(notesUnder(notes, folders, "systemd").map((n) => n.id)).toEqual(["b"]);
  });

  it("has every note without a folder, also one whose folder is gone", () => {
    expect(notesUnder(notes, folders, null).map((n) => n.id)).toEqual(["top", "a", "b", "orphan"]);
  });

  it("ends when folders point at each other", () => {
    const loop: Folder[] = [
      { id: "a", name: "A", parentId: "b" },
      { id: "b", name: "B", parentId: "a" },
    ];
    expect(notesUnder([note("n", "a")], loop, "b").map((n) => n.id)).toEqual(["n"]);
  });
});
