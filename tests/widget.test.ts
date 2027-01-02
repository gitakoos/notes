import type { Note } from "../src/pass/model";
import { describe, expect, it } from "vitest";
import { noteView, placeName, placeState, vaultView, widgetLines } from "../src/pass/widget";

const vaults = [{ name: "Home", shareId: "home" }];
const folders = [
  { id: "diary", name: "Diary", parentId: null },
  { id: "2026", name: "2026", parentId: "diary" },
];
const contents = { home: { notes: [], folders } };

describe("placeState", () => {
  it("is unset for a widget that has no place yet", () => {
    expect(placeState({ shareId: null, folderId: null }, vaults, contents)).toBe("unset");
  });

  it("is unset again when the vault is gone", () => {
    expect(placeState({ shareId: "work", folderId: null }, vaults, contents)).toBe("unset");
  });

  it("is unset again when the folder is gone", () => {
    expect(placeState({ shareId: "home", folderId: "old" }, vaults, contents)).toBe("unset");
  });

  it("is unread until the notes of the vault are there", () => {
    expect(placeState({ shareId: "home", folderId: "diary" }, vaults, {})).toBe("unread");
  });

  it("is ready for a folder and for the top of the vault", () => {
    expect(placeState({ shareId: "home", folderId: "2026" }, vaults, contents)).toBe("ready");
    expect(placeState({ shareId: "home", folderId: null }, vaults, contents)).toBe("ready");
  });
});

describe("placeName", () => {
  it("names the vault and the folders down to the place", () => {
    expect(placeName(vaults[0]!, folders, "2026")).toBe("Home › Diary › 2026");
    expect(placeName(vaults[0]!, folders, null)).toBe("Home");
  });
});

const note = (change: Partial<Note>): Note => ({ id: "n1", itemId: "i1", shareId: "home", folderId: null, title: "Shopping", text: "- [ ] milk", fields: [], hasFiles: false, created: "2027-01-01", modified: "2027-01-01", ...change });
const icon = { paths: [], letter: "H", color: 0 };

describe("widgetLines", () => {
  it("gives the words of each line without the marks", () => {
    expect(widgetLines("## Week\n\n- **bread**\n2. ==tea==\nSee [[Lease]]")).toEqual([
      { kind: "heading", words: "Week" },
      { kind: "text", words: "• bread" },
      { kind: "text", words: "2. tea" },
      { kind: "text", words: "See Lease" },
    ]);
  });

  it("says how to find a task again", () => {
    expect(widgetLines("  - [x] *milk*")).toEqual([{ kind: "task", words: "milk", isDone: true, line: "  - [ ] *milk*", boxAt: 5, nth: 0 }]);
  });

  it("numbers tasks that say the same, the one in a code block too", () => {
    const tasks = widgetLines("```\n- [ ] milk\n```\n- [x] milk\n- [ ] milk").filter((line) => line.kind === "task");
    expect(tasks.map((task) => [task.isDone, task.nth])).toEqual([
      [true, 1],
      [false, 2],
    ]);
  });

  it("leaves out what a phone screen cannot show", () => {
    expect(widgetLines("line\n".repeat(500))).toHaveLength(200);
  });
});

describe("noteView", () => {
  it("has only the name of the note while the lock covers it", () => {
    expect(noteView(note({}), true, true)).toEqual({ kind: "note", state: "covered", shareId: "home", itemId: "i1", noteId: "n1", title: "Shopping" });
  });

  it("cannot be ticked in a vault that is only looked at", () => {
    expect(noteView(note({}), false, false)).toMatchObject({ state: "shown", canTick: false });
  });
});

describe("vaultView", () => {
  const notes = [
    { note: note({}), words: "milk" },
    { note: note({ id: "n2", title: "", modified: "2027-01-02" }), words: "" },
  ];

  it("lists the notes, the last changed first", () => {
    expect(vaultView(vaults[0]!, icon, notes, false, "Untitled")).toMatchObject({ state: "shown", canWrite: true, notes: [{ id: "n2", title: "Untitled", words: "" }, { id: "n1", title: "Shopping", words: "milk" }] });
  });

  it("names no note while the lock covers it", () => {
    expect(vaultView(vaults[0]!, icon, notes, true, "Untitled")).toEqual({ kind: "vault", state: "covered", shareId: "home", title: "Home", icon, canWrite: true });
  });
});
